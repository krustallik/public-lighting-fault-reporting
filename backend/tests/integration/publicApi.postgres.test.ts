import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { pool } from '../../src/db/pool.js';
import { createLightPoint, deleteLightPoint, updateLightPoint } from '../../src/services/lightPoints.service.js';
import {
  seededInventory,
  seededSubmissionAttemptIds,
  baseUrl,
  startApi,
  createAdmin,
  cookieHeader,
  cleanUpAfterEachTest,
} from '../support/apiServer.js';
import { databaseTestsEnabled } from '../support/testDatabase.js';

cleanUpAfterEachTest();

describe.skipIf(!databaseTestsEnabled)('public HTTP API with a real database', () => {
  it('serves public inventory, validates IDs, and requires an admin session for inventory mutation', async () => {
    await startApi();
    expect(await (await fetch(`${baseUrl}/api/health`)).json()).toEqual({ status: 'ok' });
    const publicList = await fetch(`${baseUrl}/api/light-points`);
    expect(publicList.status).toBe(200);
    expect(((await publicList.json()) as { success: boolean; data: unknown[] }).success).toBe(true);
    expect(await (await fetch(`${baseUrl}/api/light-points/not-a-number`)).json()).toMatchObject({
      success: false,
      message: 'Svetelný bod sa nenašiel',
    });
    expect(await (await fetch(`${baseUrl}/api/admin/street-lights`)).json()).toMatchObject({
      success: false,
      message: 'Authentication required',
    });
    expect((await fetch(`${baseUrl}/api/admin/street-lights/1`, { method: 'DELETE' })).status).toBe(401);
    expect((await fetch(`${baseUrl}/api/admin/reports/history`)).status).toBe(401);
    expect((await fetch(`${baseUrl}/api/admin/reports/overview`)).status).toBe(401);
  });

  it('sends the lamps compressed, and shows every change of them at once', async () => {
    await startApi();
    const inventoryNumber = `COV-LIST-${randomUUID()}`;
    seededInventory.push(inventoryNumber, `${inventoryNumber}-2`);
    const listed = async (encoding: string) => {
      const response = await fetch(`${baseUrl}/api/light-points`, { headers: { 'Accept-Encoding': encoding } });
      const { data } = (await response.json()) as { data: Array<Record<string, unknown>> };
      return {
        encoding: response.headers.get('content-encoding'),
        type: response.headers.get('content-type'),
        vary: response.headers.get('vary'),
        mine: data.filter((lamp) => String(lamp.inventory_number).startsWith(inventoryNumber)),
      };
    };
    expect((await listed('gzip')).mine).toEqual([]);

    const { id } = await createLightPoint({ inventory_number: inventoryNumber, latitude: 48.7164, longitude: 21.2611 });
    const lamp = { id, inventory_number: inventoryNumber, latitude: '48.7164', longitude: '21.2611' };
    const shape = { type: 'application/json; charset=utf-8', vary: 'Accept-Encoding', mine: [lamp] };
    expect(await listed('gzip, br')).toEqual({ ...shape, encoding: 'gzip' });
    expect(await listed('identity')).toEqual({ ...shape, encoding: null });

    await updateLightPoint(id, { inventory_number: `${inventoryNumber}-2` });
    expect((await listed('gzip')).mine).toEqual([{ ...lamp, inventory_number: `${inventoryNumber}-2` }]);
    await deleteLightPoint(id);
    expect((await listed('gzip')).mine).toEqual([]);
  });

  it('saves a report to PostgreSQL and exposes only metadata and notes in admin history', async () => {
    const admin = await createAdmin();
    await startApi();
    const login = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: admin.username, password: admin.password }),
    });
    expect(login.status).toBe(200);
    const adminCookies = cookieHeader(login);

    const inventoryNumber = `COV-REPORT-${randomUUID()}`;
    seededInventory.push(inventoryNumber);
    const createPoint = await fetch(`${baseUrl}/api/admin/street-lights`, {
      method: 'POST',
      headers: { Cookie: adminCookies, 'Content-Type': 'application/json' },
      body: JSON.stringify({ inventory_number: inventoryNumber, latitude: 48.7164, longitude: 21.2611 }),
    });
    expect(createPoint.status).toBe(201);
    const point = (await createPoint.json()) as { data: { id: number } };
    await pool.query(
      `INSERT INTO fault_report_history
         (submitted_at, service_code, fault_type_code, target_kind, light_point_id, target_geom)
       SELECT clock_timestamp() - interval '1 day', 2, 'Q10', 'light-point', id, geom
         FROM light_points WHERE id = $1`,
      [point.data.id],
    );

    const privateDescription = `PRIVATE-SYNTHETIC-REPORT-${randomUUID()}`;
    const privateAttachmentName = `PRIVATE-SYNTHETIC-FILE-${randomUUID()}.txt`;
    const privateAttachmentText = `%PDF-1.7 PRIVATE-SYNTHETIC-ATTACHMENT-${randomUUID()}`;
    const submission = new FormData();
    submission.set('properties[vyber_sluzby]', '2');
    submission.set('lightPointId', String(point.data.id));
    submission.set('properties[tel_cislo]', '+421900000000');
    submission.set('email', 'resident@example.test');
    submission.set('locale', 'sk');
    submission.set('submissionAttemptId', randomUUID());
    submission.set('properties[detail_decription]', privateDescription);
    submission.set('properties[typ_poruchy]', 'Q10');
    const submissionAttemptId = randomUUID();
    seededSubmissionAttemptIds.push(submissionAttemptId);
    submission.set('submissionAttemptId', submissionAttemptId);
    submission.append('files[]', new Blob([privateAttachmentText], { type: 'text/plain' }), privateAttachmentName);

    const publicResponse = await fetch(`${baseUrl}/api/reports`, {
      method: 'POST',
      body: submission,
    });
    const publicBody = await publicResponse.text();
    expect(publicResponse.status).toBe(200);
    expect(JSON.parse(publicBody)).toEqual({
      success: true,
      duplicate: false,
      forwarded: false,
      filesReceived: 1,
      receiptId: submissionAttemptId,
    });
    expect(publicBody).not.toContain('Posledné predchádzajúce hlásenie na svetelnom bode');
    for (const privateValue of [
      privateDescription,
      privateAttachmentName,
      privateAttachmentText,
      'resident@example.test',
      '+421900000000',
    ]) {
      expect(publicBody).not.toContain(privateValue);
    }

    const changedDescription = `PRIVATE-CHANGED-REPORT-${randomUUID()}`;
    submission.set('properties[detail_decription]', changedDescription);
    submission.set('properties[typ_poruchy]', 'Q1');
    const duplicateResponse = await fetch(`${baseUrl}/api/reports`, {
      method: 'POST',
      body: submission,
    });
    const duplicateBody = (await duplicateResponse.json()) as Record<string, unknown>;
    expect(duplicateResponse.status).toBe(200);
    expect(duplicateBody).toEqual({
      success: true,
      duplicate: true,
      forwarded: false,
      filesReceived: 1,
      receiptId: submissionAttemptId,
    });
    expect(JSON.stringify(duplicateBody)).not.toContain(changedDescription);
    const duplicatePersistence = await pool.query<{ attempts: string; matching_history: string; fault_type: string }>(
      `SELECT COUNT(DISTINCT attempt.attempt_id)::text AS attempts,
              COUNT(DISTINCT history.id)::text AS matching_history,
              MIN(history.fault_type_code) AS fault_type
         FROM report_submission_attempts attempt
         JOIN fault_report_history history ON history.id = attempt.history_id
        WHERE attempt.attempt_id = $1`,
      [submissionAttemptId],
    );
    expect(duplicatePersistence.rows[0]).toEqual({ attempts: '1', matching_history: '1', fault_type: 'Q10' });

    const historyResponse = await fetch(`${baseUrl}/api/admin/reports/history?limit=10&offset=0`, {
      headers: { Cookie: adminCookies },
    });
    expect(historyResponse.status).toBe(200);
    const historyBody = await historyResponse.text();
    expect(historyBody).toContain(`"light_point_id":${point.data.id}`);
    expect(historyBody).toContain('"service_code":2');
    expect(historyBody).toContain('"fault_type_code":"Q10"');
    expect(historyBody).toContain('"automatic_notes":["');
    expect(historyBody).toContain('"Posledné predchádzajúce hlásenie na svetelnom bode ');
    for (const privateValue of [
      privateDescription,
      privateAttachmentName,
      privateAttachmentText,
      'resident@example.test',
      '+421900000000',
    ]) {
      expect(historyBody).not.toContain(privateValue);
    }

    const persisted = await pool.query<{ row: string }>(
      `SELECT to_jsonb(report)::text AS row FROM fault_report_history report
        WHERE light_point_id = $1 ORDER BY submitted_at DESC, id DESC LIMIT 1`,
      [point.data.id],
    );
    expect(persisted.rows[0]?.row).toContain('Posledné predchádzajúce hlásenie na svetelnom bode ');
    for (const privateValue of [
      privateDescription,
      privateAttachmentName,
      privateAttachmentText,
      'resident@example.test',
      '+421900000000',
    ]) {
      expect(persisted.rows[0]?.row).not.toContain(privateValue);
    }

    // The stored history row carries no locality or location block any more.
    const nulls = await pool.query<{ locality: string | null; location_block_code: string | null }>(
      `SELECT history.locality, history.location_block_code
         FROM report_submission_attempts attempt
         JOIN fault_report_history history ON history.id = attempt.history_id
        WHERE attempt.attempt_id = $1`,
      [submissionAttemptId],
    );
    expect(nulls.rows[0]).toEqual({ locality: null, location_block_code: null });

    // A resident cannot point a report at an arbitrary map position any more.
    const customAttemptId = randomUUID();
    seededSubmissionAttemptIds.push(customAttemptId);
    const customSubmission = new FormData();
    customSubmission.set('properties[vyber_sluzby]', '2');
    customSubmission.set('lightPointId', String(point.data.id));
    customSubmission.set('properties[tel_cislo]', '+421900000000');
    customSubmission.set('email', 'resident@example.test');
    customSubmission.set('locale', 'sk');
    customSubmission.set('submissionAttemptId', customAttemptId);
    customSubmission.set('reportTarget', JSON.stringify({ kind: 'custom', latitude: 48.7164, longitude: 21.2611 }));
    const customResponse = await fetch(`${baseUrl}/api/reports`, { method: 'POST', body: customSubmission });
    expect(customResponse.status).toBe(400);
    const customPersistence = await pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM report_submission_attempts WHERE attempt_id = $1',
      [customAttemptId],
    );
    expect(customPersistence.rows[0]?.count).toBe('0');
  });

  it('answers 404 and records nothing when the selected lamp was deleted before the report arrived', async () => {
    await startApi();
    const attemptId = randomUUID();
    seededSubmissionAttemptIds.push(attemptId);
    const inventoryNumber = `COV-GONE-${randomUUID()}`;
    seededInventory.push(inventoryNumber);
    const inserted = await pool.query<{ id: number }>(
      `INSERT INTO light_points (inventory_number, geom)
       VALUES ($1, ST_SetSRID(ST_MakePoint(21.2611, 48.7164), 4326)) RETURNING id`,
      [inventoryNumber],
    );
    const lampId = inserted.rows[0]!.id;
    await pool.query('DELETE FROM light_points WHERE id = $1', [lampId]);

    const submission = new FormData();
    submission.set('properties[vyber_sluzby]', '2');
    submission.set('lightPointId', String(lampId));
    submission.set('properties[tel_cislo]', '+421900000000');
    submission.set('email', 'resident@example.test');
    submission.set('locale', 'sk');
    submission.set('submissionAttemptId', attemptId);

    const response = await fetch(`${baseUrl}/api/reports`, { method: 'POST', body: submission });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ success: false, error: { code: 'REPORT_INVALID_LAMP' } });
    const attempt = await pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM report_submission_attempts WHERE attempt_id = $1',
      [attemptId],
    );
    const history = await pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM fault_report_history WHERE light_point_id = $1',
      [lampId],
    );
    expect(attempt.rows[0]?.count).toBe('0');
    expect(history.rows[0]?.count).toBe('0');
  });

  it('rejects a report for a lamp outside the committed Košice polygon before persistence', async () => {
    await startApi(true);
    const attemptId = randomUUID();
    seededSubmissionAttemptIds.push(attemptId);
    const inventoryNumber = `COV-OUTSIDE-${randomUUID()}`;
    seededInventory.push(inventoryNumber);
    const inserted = await pool.query<{ id: number }>(
      `INSERT INTO light_points (inventory_number, geom)
       VALUES ($1, ST_SetSRID(ST_MakePoint(0, 0), 4326)) RETURNING id`,
      [inventoryNumber],
    );
    const lampId = inserted.rows[0]!.id;
    const submission = new FormData();
    submission.set('properties[vyber_sluzby]', '2');
    submission.set('lightPointId', String(lampId));
    submission.set('properties[tel_cislo]', '+421900000000');
    submission.set('email', 'resident@example.test');
    submission.set('locale', 'sk');
    submission.set('submissionAttemptId', attemptId);
    submission.set('properties[detail_decription]', 'Synthetic outside-location report');
    submission.set('properties[typ_poruchy]', 'Q10');

    const response = await fetch(`${baseUrl}/api/reports`, { method: 'POST', body: submission });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      success: false,
      error: { code: 'REPORT_INVALID_LAMP' },
    });

    const attempt = await pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM report_submission_attempts WHERE attempt_id = $1',
      [attemptId],
    );
    const history = await pool.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM fault_report_history WHERE light_point_id = $1',
      [lampId],
    );
    expect(attempt.rows[0]?.count).toBe('0');
    expect(history.rows[0]?.count).toBe('0');
  });
});
