import { Router, type Request, type RequestHandler, type Response } from 'express';
import type { PoolClient } from 'pg';
import { ReportTargetError } from '../domain/reportTarget.js';
import type { AusemioSubmitter } from '../integrations/ausemio/ausemioSubmitter.js';
import { buildReportMultipart } from '../integrations/ausemio/buildReportMultipart.js';
import { readReportDraft, type ReportDraft } from '../integrations/ausemio/reportDraft.js';
import { createReportRateLimit } from '../middleware/reportRateLimit.js';
import { ReportUploadError, type ReportUpload } from '../middleware/reportUpload.js';
import type { EmailVerificationService } from '../services/emailVerification/emailVerification.service.js';
import { FaultHistoryInputError, type FaultHistoryStore } from '../services/faultHistory/types.js';
import { logUnhandledError } from '../utils/logUnhandledError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/** Each delivery holds one database connection while the city answers; the pool has ten. */
const MAX_PARALLEL_DELIVERIES = 4;

/** Sending to the city, behind the admin switch. */
interface ReportForwarding {
  isEnabled(): Promise<boolean>;
  submit: AusemioSubmitter;
}

export interface ReportsRouterOptions {
  faultHistory: FaultHistoryStore;
  /** Absent when the server cannot send verification e-mails. The switch is read for every report. */
  emailVerification?: Pick<EmailVerificationService, 'consumeSubmissionVerification'> & {
    isEnabled(): Promise<boolean>;
  };
  /** Absent when the server does not permit sending to the city. */
  forwarding?: ReportForwarding;
  upload: ReportUpload;
}

/** An answer other than success. `code` is part of the API: the public form chooses its text by it. */
class ReportRejection extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function toRejection(error: unknown, request: Request): ReportRejection {
  if (error instanceof ReportRejection) return error;
  if (error instanceof ReportUploadError) {
    return error.problem === 'too-large'
      ? new ReportRejection(413, 'REPORT_TOO_LARGE', error.message)
      : new ReportRejection(400, error.problem === 'wrong-type' ? 'REPORT_FILE_TYPE' : 'REPORT_INVALID', error.message);
  }
  if (error instanceof FaultHistoryInputError || error instanceof ReportTargetError) {
    return new ReportRejection(
      error instanceof ReportTargetError ? error.status : 400,
      'REPORT_INVALID_LAMP',
      'The selected lamp or the fault type is invalid.',
    );
  }
  logUnhandledError(error, request);
  return new ReportRejection(503, 'REPORT_UNAVAILABLE', 'The report could not be accepted. Try again later.');
}

function verifyEmail(
  { email, verificationIntentId: intentId, verificationToken }: ReportDraft,
  service: NonNullable<ReportsRouterOptions['emailVerification']>,
) {
  return async (client: PoolClient) =>
    intentId !== undefined &&
    verificationToken !== undefined &&
    service.consumeSubmissionVerification({ email, intentId, verificationToken }, client);
}

/** `POST /` accepts a report; `GET /submission/status` tells the form whether reports go on to the city. */
export function createReportsRouter({
  faultHistory,
  emailVerification,
  forwarding,
  upload,
}: ReportsRouterOptions): Router {
  let deliveries = 0;

  async function submit(request: Request, response: Response): Promise<void> {
    const files = await upload(request, response);
    const result = readReportDraft((request.body ?? {}) as Record<string, unknown>);
    if (!result.ok) throw new ReportRejection(400, 'REPORT_INVALID', result.message);
    const { draft } = result;

    const forwardTo = forwarding && (await forwarding.isEnabled()) ? forwarding.submit : undefined;
    // Personal data goes to the city only when the form the resident filled in said so.
    if (forwardTo && !draft.forwardingConsent) {
      throw new ReportRejection(
        409,
        'REPORT_FORWARDING_CONSENT_REQUIRED',
        'Reports are now forwarded to the city system. Reload the page and confirm the new notice.',
      );
    }
    if (forwardTo && deliveries >= MAX_PARALLEL_DELIVERIES) {
      throw new ReportRejection(
        502,
        'REPORT_FORWARDING_FAILED',
        'Too many reports are being forwarded. Try again shortly.',
      );
    }
    // A code requested while verification was on may arrive after it was switched off; it is then ignored.
    const authorize =
      emailVerification && (await emailVerification.isEnabled()) ? verifyEmail(draft, emailVerification) : undefined;

    if (forwardTo) deliveries += 1;
    try {
      const recorded = await faultHistory.recordSubmission(
        {
          submissionAttemptId: draft.submissionAttemptId,
          lightPointId: draft.lightPointId,
          detailDescription: draft.detailDescription,
          faultTypeCode: draft.faultType,
        },
        authorize,
        forwardTo &&
          (({ lamp, deliveryCode }) => forwardTo(buildReportMultipart({ draft, lamp, files, code: deliveryCode }))),
      );

      if (!recorded.authorized) {
        throw new ReportRejection(
          403,
          'EMAIL_VERIFICATION_REQUIRED',
          'Verify the e-mail address before submitting this report.',
        );
      }
      if (recorded.undelivered) {
        throw new ReportRejection(
          502,
          'REPORT_FORWARDING_FAILED',
          'The report could not be forwarded to the city system.',
        );
      }

      const unconfirmed = recorded.delivery === 'unconfirmed';
      response.status(unconfirmed ? 202 : 200).json({
        success: true,
        duplicate: recorded.duplicate === true,
        forwarded: recorded.delivery === 'sent',
        // The city may or may not have it: the resident waits for its e-mail before trying again.
        ...(unconfirmed ? { unconfirmed, retryAfterSeconds: recorded.retryAfterSeconds } : {}),
        filesReceived: files.length,
        receiptId: recorded.receiptId ?? draft.submissionAttemptId,
      });
    } finally {
      if (forwardTo) deliveries -= 1;
    }
  }

  const handleSubmit: RequestHandler = (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    submit(request, response).catch((error: unknown) => {
      const { status, code, message } = toRejection(error, request);
      response.status(status).json({ success: false, error: { code, message } });
    });
  };

  const router = Router();
  router.post('/', createReportRateLimit(), handleSubmit);
  // The public form asks this to word its notice and consent correctly.
  router.get(
    '/submission/status',
    asyncHandler(async (_request, response) => {
      response.json({ forwarding: forwarding !== undefined && (await forwarding.isEnabled()) });
    }),
  );
  return router;
}
