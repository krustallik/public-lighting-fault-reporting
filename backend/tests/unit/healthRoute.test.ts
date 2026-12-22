import express, { type NextFunction, type Request, type Response } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listen, stopListening } from '../support/httpServer.js';

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock('../../src/db/pool.js', () => ({ pool: { query } }));

const { default: healthRoutes } = await import('../../src/routes/health.routes.js');

afterEach(stopListening);

describe('GET /health', () => {
  it('is healthy only while the database answers', async () => {
    const app = express().use(healthRoutes);
    app.use((_error: unknown, _request: Request, response: Response, _next: NextFunction) => {
      response.sendStatus(500);
    });
    const baseUrl = await listen(app);

    query.mockResolvedValueOnce({ rows: [] });
    const healthy = await fetch(`${baseUrl}/health`);
    expect([healthy.status, await healthy.json()]).toEqual([200, { status: 'ok' }]);

    query.mockRejectedValueOnce(new Error('connection refused'));
    expect((await fetch(`${baseUrl}/health`)).status).toBe(500);
  });
});
