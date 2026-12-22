import { Router } from 'express';
import { pool } from '../db/pool.js';

const router = Router();

/** Answers only when the database does too, so the release script can wait for it. */
router.get('/health', (_request, response, next) => {
  pool.query('SELECT 1').then(() => response.json({ status: 'ok' }), next);
});

export default router;
