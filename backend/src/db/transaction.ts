import type { Pool, PoolClient } from 'pg';

/** Everything `run` writes is kept only when it finishes; any error undoes it all. */
export async function inTransaction<T>(
  database: Pick<Pool, 'connect'>,
  run: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await database.connect();
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
