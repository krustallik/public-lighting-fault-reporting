import { randomBytes } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';

/** How long a report without an answer from the city must wait before it may be sent again. */
export const DELIVERY_RETRY_SECONDS = 600;

/** An earlier try to send the same report to the city. */
export interface EarlierDelivery {
  code: string;
  status: 'sent' | 'unconfirmed';
  /** Null when the server stopped before the report was recorded. */
  history_id: string | null;
  light_point_id: number;
  /** As text: a JavaScript date would lose the microseconds. */
  attempted_at: string;
  wait_seconds: number;
}

interface StartedDelivery {
  id: string;
  code: string;
  lightPointId: number;
  faultTypeCode: string | undefined;
}

/** Short enough to read aloud, e.g. `7F3A-21`. */
export function createDeliveryCode(): string {
  const hex = randomBytes(3).toString('hex').toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4)}`;
}

export async function findEarlierDelivery(client: PoolClient, attemptId: string): Promise<EarlierDelivery | undefined> {
  const { rows } = await client.query<EarlierDelivery>(
    `SELECT code, status, history_id::text, light_point_id, attempted_at::text,
            GREATEST(0, CEIL($2 - EXTRACT(EPOCH FROM clock_timestamp() - attempted_at)))::int AS wait_seconds
       FROM report_deliveries WHERE attempt_id = $1`,
    [attemptId, DELIVERY_RETRY_SECONDS],
  );
  return rows[0];
}

/** Written on its own connection: this trace must survive whatever happens to the open transaction. */
export async function noteDeliveryStarted(pool: Pick<Pool, 'query'>, delivery: StartedDelivery): Promise<void> {
  await pool.query(
    `INSERT INTO report_deliveries (attempt_id, code, light_point_id, fault_type_code) VALUES ($1, $2, $3, $4)
     ON CONFLICT (attempt_id) DO UPDATE SET attempted_at = clock_timestamp()`,
    [delivery.id, delivery.code, delivery.lightPointId, delivery.faultTypeCode ?? null],
  );
}

/** The refusal concerns this try only; an earlier one without an answer may still have arrived. */
export async function noteDeliveryRefused(
  pool: Pick<Pool, 'query'>,
  deliveryId: string,
  earlier: EarlierDelivery | undefined,
): Promise<void> {
  if (earlier) {
    await pool.query('UPDATE report_deliveries SET attempted_at = $2 WHERE attempt_id = $1', [
      deliveryId,
      earlier.attempted_at,
    ]);
  } else {
    await pool.query('DELETE FROM report_deliveries WHERE attempt_id = $1', [deliveryId]);
  }
}

export async function noteDeliveryResult(
  client: PoolClient,
  deliveryId: string,
  historyId: string,
  status: EarlierDelivery['status'],
): Promise<void> {
  await client.query('UPDATE report_deliveries SET history_id = $2, status = $3 WHERE attempt_id = $1', [
    deliveryId,
    historyId,
    status,
  ]);
}
