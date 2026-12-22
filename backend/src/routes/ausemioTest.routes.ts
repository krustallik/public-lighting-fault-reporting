import { buildVoMultipart } from '../integrations/ausemio/buildVoMultipart.js';
import type { AusemioSubmitter } from '../integrations/ausemio/ausemioSubmitter.js';
import { Router, type Express, type Request, type Response } from 'express';
import multer from 'multer';
import { AUSEMIO_FIELDS } from '../config/ausemioMapping.js';
import {
  LIGHT_POINT_ID_FIELD,
  mapLocalVoFieldsToDraft,
  type VoAttachmentMetadata,
} from '../integrations/ausemio/voSubmissionBoundary.js';
import type { EmailVerificationService } from '../services/emailVerification.service.js';
import {
  FaultHistoryInputError,
  type OperatorReportPayload,
  type FaultHistoryStore,
} from '../services/faultReportHistory.service.js';
import { ReportTargetError } from '../domain/reportTarget.js';
import { createReportRateLimit } from '../middleware/reportRateLimit.js';
import { logUnhandledError } from '../utils/logUnhandledError.js';

export const DEFAULT_LOCAL_TEST_UPLOAD_LIMITS = {
  maxFileBytes: 10485760,
  maxFiles: 5,
  // Below the 17 MiB Nginx request-body cap; the public form enforces the same three limits.
  maxTotalUploadBytes: 16777216,
} as const;

const LOCAL_TEST_MAX_FIELD_BYTES = 65536;

export interface LocalTestUploadLimits {
  maxFileBytes: number;
  maxFiles: number;
  maxTotalUploadBytes: number;
}

export interface LocalTestUploadStorage {
  activeRequests: number;
  cleanupRequest(request: Request): void;
}

interface RequestUploadState {
  totalBytes: number;
}

class LocalTestResourceLimitError extends Error {
  constructor() {
    super('A local test upload resource limit was exceeded.');
    this.name = 'LocalTestResourceLimitError';
  }
}

class MetadataOnlyUploadStorage implements multer.StorageEngine, LocalTestUploadStorage {
  private readonly requests = new WeakMap<Request, RequestUploadState>();
  activeRequests = 0;

  /** `retainBytes` keeps each file in memory (already bounded by the limits) so a submitter can forward it. */
  constructor(private readonly limits: LocalTestUploadLimits, private readonly retainBytes = false) {}

  private requestState(request: Request): RequestUploadState {
    let state = this.requests.get(request);
    if (!state) {
      state = { totalBytes: 0 };
      this.requests.set(request, state);
      this.activeRequests += 1;
      request.once('aborted', () => this.cleanupRequest(request));
    }
    return state;
  }

  _handleFile(
    request: Request,
    file: Express.Multer.File,
    callback: (error?: any, info?: Partial<Express.Multer.File>) => void
  ): void {
    const state = this.requestState(request);
    let fileBytes = 0;
    let settled = false;
    const retained: Buffer[] = [];

    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      file.stream.resume();
      callback(error);
    };

    file.stream.on('data', (chunk: Buffer) => {
      if (settled) return;
      fileBytes += chunk.length;
      state.totalBytes += chunk.length;
      if (this.retainBytes) retained.push(chunk);
      if (
        fileBytes > this.limits.maxFileBytes ||
        state.totalBytes > this.limits.maxTotalUploadBytes
      ) {
        fail(new LocalTestResourceLimitError());
      }
    });
    file.stream.once('limit', () => fail(new LocalTestResourceLimitError()));
    file.stream.once('error', fail);
    file.stream.once('end', () => {
      if (settled) return;
      settled = true;
      callback(null, this.retainBytes ? { size: fileBytes, buffer: Buffer.concat(retained) } : { size: fileBytes });
    });
  }

  _removeFile(
    _request: Request,
    _file: Express.Multer.File,
    callback: (error: Error | null) => void
  ): void {
    callback(null);
  }

  cleanupRequest(request: Request): void {
    if (!this.requests.has(request)) return;
    const state = this.requests.get(request);
    if (state) state.totalBytes = 0;
    this.requests.delete(request);
    this.activeRequests = Math.max(0, this.activeRequests - 1);
  }
}

