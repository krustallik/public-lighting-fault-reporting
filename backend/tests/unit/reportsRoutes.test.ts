import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ReportTargetError } from '../../src/domain/reportTarget.js';
import type { DeliveryOutcome } from '../../src/integrations/ausemio/ausemioSubmitter.js';
import type { AusemioParts } from '../../src/integrations/ausemio/buildReportMultipart.js';
import { createReportUpload } from '../../src/middleware/reportUpload.js';
import { createReportsRouter, type ReportsRouterOptions } from '../../src/routes/reports.routes.js';
import type { FaultHistoryStore } from '../../src/services/faultHistory/types.js';
import { listen, stopListening } from '../support/httpServer.js';
import { acceptingHistory, ATTEMPT_ID, reportForm } from '../support/reportForm.js';

vi.mock('../../src/db/pool.js', () => ({ pool: { query: vi.fn() } }));

interface Answer {
  error?: { code: string; message: string };
}

async function start(options: Partial<ReportsRouterOptions> = {}, trustProxy = false) {
  const recordSubmission = vi.fn(options.faultHistory?.recordSubmission ?? acceptingHistory.recordSubmission);
  const app = express();
  app.set('trust proxy', trustProxy);
  app.use(
    '/api/reports',
    createReportsRouter({
      upload: createReportUpload(true),
      ...options,
      faultHistory: { ...acceptingHistory, recordSubmission },
    }),
  );
  const url = `${await listen(app)}/api/reports`;
  const post = (form = reportForm(), headers: Record<string, string> = {}) =>
    fetch(url, { method: 'POST', body: form, headers });
  return { url, post, recordSubmission };
}

const codeOf = async (response: Response) => ((await response.json()) as Answer).error?.code;

afterEach(async () => {
  await stopListening();
  vi.restoreAllMocks();
});

describe('accepting a report', () => {
  it('answers with a receipt that repeats nothing the resident wrote', async () => {
    const { post, recordSubmission } = await start();
    const response = await post(
      reportForm(
        {
          'properties[detail_decription]': 'Resident words',
          'properties[typ_poruchy]': 'Q99',
          'properties[iny_druh_poruchy]': 'Other words',
        },
        [{ name: 'photo.jpg', bytes: 12 }],
      ),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      success: true,
      duplicate: false,
      forwarded: false,
      filesReceived: 1,
      receiptId: ATTEMPT_ID,
    });
    expect(recordSubmission.mock.calls[0][0]).toEqual({
      submissionAttemptId: ATTEMPT_ID,
      lightPointId: 77,
      detailDescription: 'Resident words',
      faultTypeCode: 'Q99',
    });
  });

  it('keeps what the operator sees out of the answer', async () => {
    const note = '2 predchádzajúce hlásenia na evidovanom svietidle #77 za posledné 3 dni.';
    const { post } = await start({
      faultHistory: {
        ...acceptingHistory,
        recordSubmission: async () => ({
          authorized: true,
          automaticNotes: [note],
          operatorPayload: {
            serviceCode: 2,
            lamp: { lightPointId: 77, inventoryNumber: '20557', latitude: 48.7, longitude: 21.25 },
            additionalInfo: note,
          },
        }),
      },
    });
    const body = await (await post()).text();
    expect(body).not.toContain(note);
    expect(body).not.toContain('20557');
  });

  it('refuses an invalid report before anything is recorded', async () => {
    const { post, recordSubmission } = await start();
    const response = await post(reportForm({ lightPointId: undefined }));
    expect(response.status).toBe(400);
    expect(await codeOf(response)).toBe('REPORT_INVALID');
    expect(recordSubmission).not.toHaveBeenCalled();
  });

  it.each([
    [404, 'light_point_not_found'],
    [422, 'outside_service_area'],
  ] as const)(
    'answers %i when the lamp cannot be reported (%s), without the internal reason',
    async (status, reason) => {
      const { post } = await start({
        faultHistory: {
          ...acceptingHistory,
          recordSubmission: async () => {
            throw new ReportTargetError(status, reason);
          },
        },
      });
      const response = await post();
      const body = await response.text();
      expect(response.status).toBe(status);
      expect(JSON.parse(body).error.code).toBe('REPORT_INVALID_LAMP');
      expect(body).not.toContain(reason);
    },
  );

  it('logs where storing a report failed, without the data of the resident', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { post } = await start({
      faultHistory: {
        ...acceptingHistory,
        recordSubmission: async () => {
          throw new Error('resident@example.test cannot be stored');
        },
      },
    });
    const response = await post();
    expect(response.status).toBe(503);
    expect(await codeOf(response)).toBe('REPORT_UNAVAILABLE');
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/^Unhandled API error: POST \/api\/reports\/ · Error/));
    expect(JSON.stringify(log.mock.calls)).not.toContain('resident@example.test');
  });
});

