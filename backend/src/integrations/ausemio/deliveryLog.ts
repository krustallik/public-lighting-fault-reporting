import type { Pool } from 'pg';
import { AUSEMIO_FIELDS } from '../../config/ausemioForm.js';
import { AUTO_BLOCK_TITLE } from '../../utils/reportDetailDescription.js';
import type { AusemioParts } from './buildReportMultipart.js';

export interface DeliveryLogEntry {
  status: 'sent' | 'failed' | 'unconfirmed';
  requestPayload: unknown;
  responsePayload: unknown;
  errorMessage?: string;
}

export type DeliveryLog = (entry: DeliveryLogEntry) => Promise<void>;

const HIDDEN = '[hidden]';

/**
 * What the log may keep of a report. The names of the fields and the values that say nothing about the resident
 * stay, so the request can be compared with the city form. Phone, e-mail, the resident's words and file names never do.
 */
export function withoutPersonalData(parts: AusemioParts): Array<{ key: string; value: unknown }> {
  return parts.map(([key, value]) => {
    if (typeof value !== 'string') return { key, value: { file: true, sizeBytes: value.size, mediaType: value.type } };
    switch (key) {
      case AUSEMIO_FIELDS.phone:
      case AUSEMIO_FIELDS.email:
      case AUSEMIO_FIELDS.otherFault:
        return { key, value: HIDDEN };
      case AUSEMIO_FIELDS.detailDescription: {
        // The block added by this application holds only the lamp and the code of the report.
        const block = value.indexOf(AUTO_BLOCK_TITLE);
        if (block < 0) return { key, value: HIDDEN };
        return { key, value: block === 0 ? value : `${HIDDEN}\n${value.slice(block)}` };
      }
      default:
        return { key, value };
    }
  });
}

/** Writes to `integration_logs`, the table behind the log page of the admin. */
export function createPostgresDeliveryLog(pool: Pick<Pool, 'query'>): DeliveryLog {
  return async ({ status, requestPayload, responsePayload, errorMessage }) => {
    await pool.query(
      `INSERT INTO integration_logs (integration_type, request_payload, response_payload, status, error_message)
       VALUES ('ausemio', $1::jsonb, $2::jsonb, $3, $4)`,
      [JSON.stringify(requestPayload), JSON.stringify(responsePayload), status, errorMessage ?? null],
    );
  };
}
