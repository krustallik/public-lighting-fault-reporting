import bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AUTH_COOKIE } from '../../src/config/auth.js';
import { pool } from '../../src/db/pool.js';
import {
  seededUsers,
  seededActivityActors,
  seededInventory,
  seededImportFiles,
  baseUrl,
  startApi,
  createAdmin,
  cookieHeader,
  cleanUpAfterEachTest,
} from '../support/apiServer.js';
import { databaseTestsEnabled } from '../support/testDatabase.js';

cleanUpAfterEachTest();

describe.skipIf(!databaseTestsEnabled)('admin HTTP API with a real database', () => {
  it('lets only the first administrator manage the accounts, and what they do works at once', async () => {
    const [main, second, third] = [await createAdmin(), await createAdmin(), await createAdmin()];
    const {
      rows: [lowest],
    } = await pool.query<{ id: number }>('SELECT min(id) AS id FROM admins');
    expect(lowest.id, 'another test left its administrator behind').toBe(main.id);
    await startApi();
    const signIn = async ({ username, password }: { username: string; password: string }) => {
      const response = await fetch(`${baseUrl}/api/admin/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      return {
        status: response.status,
        cookie: cookieHeader(response),
        body: (await response.json()) as { data?: { isMain: boolean } },
      };
    };
    const call = (cookie: string, method: string, path: string, body?: unknown) =>
      fetch(`${baseUrl}/api/admin${path}`, {
        method,
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const [asMain, asSecond, asThird] = [await signIn(main), await signIn(second), await signIn(third)];
    expect([asMain, asSecond].map(({ body }) => body.data?.isMain)).toEqual([true, false]);

    for (const [method, path, body] of [
      ['GET', '/accounts', undefined],
      ['DELETE', `/accounts/${third.id}`, undefined],
      ['PUT', `/accounts/${main.id}/password`, { password: 'synthetic-taken-over' }],
    ] as const) {
      expect((await call(asSecond.cookie, method, path, body)).status, `${method} ${path}`).toBe(403);
      expect((await call('', method, path, body)).status, `${method} ${path}`).toBe(401);
    }

    const { data } = (await (await call(asMain.cookie, 'GET', '/accounts')).json()) as {
      data: Array<Record<string, unknown>>;
    };
    expect(data.map(({ id, isMain }) => [id, isMain])).toEqual([
      [main.id, true],
      [second.id, false],
      [third.id, false],
    ]);
    expect(Object.keys(data[0]).sort()).toEqual(['createdAt', 'fullName', 'id', 'isMain', 'username']);

    expect((await call(asMain.cookie, 'PUT', `/accounts/${second.id}/password`, { password: 'short' })).status).toBe(
      400,
    );
    expect((await call(asSecond.cookie, 'GET', '/logs/activity')).status).toBe(200);
    expect(
      (await call(asMain.cookie, 'PUT', `/accounts/${second.id}/password`, { password: 'synthetic-new-password' }))
        .status,
    ).toBe(200);
    expect((await call(asSecond.cookie, 'GET', '/logs/activity')).status).toBe(401);
    expect((await call(asSecond.cookie, 'POST', '/auth/refresh')).status).toBe(401);
    expect((await signIn(second)).status).toBe(401);
    expect((await signIn({ ...second, password: 'synthetic-new-password' })).status).toBe(200);

    expect((await call(asMain.cookie, 'DELETE', `/accounts/${third.id}`)).status).toBe(200);
    expect((await call(asThird.cookie, 'GET', '/logs/activity')).status).toBe(401);
    expect((await signIn(third)).status).toBe(401);
    expect((await call(asMain.cookie, 'DELETE', `/accounts/${main.id}`)).status).toBe(409);
    for (const id of [third.id, '0', '99999999999', 'x']) {
      expect((await call(asMain.cookie, 'DELETE', `/accounts/${id}`)).status, String(id)).toBe(404);
    }
    const log = (await (await call(asMain.cookie, 'GET', '/logs/activity?limit=100')).json()) as {
      data: { items: Array<Record<string, unknown>> };
    };
    expect(log.data.items.filter(({ action }) => /^admin_/.test(String(action))).slice(0, 2)).toMatchObject([
      { action: 'admin_deleted', entity_name: third.username, admin_username: main.username },
      { action: 'admin_password_changed', entity_name: second.username, admin_username: main.username },
    ]);
  });

  it('logs in, performs inventory CRUD and export, and serves activity and import history through the protected API', async () => {
    const admin = await createAdmin();
    await startApi();
    const missingCredentials = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: ' ', password: '' }),
    });
    expect(missingCredentials.status).toBe(400);
    const badCredentials = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: admin.username, password: 'wrong-password' }),
    });
    expect(badCredentials.status).toBe(401);
    expect(await (await fetch(`${baseUrl}/api/admin/auth/me`)).json()).toMatchObject({ success: true, data: null });
    expect(
      await (
        await fetch(`${baseUrl}/api/admin/auth/me`, { headers: { Cookie: `${AUTH_COOKIE.access}=malformed` } })
      ).json(),
    ).toMatchObject({ success: true, data: null });
    expect((await fetch(`${baseUrl}/api/admin/auth/refresh`, { method: 'POST' })).status).toBe(401);
    expect(
      (
        await fetch(`${baseUrl}/api/admin/auth/refresh`, {
          method: 'POST',
          headers: { Cookie: `${AUTH_COOKIE.refresh}=malformed` },
        })
      ).status,
    ).toBe(401);

    const login = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: admin.username, password: admin.password }),
    });
    expect(login.status).toBe(200);
    const cookies = cookieHeader(login);
    expect(cookies).toContain(`${AUTH_COOKIE.access}=`);
    expect(cookies).toContain(`${AUTH_COOKIE.refresh}=`);
    expect(await login.json()).toMatchObject({ success: true, data: { id: admin.id, username: admin.username } });
    const headers = { Cookie: cookies, 'Content-Type': 'application/json' };
    // The short token is gone after an hour, the renewal token stays: 401 tells the page to renew the session.
    const renewalOnly = cookies.split('; ').find((value) => value.startsWith(`${AUTH_COOKIE.refresh}=`))!;
    expect((await fetch(`${baseUrl}/api/admin/auth/me`, { headers: { Cookie: renewalOnly } })).status).toBe(401);
    expect(
      (
        await fetch(`${baseUrl}/api/admin/auth/me`, {
          headers: { Cookie: `${AUTH_COOKIE.access}=expired; ${renewalOnly}` },
        })
      ).status,
    ).toBe(401);

    expect(
      (
        await fetch(`${baseUrl}/api/admin/accounts`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'unauthorized-test', password: 'synthetic-strong-password' }),
        })
      ).status,
    ).toBe(401);
    const secondUsername = `coverage-admin-${randomUUID()}`;
    const secondPassword = 'synthetic-second-admin-password';
    const provisionedResponse = await fetch(`${baseUrl}/api/admin/accounts`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ username: secondUsername, password: secondPassword, fullName: 'Synthetic Second Admin' }),
    });
    expect(provisionedResponse.status).toBe(201);
    seededUsers.push(secondUsername);
    const provisioned = (await provisionedResponse.json()) as { data: { id: number; username: string } };
    expect(provisioned.data).toMatchObject({ username: secondUsername, id: expect.any(Number) });
    const storedSecond = await pool.query<{ password_hash: string }>('SELECT password_hash FROM admins WHERE id = $1', [
      provisioned.data.id,
    ]);
    expect(storedSecond.rows[0]?.password_hash).not.toBe(secondPassword);
    expect(await bcrypt.compare(secondPassword, storedSecond.rows[0]!.password_hash)).toBe(true);
    const secondLogin = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: secondUsername, password: secondPassword }),
    });
    expect(secondLogin.status).toBe(200);
    const secondCookies = cookieHeader(secondLogin);
    expect(
      await (await fetch(`${baseUrl}/api/admin/auth/me`, { headers: { Cookie: secondCookies } })).json(),
    ).toMatchObject({ success: true, data: { id: provisioned.data.id, username: secondUsername } });
    const accountAudit = await pool.query<{ actor_username_snapshot: string; entity_id: number }>(
      `SELECT actor_username_snapshot, entity_id FROM admin_activity_logs
        WHERE action = 'admin_created' AND entity_id = $1 ORDER BY id DESC LIMIT 1`,
      [provisioned.data.id],
    );
    expect(accountAudit.rows[0]).toMatchObject({
      actor_username_snapshot: admin.username,
      entity_id: provisioned.data.id,
    });

    const tieTime = '2099-01-01T00:00:00.000Z';
    const tieActors = [`synthetic-order-${randomUUID()}-a`, `synthetic-order-${randomUUID()}-b`];
    seededActivityActors.push(...tieActors);
    await pool.query(
      `INSERT INTO admin_activity_logs
         (admin_id, action, details, actor_username_snapshot, created_at)
       VALUES (NULL, 'synthetic_order_test', '{}'::jsonb, $1, $3),
              (NULL, 'synthetic_order_test', '{}'::jsonb, $2, $3)
       `,
      [tieActors[0], tieActors[1], tieTime],
    );
    const tieEvents = await pool.query<{ id: number; actor_username_snapshot: string }>(
      `SELECT id, actor_username_snapshot FROM admin_activity_logs
        WHERE actor_username_snapshot = ANY($1::text[]) ORDER BY id ASC`,
      [tieActors],
    );
    expect(tieEvents.rows).toHaveLength(2);
    const activityPageOne = await fetch(`${baseUrl}/api/admin/logs/activity?limit=1&page=1`, { headers });
    const activityPageTwo = await fetch(`${baseUrl}/api/admin/logs/activity?limit=1&page=2`, { headers });
    const activityOne = (await activityPageOne.json()) as {
      data: { items: Array<{ id: number; admin_username: string }> };
    };
    const activityTwo = (await activityPageTwo.json()) as {
      data: { items: Array<{ id: number; admin_username: string }> };
    };
    expect(activityOne.data.items[0]).toMatchObject({
      id: tieEvents.rows[1]!.id,
      admin_username: tieEvents.rows[1]!.actor_username_snapshot,
    });
    expect(activityTwo.data.items[0]).toMatchObject({
      id: tieEvents.rows[0]!.id,
      admin_username: tieEvents.rows[0]!.actor_username_snapshot,
    });

    const refreshed = await fetch(`${baseUrl}/api/admin/auth/refresh`, {
      method: 'POST',
      headers: { Cookie: cookies },
    });
    expect(refreshed.status).toBe(200);
    const refreshedCookies = cookieHeader(refreshed);
    expect(refreshedCookies).toContain(`${AUTH_COOKIE.refresh}=`);
    expect(refreshedCookies).not.toBe(cookies);
    expect(
      (
        await fetch(`${baseUrl}/api/admin/auth/refresh`, {
          method: 'POST',
          headers: {
            Cookie: `${AUTH_COOKIE.refresh}=${
              cookies
                .split('; ')
                .find((value) => value.startsWith(`${AUTH_COOKIE.refresh}=`))
                ?.split('=')[1]
            }`,
          },
        })
      ).status,
    ).toBe(401);

    expect(await (await fetch(`${baseUrl}/api/admin/auth/me`, { headers })).json()).toMatchObject({
      success: true,
      data: { id: admin.id },
    });
    const inventoryNumber = `COV-${randomUUID()}`;
    seededInventory.push(inventoryNumber);
    const createdResponse = await fetch(`${baseUrl}/api/admin/street-lights`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ inventory_number: inventoryNumber, latitude: 48.7164, longitude: 21.2611 }),
    });
    expect(createdResponse.status).toBe(201);
    const created = (await createdResponse.json()) as { data: { id: number; inventory_number: string } };
    expect(created.data.inventory_number).toBe(inventoryNumber);
    expect((await fetch(`${baseUrl}/api/light-points/${created.data.id}`)).status).toBe(200);

    await pool.query(
      `INSERT INTO fault_report_history
         (submitted_at, service_code, fault_type_code, target_kind, light_point_id, target_geom, automatic_notes)
       SELECT clock_timestamp(), 2, 'Q10', 'light-point', id, geom, ARRAY['Synthetic operator recurrence note.']::text[]
         FROM light_points WHERE id = $1`,
      [created.data.id],
    );
    const reportHistory = await fetch(`${baseUrl}/api/admin/reports/history?limit=10&offset=0`, { headers });
    const historyBody = await reportHistory.text();
    expect(reportHistory.status).toBe(200);
    expect(historyBody).toContain('Synthetic operator recurrence note.');
    expect(historyBody).toContain('"light_point_id":' + created.data.id);
    expect(historyBody).not.toContain('telephone');
    expect(historyBody).not.toContain('email');
    expect(historyBody).not.toContain('description');
    expect((await fetch(`${baseUrl}/api/admin/reports/history?limit=101`, { headers })).status).toBe(400);
    const overview = await fetch(`${baseUrl}/api/admin/reports/overview`, { headers });
    expect(overview.status).toBe(200);
    expect(await overview.json()).toMatchObject({
      success: true,
      data: {
        inventoryTotal: expect.any(Number),
        reports24h: expect.any(Number),
        reports7d: expect.any(Number),
        reports30d: expect.any(Number),
        recent: expect.arrayContaining([
          expect.objectContaining({ automatic_notes: ['Synthetic operator recurrence note.'] }),
        ]),
      },
    });

    const listed = await fetch(
      `${baseUrl}/api/admin/street-lights?search=${encodeURIComponent(inventoryNumber)}&page=1&limit=5`,
      { headers },
    );
    expect(await listed.json()).toMatchObject({
      success: true,
      data: { items: [{ id: created.data.id, inventory_number: inventoryNumber }] },
    });
    const filtered = await fetch(
      `${baseUrl}/api/admin/street-lights?page=0&limit=0&status=active&district=Synthetic&sortBy=address&sortOrder=desc`,
      { headers },
    );
    expect(await filtered.json()).toMatchObject({ success: true, data: { pagination: { page: 1, limit: 20 } } });
    const sortedById = await fetch(
      `${baseUrl}/api/admin/street-lights?search=${encodeURIComponent(inventoryNumber)}&sortBy=inventory_number&sortOrder=desc`,
      { headers },
    );
    const sortedBody = (await sortedById.json()) as { data: { items: Array<Record<string, unknown>> } };
    expect(sortedBody.data.items).toEqual([
      expect.objectContaining({ id: created.data.id, inventory_number: inventoryNumber }),
    ]);
    expect(Object.keys(sortedBody.data.items[0]).sort()).toEqual([
      'created_at',
      'id',
      'inventory_number',
      'last_report',
      'latitude',
      'longitude',
      'report_count',
      'updated_at',
    ]);
    // Reports of earlier test runs can still reference this id (history has no foreign key), so start clean.
    await pool.query('DELETE FROM fault_report_history WHERE light_point_id = $1', [created.data.id]);
    const cleanList = (await (
      await fetch(`${baseUrl}/api/admin/street-lights?search=${encodeURIComponent(inventoryNumber)}`, { headers })
    ).json()) as { data: { items: Array<Record<string, unknown>> } };
    expect(cleanList.data.items[0]).toMatchObject({ report_count: 0, last_report: null });

    // Per-lamp report counts honour the requested period; reports of other lamps are not mixed in.
    const insertReport = (interval: string) =>
      pool.query(
        `INSERT INTO fault_report_history (submitted_at, service_code, locality, fault_type_code, target_kind, light_point_id, target_geom)
       VALUES (NOW() - $2::interval, 2, 'test', 'Q', 'light-point', $1, ST_SetSRID(ST_MakePoint(21.25, 48.72), 4326))`,
        [created.data.id, interval],
      );
    await insertReport('2 hours');
    await insertReport('40 days');
    try {
      const countFor = async (period: string) => {
        const response = await fetch(
          `${baseUrl}/api/admin/street-lights?search=${encodeURIComponent(inventoryNumber)}&period=${period}`,
          { headers },
        );
        expect(response.status).toBe(200);
        const body = (await response.json()) as {
          data: { items: Array<{ report_count: number; last_report: string | null }> };
        };
        return body.data.items[0];
      };
      expect((await countFor('24h')).report_count).toBe(1);
      expect((await countFor('7d')).report_count).toBe(1);
      expect((await countFor('90d')).report_count).toBe(2);
      const everything = await countFor('all');
      expect(everything.report_count).toBe(2);
      expect(everything.last_report).not.toBeNull();
      // The paged table of reported lamps leaves out lamps without a report in the period, in the rows and in the total.
      const reported = async (period: string) => {
        const response = await fetch(
          `${baseUrl}/api/admin/street-lights?reportedOnly=true&sortBy=report_count&sortOrder=desc&limit=100&period=${period}`,
          { headers },
        );
        const body = (await response.json()) as {
          data: { items: Array<{ id: number; report_count: number }>; pagination: { total: number } };
        };
        return body.data;
      };
      await pool.query(
        "UPDATE fault_report_history SET submitted_at = NOW() - INTERVAL '40 days' WHERE light_point_id = $1",
        [created.data.id],
      );
      const quarter = await reported('90d');
      expect(quarter.items.find(({ id }) => id === created.data.id)?.report_count).toBe(2);
      expect(quarter.items.every(({ report_count }) => report_count > 0)).toBe(true);
      expect(quarter.pagination.total).toBe(quarter.items.length);
      const month = await reported('30d');
      expect(month.items.some(({ id }) => id === created.data.id)).toBe(false);
      expect(month.pagination.total).toBe(month.items.length);
      expect((await fetch(`${baseUrl}/api/admin/street-lights?period=1y`, { headers })).status).toBe(400);
      expect(
        (await fetch(`${baseUrl}/api/admin/street-lights?sortBy=report_count&sortOrder=desc&period=30d`, { headers }))
          .status,
      ).toBe(200);
      expect(
        (await fetch(`${baseUrl}/api/admin/street-lights?sortBy=last_report&sortOrder=desc`, { headers })).status,
      ).toBe(200);
    } finally {
      await pool.query('DELETE FROM fault_report_history WHERE light_point_id = $1', [created.data.id]);
    }
    expect((await fetch(`${baseUrl}/api/admin/street-lights?sortBy=lamp_type&sortOrder=asc`, { headers })).status).toBe(
      200,
    );
    expect(
      (await fetch(`${baseUrl}/api/admin/street-lights?sortBy=untrusted-column&sortOrder=sideways`, { headers }))
        .status,
    ).toBe(200);
    expect((await fetch(`${baseUrl}/api/admin/street-lights/${created.data.id}`, { headers })).status).toBe(200);
    const updated = await fetch(`${baseUrl}/api/admin/street-lights/${created.data.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ inventoryNumber, latitude: 48.7166, address: 'ignored', status: 'maintenance' }),
    });
    const updatedBody = (await updated.json()) as { success: boolean; data: Record<string, unknown> };
    expect(updatedBody).toMatchObject({
      success: true,
      data: { inventory_number: inventoryNumber, latitude: '48.7166' },
    });
    expect(updatedBody.data).not.toHaveProperty('address');
    expect(updatedBody.data).not.toHaveProperty('status');

    // A number already in the inventory is the operator's mistake, not a server failure.
    const taken = { inventory_number: inventoryNumber, latitude: 48.71, longitude: 21.26 };
    const duplicate = await fetch(`${baseUrl}/api/admin/street-lights`, {
      method: 'POST',
      headers,
      body: JSON.stringify(taken),
    });
    expect(duplicate.status).toBe(409);
    expect(await duplicate.text()).toContain(`Číslo stožiara ${inventoryNumber} už v evidencii existuje`);
    const otherNumber = `COV-${randomUUID()}`;
    seededInventory.push(otherNumber);
    const other = (await (
      await fetch(`${baseUrl}/api/admin/street-lights`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...taken, inventory_number: otherNumber }),
      })
    ).json()) as { data: { id: number } };
    const renamed = await fetch(`${baseUrl}/api/admin/street-lights/${other.data.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify(taken),
    });
    expect(renamed.status).toBe(409);

    const exportResponse = await fetch(
      `${baseUrl}/api/admin/street-lights/export?format=json&search=${encodeURIComponent(inventoryNumber)}`,
      { headers },
    );
    expect(exportResponse.status).toBe(200);
    expect(await exportResponse.text()).toContain(inventoryNumber);
    expect((await fetch(`${baseUrl}/api/admin/street-lights/export?format=exe`, { headers })).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/admin/street-lights/export`, { headers })).status).toBe(200);
    expect((await fetch(`${baseUrl}/api/admin/street-lights/export?format=geojson`, { headers })).status).toBe(200);

    const camelCaseInventory = `COV-ALIAS-${randomUUID()}`;
    seededInventory.push(camelCaseInventory);
    const aliasCreated = await fetch(`${baseUrl}/api/admin/street-lights`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ inventoryNumber: camelCaseInventory, latitude: 48.7165, longitude: 21.2612 }),
    });
    expect(aliasCreated.status).toBe(201);
    expect(await aliasCreated.json()).toMatchObject({ success: true, data: { inventory_number: camelCaseInventory } });

    const importFilename = `coverage-import-${randomUUID()}.json`;
    seededImportFiles.push(importFilename);
    const importBody = new FormData();
    importBody.append(
      'file',
      new Blob(
        [
          JSON.stringify([
            {
              inventory_number: `IMPORT-${randomUUID()}`,
              latitude: 48.718,
              longitude: 21.263,
              address: 'extra columns are ignored',
            },
            { inventory_number: '', latitude: 48.719, longitude: 21.264 },
          ]),
        ],
        { type: 'application/json' },
      ),
      importFilename,
    );
    const previewResponse = await fetch(`${baseUrl}/api/admin/street-lights/import/preview`, {
      method: 'POST',
      headers: { Cookie: cookies },
      body: importBody,
    });
    expect(previewResponse.status).toBe(200);
    const preview = (await previewResponse.json()) as {
      data: { previewId: string; summary: { toCreate: number; errors: number } };
    };
    expect(preview.data.summary).toMatchObject({ toCreate: 1, errors: 1 });
    const defaultPreviewRows = await fetch(
      `${baseUrl}/api/admin/street-lights/import/preview/${preview.data.previewId}`,
      { headers: { Cookie: cookies } },
    );
    expect(await defaultPreviewRows.json()).toMatchObject({
      success: true,
      data: { pagination: { page: 1, limit: 25 } },
    });
    const sortedPreviewRows = await fetch(
      `${baseUrl}/api/admin/street-lights/import/preview/${preview.data.previewId}?page=1&limit=25&sortBy=action&sortOrder=desc`,
      { headers: { Cookie: cookies } },
    );
    const sortedPreview = (await sortedPreviewRows.json()) as {
      data: { results: Array<{ rowIndex: number; action: string }> };
    };
    expect(sortedPreview.data.results.map(({ action }) => action)).toEqual(['error', 'create']);
    expect(sortedPreview.data.results[0]).toMatchObject({ rowIndex: 2, action: 'error' });
    const invalidPreviewPage = await fetch(
      `${baseUrl}/api/admin/street-lights/import/preview/${preview.data.previewId}?page=bad`,
      { headers: { Cookie: cookies } },
    );
    expect(invalidPreviewPage.status).toBe(400);
    const previewRows = await fetch(
      `${baseUrl}/api/admin/street-lights/import/preview/${preview.data.previewId}?page=1&limit=10`,
      { headers: { Cookie: cookies } },
    );
    expect(await previewRows.json()).toMatchObject({
      success: true,
      data: { totalRows: 2, results: expect.any(Array) },
    });
    expect(
      (
        await fetch(`${baseUrl}/api/admin/street-lights/import/preview`, {
          method: 'POST',
          headers: { Cookie: cookies },
          body: new FormData(),
        })
      ).status,
    ).toBe(400);
    const emptyImport = new FormData();
    emptyImport.append('file', new Blob(['[]'], { type: 'application/json' }), `coverage-empty-${randomUUID()}.json`);
    expect(
      (
        await fetch(`${baseUrl}/api/admin/street-lights/import/preview`, {
          method: 'POST',
          headers: { Cookie: cookies },
          body: emptyImport,
        })
      ).status,
    ).toBe(400);
    const missingConfirmation = await fetch(`${baseUrl}/api/admin/street-lights/import/confirm`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ previewId: preview.data.previewId }),
    });
    expect(missingConfirmation.status).toBe(400);
    const confirmation = await fetch(`${baseUrl}/api/admin/street-lights/import/confirm`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ previewId: preview.data.previewId, allowUpdate: false }),
    });
    expect(confirmation.status).toBe(202);
    const batch = (await confirmation.json()) as { data: { batchId: number } };
    expect((await fetch(`${baseUrl}/api/admin/street-lights/imports/${batch.data.batchId}`, { headers })).status).toBe(
      200,
    );
    expect((await fetch(`${baseUrl}/api/admin/street-lights/imports/999999`, { headers })).status).toBe(404);
    expect(
      (
        await fetch(`${baseUrl}/api/admin/street-lights/imports/${batch.data.batchId}/rows?limit=10&cursor=0`, {
          headers,
        })
      ).status,
    ).toBe(200);
    expect(
      (await fetch(`${baseUrl}/api/admin/street-lights/imports/${batch.data.batchId}/rows`, { headers })).status,
    ).toBe(200);
    expect(
      (await fetch(`${baseUrl}/api/admin/street-lights/imports/${batch.data.batchId}/rows?limit=bad`, { headers }))
        .status,
    ).toBe(400);
    expect((await fetch(`${baseUrl}/api/admin/street-lights/imports/not-a-number`, { headers })).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/admin/street-lights/imports/999999/rows`, { headers })).status).toBe(404);

    expect((await fetch(`${baseUrl}/api/admin/street-lights/not-a-number`, { headers })).status).toBe(400);
    expect(await (await fetch(`${baseUrl}/api/admin/street-lights/not-a-number`, { headers })).json()).toMatchObject({
      success: false,
      message: 'Neplatné ID svetelného bodu',
    });
    expect(
      (
        await fetch(`${baseUrl}/api/admin/street-lights/not-a-number`, {
          method: 'PUT',
          headers,
          body: JSON.stringify({ address: 'invalid id' }),
        })
      ).status,
    ).toBe(400);
    expect((await fetch(`${baseUrl}/api/admin/street-lights/not-a-number`, { method: 'DELETE', headers })).status).toBe(
      400,
    );

    expect((await fetch(`${baseUrl}/api/admin/logs/activity`, { headers })).status).toBe(200);
    expect(await (await fetch(`${baseUrl}/api/admin/logs/imports?limit=3&offset=0`, { headers })).json()).toMatchObject(
      { success: true, data: { limit: 3, offset: 0 } },
    );
    expect((await fetch(`${baseUrl}/api/admin/logs/imports?limit=0`, { headers })).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/admin/logs/integration`, { headers })).status).toBe(200);

    expect(
      (await fetch(`${baseUrl}/api/admin/street-lights/${created.data.id}`, { method: 'DELETE', headers })).status,
    ).toBe(200);
    expect((await fetch(`${baseUrl}/api/admin/street-lights/${created.data.id}`, { headers })).status).toBe(404);
    const logout = await fetch(`${baseUrl}/api/admin/auth/logout`, { method: 'POST', headers });
    expect(await logout.json()).toMatchObject({ success: true, message: 'Logged out' });
    expect(logout.headers.get('set-cookie')).toContain(`${AUTH_COOKIE.access}=`);
  });
});
