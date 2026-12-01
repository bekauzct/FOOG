import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { pool } from './db.js';
import { config } from './config.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

export async function migrate() {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  const { rows } = await pool.query('SELECT name FROM schema_migrations');
  const applied = new Set(rows.map((r) => r.name));
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = await fs.readFile(path.join(dir, file), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations(name) VALUES ($1)', [file]);
      await client.query('COMMIT');
      console.log(`[migrate] applied ${file}`);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}

/** Creates or promotes the admin account defined by ADMIN_EMAIL / ADMIN_PASSWORD. */
export async function seedAdmin() {
  if (!config.adminEmail || !config.adminPassword) return;
  const email = config.adminEmail.toLowerCase();
  const { rows } = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
  if (rows.length) {
    await pool.query(`UPDATE users SET role = 'admin' WHERE email = $1`, [email]);
    return;
  }
  const hash = await bcrypt.hash(config.adminPassword, 10);
  await pool.query(
    `INSERT INTO users(name, email, password_hash, role) VALUES ('Administrator', $1, $2, 'admin')`,
    [email, hash],
  );
  console.log(`[migrate] admin account created: ${email}`);
}

/** Games live in memory; anything still open after a restart can't be resumed. */
export async function abortStaleSessions() {
  const { rowCount } = await pool.query(
    `UPDATE game_sessions SET status = 'aborted', ended_at = now() WHERE status IN ('lobby', 'running')`,
  );
  if (rowCount) console.log(`[migrate] marked ${rowCount} stale session(s) as aborted`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  migrate()
    .then(seedAdmin)
    .then(() => pool.end())
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