const FIELD = {
  service: AUSEMIO_FIELDS.service,
  lightPointId: LIGHT_POINT_ID_FIELD,
  detailDescription: AUSEMIO_FIELDS.detailDescription,
  faultType: AUSEMIO_FIELDS.faultType,
  otherFault: AUSEMIO_FIELDS.otherFault,
  phone: AUSEMIO_FIELDS.phone,
  email: AUSEMIO_FIELDS.email,
  locale: AUSEMIO_FIELDS.locale,
  verificationIntent: 'emailVerificationIntentId',
  verificationToken: 'emailVerificationToken',
  forwardingConsent: 'forwardingConsent',
  submissionAttemptId: 'submissionAttemptId',
  files: AUSEMIO_FIELDS.files,
} as const;

const ALLOWED_FIELDS = new Set<string>([
  FIELD.service,
  FIELD.lightPointId,
  FIELD.detailDescription,
  FIELD.faultType,
  FIELD.otherFault,
  FIELD.phone,
  FIELD.email,
  FIELD.locale,
  FIELD.submissionAttemptId,
  FIELD.forwardingConsent,
]);
type FlatFields = Record<string, unknown>;

function flattenMultipartBody(body: FlatFields): FlatFields {
  const flat: FlatFields = Object.create(null) as FlatFields;
  for (const [key, value] of Object.entries(body)) {
    if (
      key === 'properties' &&
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value)
    ) {
      for (const [subKey, subValue] of Object.entries(value as FlatFields)) {
        flat[`properties[${subKey}]`] = subValue;
      }
    } else {
      flat[key] = value;
    }
  }
  return flat;
}

function invalidPayload(message = 'The local VO payload is invalid.') {
  return { status: 400, code: 'LOCAL_TEST_INVALID_PAYLOAD', message };
}

function validateFields(
  body: FlatFields,
  verificationEnabled: boolean
): { fields?: Record<string, string>; error?: ReturnType<typeof invalidPayload> } {
  const flat = flattenMultipartBody(body);
  const fields: Record<string, string> = Object.create(null) as Record<string, string>;
  const allowedFields = verificationEnabled
    ? new Set([...ALLOWED_FIELDS, FIELD.verificationIntent, FIELD.verificationToken])
    : ALLOWED_FIELDS;

  for (const [key, rawValue] of Object.entries(flat)) {
    if (!allowedFields.has(key) || typeof rawValue !== 'string') {
      return { error: invalidPayload() };
    }
    fields[key] = rawValue;
  }

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(fields[FIELD.submissionAttemptId] ?? '')) {
    return { error: invalidPayload() };
  }

  return { fields };
}

function sendError(
  response: Response,
  status: number,
  code: string,
  message: string
): void {
  response.setHeader('Cache-Control', 'no-store');
  response.status(status).json({ success: false, error: { code, message } });
}

function resolveUploadLimits(env: Record<string, string | undefined>): LocalTestUploadLimits {
  const parseLimit = (key: string, fallback: number): number => {
    const raw = env[key];
    if (raw === undefined || raw === '') return fallback;
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new Error(`${key} must be a positive safe integer.`);
    }
    return value;
  };

  return {
    maxFileBytes: parseLimit('LOCAL_TEST_MAX_FILE_BYTES', DEFAULT_LOCAL_TEST_UPLOAD_LIMITS.maxFileBytes),
    maxFiles: parseLimit('LOCAL_TEST_MAX_FILES', DEFAULT_LOCAL_TEST_UPLOAD_LIMITS.maxFiles),
    maxTotalUploadBytes: parseLimit(
      'LOCAL_TEST_MAX_TOTAL_UPLOAD_BYTES',
      DEFAULT_LOCAL_TEST_UPLOAD_LIMITS.maxTotalUploadBytes
    ),
  };
}

export function isLocalTestSubmitEnabled(env: Record<string, string | undefined>): boolean {
  return (
    (env.NODE_ENV === 'development' || env.NODE_ENV === 'test') &&
    env.LOCAL_TEST_SUBMIT_ENABLED === 'true'
  );
}

export function isProductionLocalPersistenceEnabled(env: Record<string, string | undefined>): boolean {
  return env.NODE_ENV === 'production'
    && ['local-persistence', 'ausemio-dry-run'].includes(env.REPORT_SUBMISSION_MODE ?? '');
}

