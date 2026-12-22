import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { pool } from '../../src/db/pool.js';
import { EmailVerificationCrypto } from '../../src/services/emailVerification/emailVerificationCrypto.js';
import { PostgresEmailVerificationStore } from '../../src/services/emailVerification/emailVerificationStore.js';
import { PostgresFaultHistoryStore } from '../../src/services/faultHistory/faultHistoryStore.js';
import { FAULT_HISTORY_SUMMARY_SQL } from '../../src/services/faultHistory/previousReports.js';
import { databaseTestsEnabled } from '../support/testDatabase.js';

const suite = databaseTestsEnabled ? describe : describe.skip;
const service = new PostgresFaultHistoryStore(pool, () => 'inside');
const crypto = new EmailVerificationCrypto(Buffer.alloc(32, 19).toString('base64url'));
const verificationStore = new PostgresEmailVerificationStore(pool);
const pointIds: number[] = [];
const pointNumbers: string[] = [];
const historyIds: string[] = [];

function collectIndexConditions(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(collectIndexConditions);
  if (!value || typeof value !== 'object') return [];
  const node = value as Record<string, unknown>;
  return [
    ...(typeof node['Index Cond'] === 'string' ? [node['Index Cond']] : []),
    ...collectIndexConditions(node.Plan),
    ...collectIndexConditions(node.Plans),
  ];
}

const recordSubmission: (
  ...args: Parameters<PostgresFaultHistoryStore['recordSubmission']>
) => ReturnType<PostgresFaultHistoryStore['recordSubmission']> = async (...args) => {
  const result = await service.recordSubmission(...args);
  if (result.id) historyIds.push(result.id);
  return result;
};