describe('the number of reports from one address', () => {
  it('takes 20 in ten minutes, then asks to wait and stores nothing more', async () => {
    const { post, recordSubmission } = await start();
    for (let sent = 0; sent < 20; sent += 1) expect((await post()).status).toBe(200);

    const refused = await post();
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('Retry-After'))).toBeGreaterThan(500);
    expect(refused.headers.get('Cache-Control')).toBe('no-store');
    expect(await codeOf(refused)).toBe('REPORT_RATE_LIMITED');
    expect(recordSubmission).toHaveBeenCalledTimes(20);
  });

  it('counts every address on its own behind the trusted proxy', async () => {
    const { post } = await start({}, true);
    const from = (address: string) => post(reportForm(), { 'X-Forwarded-For': address });
    for (let sent = 0; sent < 20; sent += 1) await from('203.0.113.7');
    expect((await from('203.0.113.7')).status).toBe(429);
    expect((await from('203.0.113.8')).status).toBe(200);
  });
});

describe('e-mail verification', () => {
  const verified = {
    emailVerificationIntentId: 'b38c64e2-ec03-4d60-8046-7a64673bc4d1',
    emailVerificationToken: 'synthetic-token',
  };

  it('follows the switch without a restart and uses up no code while it is off', async () => {
    let enabled = true;
    const consumeSubmissionVerification = vi.fn(async () => true);
    const { post } = await start({
      emailVerification: { isEnabled: async () => enabled, consumeSubmissionVerification },
    });

    const rejected = await post();
    expect(rejected.status).toBe(403);
    expect(await codeOf(rejected)).toBe('EMAIL_VERIFICATION_REQUIRED');
    expect(consumeSubmissionVerification).not.toHaveBeenCalled();
    expect((await post(reportForm(verified))).status).toBe(200);
    expect(consumeSubmissionVerification).toHaveBeenCalledWith(
      {
        email: 'resident@example.test',
        intentId: verified.emailVerificationIntentId,
        verificationToken: 'synthetic-token',
      },
      expect.anything(),
    );

    enabled = false;
    expect((await post()).status).toBe(200);
    expect((await post(reportForm(verified))).status).toBe(200);
    expect(consumeSubmissionVerification).toHaveBeenCalledTimes(1);

    enabled = true;
    expect((await post()).status).toBe(403);
  });

  it('refuses a code that is not accepted', async () => {
    const { post } = await start({
      emailVerification: { isEnabled: async () => true, consumeSubmissionVerification: async () => false },
    });
    expect((await post(reportForm(verified))).status).toBe(403);
  });

  it.each([
    [
      'the switch cannot be read',
      {
        isEnabled: async () => {
          throw new Error('synthetic database details');
        },
        consumeSubmissionVerification: async () => true,
      },
    ],
    [
      'the code cannot be checked',
      {
        isEnabled: async () => true,
        consumeSubmissionVerification: async () => {
          throw new Error('synthetic database details');
        },
      },
    ],
  ])('does not accept the report when %s', async (_case, emailVerification) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { post } = await start({ emailVerification });
    const response = await post(reportForm(verified));
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('synthetic database details');
  });
});