/** Each delivery holds one database connection while the city answers; the pool has ten. */
const MAX_PARALLEL_DELIVERIES = 4;

/** Real sending to the city, behind the admin switch. */
export interface ReportForwarding {
  isEnabled(): Promise<boolean>;
  submitter: AusemioSubmitter;
}

export function mountLocalTestSubmitRoutes(
  app: Express,
  env: Record<string, string | undefined> = process.env,
  emailVerification?: Pick<EmailVerificationService, 'consumeSubmissionVerification'>,
  faultHistory?: FaultHistoryStore,
  /** Read per request so the admin switch applies without a restart. Defaults to "on when a service exists". */
  isEmailVerificationEnabled: () => Promise<boolean> = async () => emailVerification !== undefined,
  /** Present only in the `ausemio-dry-run` mode: logs what would be sent. */
  submitter?: AusemioSubmitter,
  /** Used instead of `submitter` while the switch is on. */
  forwarding?: ReportForwarding
): LocalTestUploadStorage | undefined {
  const productionLocalPersistence = isProductionLocalPersistenceEnabled(env);
  if (!isLocalTestSubmitEnabled(env) && !productionLocalPersistence) return undefined;

  let deliveries = 0;
  const limits = resolveUploadLimits(env);
  const storage = new MetadataOnlyUploadStorage(limits, submitter !== undefined || forwarding !== undefined);
  const upload = multer({
    storage,
    limits: {
      files: limits.maxFiles,
      fields: 24,
      // Busboy marks fields over the configured byte ceiling as truncated; the exact ceiling remains accepted.
      fieldSize: LOCAL_TEST_MAX_FIELD_BYTES,
      // Defensive parser ceiling (bytes per field), not product/AUSEMIO text validation.
      fieldNameSize: 128,
    },
  });
  const router = Router();

  router.post(productionLocalPersistence ? '/local-submit' : '/ausemio-test-submit', createReportRateLimit(), (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    upload.array(FIELD.files, limits.maxFiles)(request, response, (parseError?: unknown) => {
      if (parseError) {
        storage.cleanupRequest(request);
        if (
          parseError instanceof LocalTestResourceLimitError ||
          (parseError instanceof multer.MulterError &&
            (parseError.code === 'LIMIT_FILE_SIZE' ||
              parseError.code === 'LIMIT_FILE_COUNT' ||
              parseError.code === 'LIMIT_FIELD_VALUE' ||
              (parseError.code === 'LIMIT_UNEXPECTED_FILE' &&
                parseError.field === FIELD.files)))
        ) {
          sendError(
            response,
            413,
            'LOCAL_TEST_RESOURCE_LIMIT',
            'A local test upload resource limit was exceeded.'
          );
          return;
        }
        sendError(
          response,
          400,
          'LOCAL_TEST_INVALID_MULTIPART',
          'The local test request is not valid multipart/form-data.'
        );
        return;
      }

      void (async () => {
      let counted = false;
      try {
        // An intent that was started while verification was on may still arrive after it is switched off:
        // the verification fields are always accepted and simply ignored when the switch is off.
        const verificationRequired = emailVerification !== undefined && await isEmailVerificationEnabled();
        const { fields, error } = validateFields(
          (request.body ?? Object.create(null)) as FlatFields,
          emailVerification !== undefined
        );
        if (error || !fields) {
          sendError(response, error?.status ?? 400, error?.code ?? 'LOCAL_TEST_INVALID_PAYLOAD', error?.message ?? 'The local VO payload is invalid.');
          return;
        }

        const uploadedFiles = (request.files as Express.Multer.File[] | undefined) ?? [];
        const attachmentMetadata: VoAttachmentMetadata[] = uploadedFiles.map((file) => ({
          originalName: file.originalname,
          sizeBytes: file.size,
          mediaType: file.mimetype || 'application/octet-stream',
        }));
        const mapping = mapLocalVoFieldsToDraft(fields, attachmentMetadata);
        if (!mapping.ok) {
          sendError(response, 400, 'LOCAL_TEST_INVALID_PAYLOAD', mapping.message);
          return;
        }

        const live = forwarding !== undefined && await forwarding.isEnabled();
        // Personal data goes to the city only when the form the resident filled in said so.
        if (live && fields[FIELD.forwardingConsent] !== 'true') {
          sendError(response, 409, 'REPORT_FORWARDING_CONSENT_REQUIRED',
            'Reports are now forwarded to the city system. Reload the page and confirm the new notice.');
          return;
        }

        if (!faultHistory) {
          sendError(response, 503, 'LOCAL_TEST_SUBMISSION_UNAVAILABLE', 'The local test endpoint is unavailable.');
          return;
        }

        const send = async (to: AusemioSubmitter, { lamp, deliveryCode }: OperatorReportPayload) => (await to.submit(buildVoMultipart({
          draft: {
            faultType: mapping.draft.faultType,
            otherFaultText: mapping.draft.otherFaultText,
            detailDescription: mapping.draft.detailDescription,
            telephone: mapping.draft.telephone,
            email: mapping.draft.email,
            locale: mapping.draft.locale,
          },
          lamp,
          code: deliveryCode,
          files: uploadedFiles.map((file) => ({
            name: file.originalname,
            type: file.mimetype || 'application/octet-stream',
            data: new File([new Uint8Array(file.buffer ?? Buffer.alloc(0))], file.originalname, { type: file.mimetype || 'application/octet-stream' }),
          })),
        }))).outcome;

        if (live && deliveries >= MAX_PARALLEL_DELIVERIES) {
          sendError(response, 502, 'REPORT_FORWARDING_FAILED', 'Too many reports are being forwarded. Try again shortly.');
          return;
        }
        if (live) {
          deliveries += 1;
          counted = true;
        }
        const historyResult = await faultHistory.recordSubmission({
          submissionAttemptId: fields[FIELD.submissionAttemptId],
          lightPointId: mapping.draft.lightPointId,
          detailDescription: mapping.draft.detailDescription,
          faultTypeCode: mapping.draft.faultType,
        }, verificationRequired && emailVerification ? async (client) => {
          const intentId = fields[FIELD.verificationIntent];
          const verificationToken = fields[FIELD.verificationToken];
          return intentId && verificationToken
            ? emailVerification.consumeSubmissionVerification({
              email: fields[FIELD.email],
              intentId,
              verificationToken,
            }, client)
            : false;
        } : undefined, live ? (payload) => send(forwarding.submitter, payload) : undefined);

        if (!historyResult.authorized) {
          sendError(
            response,
            403,
            'EMAIL_VERIFICATION_REQUIRED',
            'Verify the submitted email address before submitting this report.'
          );
          return;
        }

        if (historyResult.undelivered) {
          sendError(response, 502, 'REPORT_FORWARDING_FAILED', 'The report could not be forwarded to the city system.');
          return;
        }

        if (!live && submitter && historyResult.operatorPayload && historyResult.duplicate !== true) {
          await send(submitter, historyResult.operatorPayload);
        }

        const filesReceived = mapping.draft.attachments.length;
        const unconfirmed = historyResult.delivery === 'unconfirmed';

        response.status(unconfirmed ? 202 : 200).json({
          success: true,
          status: productionLocalPersistence ? 'locally_recorded' : 'local_test_received',
          duplicate: historyResult.duplicate === true,
          forwarded: historyResult.delivery === 'sent',
          // The city may or may not have it: the resident waits for its e-mail before trying again.
          ...(unconfirmed ? { unconfirmed, retryAfterSeconds: historyResult.retryAfterSeconds } : {}),
          filesReceived,
          receiptId: historyResult.receiptId ?? fields[FIELD.submissionAttemptId],
        });
      } catch (error) {
        if (error instanceof FaultHistoryInputError || error instanceof ReportTargetError) {
          const status = error instanceof ReportTargetError ? error.status : 400;
          sendError(response, status, 'LOCAL_TEST_INVALID_REPORT_LOCATION', 'The selected lamp or the fault category is invalid.');
          return;
        }
        logUnhandledError(error, request);
        sendError(response, 503, 'LOCAL_TEST_SUBMISSION_UNAVAILABLE', 'The local test endpoint is unavailable.');
      } finally {
        if (counted) deliveries -= 1;
        storage.cleanupRequest(request);
      }
      })();
    });
  });

  app.use(productionLocalPersistence ? '/api/reports' : '/api/dev', router);
  return storage;
}