suite('privacy-safe fault history PostgreSQL integration', () => {
  describe('forwarding to the city', () => {
    const delivery = async (attemptId: string) =>
      (
        await pool.query<{ code: string; status: string; history_id: string | null }>(
          'SELECT code, status, history_id::text FROM report_deliveries WHERE attempt_id = $1',
          [attemptId],
        )
      ).rows[0];
    const reports = async () =>
      Number(
        (
          await pool.query<{ count: string }>('SELECT count(*) FROM fault_report_history WHERE light_point_id = $1', [
            pointIds[7],
          ])
        ).rows[0].count,
      );
    const letTimePass = (attemptId: string, minutes: number) =>
      pool.query(
        "UPDATE report_deliveries SET attempted_at = attempted_at - $2 * interval '1 minute' WHERE attempt_id = $1",
        [attemptId, minutes],
      );
    const newReport = () => ({ submissionAttemptId: randomUUID(), lightPointId: pointIds[7], faultTypeCode: 'Q1' });

    it('keeps nothing of a refused report, and sends an accepted one only once', async () => {
      const input = newReport();
      const before = await reports();
      expect(await recordSubmission(input, undefined, async () => 'refused')).toEqual({
        authorized: true,
        undelivered: true,
      });
      expect(await reports()).toBe(before);
      expect(await delivery(input.submissionAttemptId)).toBeUndefined();

      const deliver = vi.fn(async () => 'accepted' as const);
      const first = await recordSubmission(input, undefined, deliver);
      expect(first).toMatchObject({ delivery: 'sent' });
      expect(first.duplicate).toBeUndefined();
      expect(await recordSubmission(input, undefined, deliver)).toMatchObject({
        duplicate: true,
        delivery: 'sent',
        id: first.id,
      });
      expect(deliver).toHaveBeenCalledTimes(1);
      expect(await reports()).toBe(before + 1);
      expect(await delivery(input.submissionAttemptId)).toMatchObject({ status: 'sent', history_id: first.id });
    });

    it('leaves a trace outside the open transaction before anything is sent', async () => {
      const input = newReport();
      let during: Awaited<ReturnType<typeof delivery>> | undefined;
      let code: string | undefined;
      await recordSubmission(input, undefined, async (payload) => {
        during = await delivery(input.submissionAttemptId);
        code = payload.deliveryCode;
        return 'accepted';
      });
      expect(during).toMatchObject({ status: 'unconfirmed', history_id: null });
      expect(code).toMatch(/^[0-9A-F]{4}-[0-9A-F]{2}$/);
      expect(during?.code).toBe(code);
    });

    it('does not send an unanswered report again for ten minutes, then sends the same one under the same code', async () => {
      const input = newReport();
      const before = await reports();
      const codes: Array<string | undefined> = [];
      const answers = ['unknown', 'unknown', 'accepted'] as const;
      const deliver = vi.fn(async (payload: { deliveryCode?: string }) => {
        codes.push(payload.deliveryCode);
        return answers[codes.length - 1];
      });
      const authorize = vi.fn(async () => true);

      const first = await recordSubmission(input, authorize, deliver);
      expect(first).toMatchObject({ delivery: 'unconfirmed', retryAfterSeconds: 600 });
      await letTimePass(input.submissionAttemptId, 9);
      const early = await recordSubmission(input, authorize, deliver);
      expect(early).toMatchObject({ duplicate: true, delivery: 'unconfirmed', id: first.id });
      expect(early.retryAfterSeconds).toBeGreaterThan(50);
      expect(early.retryAfterSeconds).toBeLessThanOrEqual(60);
      expect(deliver).toHaveBeenCalledTimes(1);

      await letTimePass(input.submissionAttemptId, 1);
      expect(await recordSubmission(input, authorize, deliver)).toMatchObject({
        delivery: 'unconfirmed',
        retryAfterSeconds: 600,
        id: first.id,
      });
      await letTimePass(input.submissionAttemptId, 10);
      expect(await recordSubmission(input, authorize, deliver)).toMatchObject({ delivery: 'sent', id: first.id });
      expect(deliver).toHaveBeenCalledTimes(3);
      expect(new Set(codes).size).toBe(1);
      expect(authorize).toHaveBeenCalledTimes(1);
      expect(await reports()).toBe(before + 1);
    });

    it('keeps the unanswered report when its repeat is refused, and lets the resident repeat at once', async () => {
      const input = newReport();
      const first = await recordSubmission(input, undefined, async () => 'unknown');
      await letTimePass(input.submissionAttemptId, 11);
      expect(await recordSubmission(input, undefined, async () => 'refused')).toEqual({
        authorized: true,
        undelivered: true,
      });
      expect(await delivery(input.submissionAttemptId)).toMatchObject({ status: 'unconfirmed', history_id: first.id });
      expect(await recordSubmission(input, undefined, async () => 'accepted')).toMatchObject({
        delivery: 'sent',
        id: first.id,
      });
    });

    it('treats a delivery that failed with an exception as unanswered', async () => {
      const input = newReport();
      await expect(
        recordSubmission(input, undefined, async () => {
          throw new Error('process lost');
        }),
      ).rejects.toThrow('process lost');
      const deliver = vi.fn(async () => 'accepted' as const);
      expect(await recordSubmission(input, undefined, deliver)).toMatchObject({ delivery: 'unconfirmed' });
      expect(deliver).not.toHaveBeenCalled();
    });

    it('sends once when the same report arrives twice at the same time', async () => {
      const input = newReport();
      const deliver = vi.fn(async () => 'unknown' as const);
      const both = await Promise.all([
        recordSubmission(input, undefined, deliver),
        recordSubmission(input, undefined, deliver),
      ]);
      expect(deliver).toHaveBeenCalledTimes(1);
      expect(both.map((result) => result.delivery)).toEqual(['unconfirmed', 'unconfirmed']);
    });

    it('shows an interrupted delivery to the administrator after a while, once', async () => {
      const input = newReport();
      await expect(
        recordSubmission(input, undefined, async () => {
          throw new Error('process lost');
        }),
      ).rejects.toThrow();
      await service.recordInterruptedDeliveries();
      expect(await delivery(input.submissionAttemptId)).toMatchObject({ history_id: null });
      await letTimePass(input.submissionAttemptId, 6);
      const before = await reports();
      await service.recordInterruptedDeliveries();
      await service.recordInterruptedDeliveries();
      expect(await reports()).toBe(before + 1);
      const row = await delivery(input.submissionAttemptId);
      const listed = (await service.listHistory({ limit: 100, offset: 0 })).items.find(
        (item) => item.id === row.history_id,
      );
      expect(listed).toMatchObject({
        delivery_status: 'unconfirmed',
        delivery_code: row.code,
        fault_type_code: 'Q1',
        light_point_id: pointIds[7],
      });
    });

    it('gives back the e-mail confirmation of a refused report', async () => {
      const intentId = crypto.createIntentId();
      const emailDigest = crypto.emailDigest('synthetic-owner@example.test');
      const tokenDigest = crypto.verificationTokenDigest(intentId, emailDigest, crypto.createVerificationToken());
      await pool.query(
        `INSERT INTO email_verification_challenges
           (intent_id, email_digest, otp_digest, verification_token_digest, verified_at, expires_at)
         VALUES ($1, $2, $3, $4, clock_timestamp(), clock_timestamp() + interval '5 minutes')`,
        [intentId, emailDigest, randomBytes(32), tokenDigest],
      );
      const authorize = (client: Parameters<typeof verificationStore.consumeVerification>[3]) =>
        verificationStore.consumeVerification(intentId, emailDigest, tokenDigest, client);
      const input = newReport();
      expect(await recordSubmission(input, authorize, async () => 'refused')).toMatchObject({ undelivered: true });
      expect(await recordSubmission(input, authorize, async () => 'accepted')).toMatchObject({
        authorized: true,
        delivery: 'sent',
      });
    });
  });

  beforeAll(async () => {
    for (let index = 0; index < 8; index += 1) {
      pointNumbers.push(`HISTORY-TEST-${process.pid}-${index}-${randomUUID()}`);
      const result = await pool.query<{ id: number }>(
        `INSERT INTO light_points (inventory_number, geom)
         VALUES ($1, ST_SetSRID(ST_MakePoint(21.2611, 48.7164), 4326))
         RETURNING id`,
        [pointNumbers[index]],
      );
      pointIds.push(result.rows[0].id);
    }
  });

  afterAll(async () => {
    try {
      if (historyIds.length) {
        await pool.query('DELETE FROM fault_report_history WHERE id = ANY($1::bigint[])', [historyIds]);
      }
      await pool.query('DELETE FROM email_verification_challenges WHERE email_digest = $1', [
        crypto.emailDigest('synthetic-owner@example.test'),
      ]);
      if (pointIds.length) {
        await pool.query('DELETE FROM report_deliveries WHERE light_point_id = ANY($1::integer[])', [pointIds]);
        await pool.query('DELETE FROM fault_report_history WHERE light_point_id = ANY($1::integer[])', [pointIds]);
        await pool.query('DELETE FROM light_points WHERE id = ANY($1::integer[])', [pointIds]);
      }
    } finally {
      await pool.end();
    }
  });

  it('derives inventory-only recurrence, composes the operator field in memory, and stores no citizen payload', async () => {
    const pointId = pointIds[0];
    const pointNumber = pointNumbers[0];
    await pool.query(
      `INSERT INTO fault_report_history
         (submitted_at, service_code, fault_type_code, target_kind, light_point_id, target_geom)
       SELECT clock_timestamp() - (age.days * interval '1 day'), 2, 'Q10', 'light-point', $1, geom
         FROM light_points CROSS JOIN (VALUES (1), (2), (8), (12), (20)) AS age(days)
         WHERE id = $1`,
      [pointId],
    );

    const result = await recordSubmission({
      lightPointId: pointId,
      faultTypeCode: 'Q10',
      detailDescription: 'Private user description test string',
    });

    expect(result.authorized).toBe(true);
    expect(result.operatorPayload?.lamp).toMatchObject({
      lightPointId: pointId,
      latitude: 48.7164,
      longitude: 21.2611,
    });
    expect(result.operatorPayload?.lamp.inventoryNumber).toMatch(/^HISTORY-TEST-/);
    expect(result.automaticNotes).toEqual([
      `Opakované hlásenia na svetelnom bode ${pointNumber}: 5 predchádzajúcich hlásení za posledných 30 dní, z toho 2 za posledné 3 dni.`,
    ]);
    expect(result.operatorPayload?.additionalInfo).toBe(
      `Private user description test string\n\nAutomatické poznámky pre operátora: Opakované hlásenia na svetelnom bode ${pointNumber}: 5 predchádzajúcich hlásení za posledných 30 dní, z toho 2 za posledné 3 dni.`,
    );
    const roundTripTimestamp = await pool.query<{ submitted_at: string }>(
      `SELECT to_char(submitted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS submitted_at
         FROM fault_report_history WHERE id = $1`,
      [result.id],
    );
    expect(roundTripTimestamp.rows[0]?.submitted_at).toBe(result.submittedAt);

    const stored = await pool.query<{ columns: string[]; row: string }>(
      `SELECT array_agg(column_name ORDER BY column_name) AS columns,
              (SELECT to_jsonb(report)::text FROM fault_report_history report WHERE id = $1) AS row
         FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'fault_report_history'`,
      [result.id],
    );
    expect(stored.rows[0].columns).not.toContain('email');
    expect(stored.rows[0].columns).not.toContain('telephone');
    expect(stored.rows[0].columns).not.toContain('detail_description');
    expect(stored.rows[0].columns).not.toContain('attachment_metadata');
    expect(stored.rows[0].row).not.toContain('Private user description test string');
    expect(stored.rows[0].row).not.toContain('resident@example.test');
  });

  it('uses inclusive UTC recurrence windows and excludes rows one microsecond outside', async () => {
    const anchor = '2030-01-01T00:00:00.000000Z';
    const recentAndRecurringPointId = pointIds[3];
    await pool.query(
      `INSERT INTO fault_report_history
         (submitted_at, service_code, target_kind, light_point_id, target_geom)
       SELECT age.submitted_at, 2, 'light-point', $1, geom
         FROM light_points
         CROSS JOIN (VALUES
           ($2::timestamptz - interval '72 hours'),
           ($2::timestamptz - interval '72 hours' - interval '1 microsecond'),
           ($2::timestamptz - interval '720 hours'),
           ($2::timestamptz - interval '720 hours' - interval '1 microsecond')
         ) AS age(submitted_at)
        WHERE id = $1`,
      [recentAndRecurringPointId, anchor],
    );
    const boundary = await pool.query<{
      recent_count: string;
      recurring_count: string;
      latest_previous_within_days: boolean;
    }>(FAULT_HISTORY_SUMMARY_SQL, [recentAndRecurringPointId, anchor]);
    expect(boundary.rows[0]).toMatchObject({
      recent_count: '1',
      recurring_count: '3',
      latest_previous_within_days: true,
    });

    const exactPreviousWindowPointId = pointIds[4];
    const outsidePreviousWindowPointId = pointIds[5];
    await pool.query(
      `INSERT INTO fault_report_history
         (submitted_at, service_code, target_kind, light_point_id, target_geom)
       SELECT $2::timestamptz - age.delta, 2, 'light-point', id, geom
         FROM light_points
         JOIN (VALUES (interval '168 hours'), (interval '168 hours' + interval '1 microsecond')) AS age(delta)
           ON id IN ($1, $3)
        WHERE (id = $1 AND age.delta = interval '168 hours')
           OR (id = $3 AND age.delta = interval '168 hours' + interval '1 microsecond')`,
      [exactPreviousWindowPointId, anchor, outsidePreviousWindowPointId],
    );
    const exactPreviousWindow = await pool.query<{ latest_previous_within_days: boolean }>(FAULT_HISTORY_SUMMARY_SQL, [
      exactPreviousWindowPointId,
      anchor,
    ]);
    const outsidePreviousWindow = await pool.query<{ latest_previous_within_days: boolean }>(
      FAULT_HISTORY_SUMMARY_SQL,
      [outsidePreviousWindowPointId, anchor],
    );
    expect(exactPreviousWindow.rows[0].latest_previous_within_days).toBe(true);
    expect(outsidePreviousWindow.rows[0].latest_previous_within_days).toBe(false);
  });

  it('bounds recurrence work to the indexed 30-day window and excludes older history from operator notes', async () => {
    const pointId = pointIds[6];
    const pointNumber = pointNumbers[6];
    await pool.query(
      `INSERT INTO fault_report_history
         (submitted_at, service_code, fault_type_code, target_kind, light_point_id, target_geom)
       SELECT clock_timestamp() - (age.days * interval '1 day'), 2, 'Q10', 'light-point', $1, light_points.geom
         FROM light_points
         CROSS JOIN generate_series(31, 1030) AS age(days)
        WHERE light_points.id = $1`,
      [pointId],
    );
    await pool.query(
      `INSERT INTO fault_report_history
         (submitted_at, service_code, fault_type_code, target_kind, light_point_id, target_geom)
       SELECT clock_timestamp() - age.delta, 2, 'Q10', 'light-point', $1, light_points.geom
         FROM light_points
         CROSS JOIN (VALUES
           (interval '1 day'), (interval '2 days'), (interval '2 days 23 hours'),
           (interval '5 days'), (interval '6 days')
         ) AS age(delta)
        WHERE light_points.id = $1`,
      [pointId],
    );

    const result = await recordSubmission({
      lightPointId: pointId,
      faultTypeCode: 'Q10',
    });
    expect(result.automaticNotes).toEqual([
      `Opakované hlásenia na svetelnom bode ${pointNumber}: 5 predchádzajúcich hlásení za posledných 30 dní, z toho 3 za posledné 3 dni.`,
    ]);

    await pool.query('BEGIN');
    try {
      await pool.query('SET LOCAL enable_seqscan = off');
      const plan = await pool.query<{ 'QUERY PLAN': unknown[] }>(`EXPLAIN (FORMAT JSON) ${FAULT_HISTORY_SUMMARY_SQL}`, [
        pointId,
        result.submittedAt,
      ]);
      const indexCondition = collectIndexConditions(plan.rows[0]?.['QUERY PLAN'] ?? [])
        .filter((condition) => condition.includes('submitted_at'))
        .join(' ');
      expect(indexCondition).toMatch(/submitted_at\s*>=/i);
      expect(indexCondition).toMatch(/submitted_at\s*</i);
    } finally {
      await pool.query('ROLLBACK');
    }
  });

  it('stores the lamp snapshot with NULL locality and block and returns the canonical lamp, ignoring any client data', async () => {
    const pointId = pointIds[0];
    const seeded = await pool.query<{ geom: string }>(
      'SELECT ST_AsText(geom) AS geom FROM light_points WHERE id = $1',
      [pointId],
    );
    expect(seeded.rows[0]?.geom).toBe('POINT(21.2611 48.7164)');

    const recorded = await recordSubmission({ lightPointId: pointId, detailDescription: 'Synthetic report text' });
    expect(recorded.operatorPayload?.lamp).toMatchObject({
      lightPointId: pointId,
      latitude: 48.7164,
      longitude: 21.2611,
    });

    const stored = await pool.query<{
      locality: string | null;
      location_block_code: string | null;
      target_kind: string;
      row: string;
    }>(
      `SELECT locality, location_block_code, target_kind, to_jsonb(report)::text AS row
         FROM fault_report_history report WHERE id = $1`,
      [recorded.id],
    );
    expect(stored.rows[0]).toMatchObject({ locality: null, location_block_code: null, target_kind: 'light-point' });
    expect(stored.rows[0]?.row).not.toContain('Synthetic report text');
  });

  it('records nothing for an unknown lamp or one that was deleted meanwhile', async () => {
    const before = await pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM fault_report_history');
    await expect(recordSubmission({ lightPointId: 2147483000 })).rejects.toMatchObject({
      status: 404,
      code: 'light_point_not_found',
    });

    const gone = await pool.query<{ id: number }>(
      `INSERT INTO light_points (inventory_number, geom)
       VALUES ($1, ST_SetSRID(ST_MakePoint(21.2611, 48.7164), 4326)) RETURNING id`,
      [`HISTORY-GONE-${randomUUID()}`],
    );
    await pool.query('DELETE FROM light_points WHERE id = $1', [gone.rows[0].id]);
    await expect(recordSubmission({ lightPointId: gone.rows[0].id })).rejects.toMatchObject({
      status: 404,
      code: 'light_point_not_found',
    });

    const after = await pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM fault_report_history');
    expect(after.rows[0].count).toBe(before.rows[0].count);
  });

  it('keeps report metadata and coordinate snapshots when a selected inventory light is later removed', async () => {
    const pointId = pointIds[2];
    const recorded = await recordSubmission({
      lightPointId: pointId,
    });
    await pool.query('DELETE FROM light_points WHERE id = $1', [pointId]);

    const retained = await pool.query<{ light_point_id: number; latitude: number; longitude: number }>(
      `SELECT light_point_id, ST_Y(target_geom)::float8 AS latitude, ST_X(target_geom)::float8 AS longitude
         FROM fault_report_history WHERE id = $1`,
      [recorded.id],
    );
    expect(retained.rows).toEqual([{ light_point_id: pointId, latitude: 48.7164, longitude: 21.2611 }]);
  });

  it('serializes concurrent reports for the same selected light using a PostgreSQL row lock', async () => {
    const pointId = pointIds[1];
    await pool.query(
      `INSERT INTO fault_report_history
         (submitted_at, service_code, target_kind, light_point_id, target_geom)
       SELECT clock_timestamp() - interval '1 day', 2, 'light-point', id, geom
          FROM light_points WHERE id = $1`,
      [pointId],
    );
    const submit = () =>
      recordSubmission({
        lightPointId: pointId,
      });
    const outcomes = await Promise.all([submit(), submit()]);
    const recentNotes = outcomes
      .flatMap((row) => row.automaticNotes ?? [])
      .filter((note) => note.includes('za posledné 3 dni'));
    expect(recentNotes).toHaveLength(1);
    expect(recentNotes[0]).toContain('2 predchádzajúce hlásenia');
  });

  it('returns the same receipt and history row after a committed report retry, without consuming OTP twice', async () => {
    const pointId = pointIds[0];
    const attemptId = randomUUID();
    const intentId = crypto.createIntentId();
    const emailDigest = crypto.emailDigest('synthetic-owner@example.test');
    const token = crypto.createVerificationToken();
    const tokenDigest = crypto.verificationTokenDigest(intentId, emailDigest, token);
    await pool.query(
      `INSERT INTO email_verification_challenges
         (intent_id, email_digest, otp_digest, verification_token_digest, verified_at, expires_at)
       VALUES ($1, $2, $3, $4, clock_timestamp(), clock_timestamp() + interval '5 minutes')`,
      [intentId, emailDigest, randomBytes(32), tokenDigest],
    );
    const input = {
      submissionAttemptId: attemptId,
      lightPointId: pointId,
      detailDescription: 'Transient retry test description',
    };
    let authorizationCalls = 0;
    const authorize = async (client: Parameters<typeof verificationStore.consumeVerification>[3]) => {
      authorizationCalls += 1;
      return verificationStore.consumeVerification(intentId, emailDigest, tokenDigest, client);
    };

    const first = await recordSubmission(input, authorize);
    const retry = await recordSubmission(input, authorize);
    const persisted = await pool.query<{ count: string; attempt_count: string }>(
      `SELECT (SELECT COUNT(*)::text FROM fault_report_history WHERE id = $1) AS count,
              (SELECT COUNT(*)::text FROM report_submission_attempts WHERE attempt_id = $2) AS attempt_count`,
      [first.id, attemptId],
    );

    expect(first.authorized).toBe(true);
    expect(retry).toMatchObject({ authorized: true, duplicate: true, id: first.id, receiptId: attemptId });
    expect(authorizationCalls).toBe(1);
    expect(persisted.rows[0]).toEqual({ count: '1', attempt_count: '1' });
    await pool.query('DELETE FROM email_verification_challenges WHERE intent_id = $1', [intentId]);
  });

  it('serializes concurrent use of one attempt while preserving distinct reports as separate events', async () => {
    const sameAttemptId = randomUUID();
    const intentId = crypto.createIntentId();
    const emailDigest = crypto.emailDigest('synthetic-owner@example.test');
    const token = crypto.createVerificationToken();
    const tokenDigest = crypto.verificationTokenDigest(intentId, emailDigest, token);
    await pool.query(
      `INSERT INTO email_verification_challenges
         (intent_id, email_digest, otp_digest, verification_token_digest, verified_at, expires_at)
       VALUES ($1, $2, $3, $4, clock_timestamp(), clock_timestamp() + interval '5 minutes')`,
      [intentId, emailDigest, randomBytes(32), tokenDigest],
    );
    let authorizationCalls = 0;
    const authorize = async (client: Parameters<typeof verificationStore.consumeVerification>[3]) => {
      authorizationCalls += 1;
      return verificationStore.consumeVerification(intentId, emailDigest, tokenDigest, client);
    };
    const sameInput = {
      submissionAttemptId: sameAttemptId,
      lightPointId: pointIds[6],
    };
    const caseVariantAttemptId = sameAttemptId.replace(/[a-f]/i, (character) => character.toUpperCase());
    expect(caseVariantAttemptId).not.toBe(sameAttemptId);
    const concurrent = await Promise.all([
      recordSubmission(sameInput, authorize),
      recordSubmission({ ...sameInput, submissionAttemptId: caseVariantAttemptId }, authorize),
    ]);
    expect(concurrent[0]?.id).toBe(concurrent[1]?.id);
    expect(concurrent.map(({ receiptId }) => receiptId)).toEqual([sameAttemptId, sameAttemptId]);
    expect(authorizationCalls).toBe(1);

    const differentAttemptId = randomUUID();
    const different = await recordSubmission({
      ...sameInput,
      submissionAttemptId: differentAttemptId,
    });
    const count = await pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM fault_report_history WHERE id = ANY($1::bigint[])',
      [[concurrent[0]?.id, different.id]],
    );
    expect(different.id).not.toBe(concurrent[0]?.id);
    expect(count.rows[0]?.count).toBe('2');
    const receipts = await pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM report_submission_attempts WHERE attempt_id IN ($1, $2)',
      [sameAttemptId, differentAttemptId],
    );
    expect(receipts.rows[0]?.count).toBe('2');
  });

  it('cleans only expired retry receipts and retains their anonymous fault history', async () => {
    const attemptId = randomUUID();
    const recorded = await recordSubmission({
      submissionAttemptId: attemptId,
      lightPointId: pointIds[6],
    });
    await pool.query(
      `WITH expiry AS (SELECT clock_timestamp() - interval '1 second' AS at)
       UPDATE report_submission_attempts
          SET created_at = expiry.at - interval '30 days', expires_at = expiry.at
         FROM expiry WHERE attempt_id = $1`,
      [attemptId],
    );
    const cleanupResults = await Promise.all([
      service.cleanupExpiredSubmissionAttempts(10),
      service.cleanupExpiredSubmissionAttempts(10),
    ]);
    expect(cleanupResults.reduce((sum, count) => sum + count, 0)).toBe(1);
    const remaining = await pool.query<{ attempts: string; history: string }>(
      `SELECT (SELECT COUNT(*)::text FROM report_submission_attempts WHERE attempt_id = $1) AS attempts,
              (SELECT COUNT(*)::text FROM fault_report_history WHERE id = $2) AS history`,
      [attemptId, recorded.id],
    );
    expect(remaining.rows[0]).toEqual({ attempts: '0', history: '1' });
  });

  it('records a report again when its retry receipt has expired', async () => {
    const report = { submissionAttemptId: randomUUID(), lightPointId: pointIds[6] };
    const first = await recordSubmission(report);
    await pool.query(
      `UPDATE report_submission_attempts SET created_at = created_at - interval '31 days', expires_at = expires_at - interval '31 days'
        WHERE attempt_id = $1`,
      [report.submissionAttemptId],
    );
    const second = await recordSubmission(report);
    expect(second.id).not.toBe(first.id);
    expect((await recordSubmission(report)).id).toBe(second.id);
  });

  it('rejects non-v4 or malformed attempt identifiers before opening a transaction', async () => {
    await expect(
      recordSubmission({
        submissionAttemptId: 'not-an-opaque-v4-id',
        lightPointId: pointIds[6],
      }),
    ).rejects.toMatchObject({ code: 'invalid_submission_attempt_id' });
  });

  it('rolls back OTP capability consumption when the metadata insert fails', async () => {
    const pointId = pointIds[6];
    const intentId = crypto.createIntentId();
    const emailDigest = crypto.emailDigest('synthetic-owner@example.test');
    const token = crypto.createVerificationToken();
    const tokenDigest = crypto.verificationTokenDigest(intentId, emailDigest, token);
    await pool.query(
      `INSERT INTO email_verification_challenges
         (intent_id, email_digest, otp_digest, verification_token_digest, verified_at, expires_at)
       VALUES ($1, $2, $3, $4, clock_timestamp(), clock_timestamp() + interval '5 minutes')`,
      [intentId, emailDigest, randomBytes(32), tokenDigest],
    );
    await pool.query(`
      CREATE OR REPLACE FUNCTION reject_synthetic_fault_history_insert() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN
        IF NEW.light_point_id = ${pointId} THEN
          RAISE EXCEPTION 'synthetic rollback probe';
        END IF;
        RETURN NEW;
      END $$
    `);
    await pool.query(`CREATE TRIGGER reject_synthetic_fault_history_insert BEFORE INSERT ON fault_report_history
      FOR EACH ROW EXECUTE FUNCTION reject_synthetic_fault_history_insert()`);
    try {
      await expect(
        recordSubmission(
          {
            lightPointId: pointId,
          },
          (client) => verificationStore.consumeVerification(intentId, emailDigest, tokenDigest, client),
        ),
      ).rejects.toThrow('synthetic rollback probe');
      const challenge = await pool.query<{ consumed_at: Date | null }>(
        'SELECT consumed_at FROM email_verification_challenges WHERE intent_id = $1',
        [intentId],
      );
      expect(challenge.rows[0].consumed_at).toBeNull();
      await pool.query('DROP TRIGGER reject_synthetic_fault_history_insert ON fault_report_history');
      await pool.query('DROP FUNCTION reject_synthetic_fault_history_insert()');
    } finally {
      await pool.query('DROP TRIGGER IF EXISTS reject_synthetic_fault_history_insert ON fault_report_history');
      await pool.query('DROP FUNCTION IF EXISTS reject_synthetic_fault_history_insert()');
      await pool.query('DELETE FROM email_verification_challenges WHERE intent_id = $1', [intentId]);
    }
  });
});
