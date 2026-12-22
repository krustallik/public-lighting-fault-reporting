import { randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import { config } from '../config/index.js';
import { pool } from '../db/pool.js';
import { inTransaction } from '../db/transaction.js';

const LAMPS = 48;

/** Fills an empty development database with made-up lamps and one administrator. */
async function seedDemo(): Promise<string> {
  if (config.nodeEnv === 'production') throw new Error('Demo data must not be loaded in production.');
  const password = randomBytes(12).toString('base64url');
  await inTransaction(pool, async (client) => {
    const { rows } = await client.query<{ used: boolean }>(
      'SELECT EXISTS (SELECT 1 FROM light_points) OR EXISTS (SELECT 1 FROM admins) AS used',
    );
    if (rows[0]?.used) throw new Error('The database already contains data; nothing was changed.');
    await client.query(
      `INSERT INTO light_points (inventory_number, geom)
       SELECT 'DEMO-' || lpad(n::text, 3, '0'),
              ST_SetSRID(ST_MakePoint(21.247 + ((n - 1) % 8) * 0.0035, 48.708 + ((n - 1) / 8) * 0.003), 4326)
         FROM generate_series(1, $1::int) AS n`,
      [LAMPS],
    );
    await client.query('INSERT INTO admins (username, password_hash, full_name) VALUES ($1, $2, $3)', [
      'admin',
      await bcrypt.hash(password, 12),
      'Demo administrator',
    ]);
  });
  return password;
}

try {
  const password = await seedDemo();
  console.info(`Created ${LAMPS} lamps and the administrator "admin" with the password: ${password}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Loading the demo data failed.');
  process.exitCode = 1;
} finally {
  await pool.end();
}
