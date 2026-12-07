import { Pool } from 'pg';

let pool: Pool | null = null;
export function testPool(): Pool {
  if (!pool) pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  return pool;
}

/** Wipes all data. TRUNCATE does not fire the row-level immutability triggers. */
export async function resetDb(): Promise<void> {
  const p = testPool();
  const { rows } = await p.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT LIKE '%drizzle%'`,
  );
  if (rows.length) await p.query(`TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
}

export async function closeTestPool() {
  await pool?.end();
  pool = null;
}
