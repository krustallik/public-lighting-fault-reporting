import { rateLimit } from 'express-rate-limit';

/**
 * Residents do not log in, so only the address can be counted. A household or an office may share one,
 * hence a number no honest group reaches; a script stops at it.
 */
const REPORTS_PER_WINDOW = 20;
const REPORT_WINDOW_MS = 10 * 60 * 1000;

export const createReportRateLimit = () =>
  rateLimit({
    windowMs: REPORT_WINDOW_MS,
    limit: REPORTS_PER_WINDOW,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (request, response) => {
      // The attachments may still be arriving; a browser reads the answer only once they are taken.
      request.resume();
      response.setHeader('Cache-Control', 'no-store');
      response.status(429).json({
        success: false,
        error: { code: 'REPORT_RATE_LIMITED', message: 'Too many reports from this address. Try again later.' },
      });
    },
  });
