import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import path from 'path';

export async function runMigrations(url = process.env.DATABASE_URL!) {
  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder: path.join(__dirname, '../../drizzle') });
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  require('dotenv/config');
  runMigrations().then(() => console.log('migrations applied'), (e) => { console.error(e); process.exit(1); });
}