describe('forwarding to the city', () => {
  const lamp = { lightPointId: 77, inventoryNumber: 'SOL 001, Aténska', latitude: 48.743176, longitude: 21.26789 };
  /** Behaves like the database: a refused report is not recorded, one without an answer is unconfirmed. */
  const deliveringHistory: FaultHistoryStore = {
    ...acceptingHistory,
    async recordSubmission(_input, _authorize, deliver) {
      const outcome = await deliver?.({ serviceCode: 2, lamp, additionalInfo: '', deliveryCode: '7F3A-21' });
      if (outcome === 'refused') return { authorized: true, undelivered: true };
      return {
        authorized: true,
        ...(outcome === 'accepted' ? { delivery: 'sent' as const } : {}),
        ...(outcome === 'unknown' ? { delivery: 'unconfirmed' as const, retryAfterSeconds: 600 } : {}),
      };
    },
  };
  const consented = (files?: Array<{ name: string; bytes: number }>) =>
    reportForm(
      { forwardingConsent: 'true', 'properties[detail_decription]': 'Resident words', 'properties[typ_poruchy]': 'Q' },
      files,
    );

  async function startForwarding(enabled: boolean, outcome: DeliveryOutcome = 'accepted') {
    const submit = vi.fn(async (_parts: AusemioParts): Promise<DeliveryOutcome> => outcome);
    return {
      submit,
      ...(await start({ faultHistory: deliveringHistory, forwarding: { isEnabled: async () => enabled, submit } })),
    };
  }

  it('sends nothing while the switch is off, whatever the form says', async () => {
    const { submit, post, url } = await startForwarding(false);
    expect(await (await post(consented())).json()).toMatchObject({ success: true, forwarded: false });
    expect(submit).not.toHaveBeenCalled();
    expect(await (await fetch(`${url}/submission/status`)).json()).toEqual({ forwarding: false });
  });

  it('records and sends nothing when the resident was not told about forwarding', async () => {
    const { submit, post, recordSubmission } = await startForwarding(true);
    const response = await post();
    expect(response.status).toBe(409);
    expect(await codeOf(response)).toBe('REPORT_FORWARDING_CONSENT_REQUIRED');
    expect(recordSubmission).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it('sends the report once, with the photo unchanged and nothing that is only ours', async () => {
    const { submit, post, url } = await startForwarding(true);
    expect(await (await post(consented([{ name: 'a.jpg', bytes: 5 }]))).json()).toMatchObject({
      success: true,
      forwarded: true,
    });
    expect(submit).toHaveBeenCalledTimes(1);
    const parts = submit.mock.calls[0][0];
    expect(parts.map(([key]) => key)).toEqual([
      'properties[vyber_sluzby]',
      'properties[detail_decription]',
      'properties[typ_poruchy]',
      'properties[tel_cislo]',
      'files[]',
      'email',
      'locale',
    ]);
    const value = (name: string) => parts.find(([key]) => key === name)?.[1];
    expect(value('properties[detail_decription]')).toBe(
      'Resident words\n\n— Automaticky doplnené aplikáciou —\nID stožiara: SOL 001, Aténska\nSúradnice: 48.743176, 21.267890\nKód hlásenia: 7F3A-21',
    );
    const photo = value('files[]') as File;
    expect([photo.name, photo.size, photo.type]).toEqual(['a.jpg', 5, 'application/octet-stream']);
    expect(await (await fetch(`${url}/submission/status`)).json()).toEqual({ forwarding: true });
  });

  it('reports a refusal by the city as a failure', async () => {
    const { post } = await startForwarding(true, 'refused');
    const response = await post(consented());
    expect(response.status).toBe(502);
    expect(await codeOf(response)).toBe('REPORT_FORWARDING_FAILED');
  });

  it('does not call a report without an answer sent or refused, and says when to repeat it', async () => {
    const { submit, post } = await startForwarding(true, 'unknown');
    const response = await post(consented());
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({
      success: true,
      forwarded: false,
      unconfirmed: true,
      retryAfterSeconds: 600,
    });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('holds only a few database transactions open while the city is slow', async () => {
    const { submit, post } = await startForwarding(true);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    submit.mockImplementation(async () => {
      await gate;
      return 'accepted';
    });
    const waiting = Array.from({ length: 4 }, () => post(consented()));
    await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(4));
    expect((await post(consented())).status).toBe(502);
    release();
    expect((await Promise.all(waiting)).map(({ status }) => status)).toEqual([200, 200, 200, 200]);
    expect((await post(consented())).status).toBe(200);
  });
});
