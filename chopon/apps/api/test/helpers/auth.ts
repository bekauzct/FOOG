/**
 * Test helper: creates a user (global role 'user') + personal player org (owner) and returns a valid access token.
 * Usage: const { userId, orgId, worldId, accessToken } = await createTestUser(dbService);
 *        request(app.getHttpServer()).get('/api/v1/...').set('Authorization', `Bearer ${accessToken}`).set('X-Org-Id', orgId)
 */
import { randomInt, randomUUID } from 'crypto';
import type { Pool } from 'pg';
import { signAccessToken } from '../../src/modules/identity/tokens';

export interface CreateTestUserOpts {
  phone?: string;
  name?: string;
  worldCode?: string;
  /** extra global roles, e.g. ['admin'] */
  roles?: string[];
  /** membership role in the personal org (default owner) */
  memberRole?: 'owner' | 'manager' | 'accountant' | 'operator' | 'viewer';
}

export interface TestUser {
  userId: string;
  orgId: string;
  worldId: string;
  accessToken: string;
  phone: string;
}

export async function createTestUser(dbOrPool: { pool: Pool } | Pool, opts: CreateTestUserOpts = {}): Promise<TestUser> {
  const pool: Pool = 'pool' in dbOrPool && (dbOrPool as any).pool ? (dbOrPool as { pool: Pool }).pool : (dbOrPool as Pool);
  const worldCode = opts.worldCode ?? process.env.WORLD_CODE ?? 'main';
  const phone = opts.phone ?? `+99890${String(randomInt(0, 10_000_000)).padStart(7, '0')}`;
  const name = opts.name ?? 'Test Fermer';
  const roleCodes = ['user', ...(opts.roles ?? [])];

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO game_worlds (code, name) VALUES ($1, $1) ON CONFLICT (code) DO NOTHING`, [worldCode]);
    const { rows: [world] } = await client.query(`SELECT id FROM game_worlds WHERE code = $1`, [worldCode]);
    const { rows: [user] } = await client.query(
      `INSERT INTO users (phone, name) VALUES ($1, $2) RETURNING id`, [phone, name]);
    for (const code of roleCodes) {
      await client.query(`INSERT INTO roles (code) VALUES ($1) ON CONFLICT (code) DO NOTHING`, [code]);
      await client.query(
        `INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE code = $2 ON CONFLICT DO NOTHING`,
        [user.id, code]);
    }
    const { rows: [org] } = await client.query(
      `INSERT INTO organizations (world_id, name, kind) VALUES ($1, $2, 'player') RETURNING id`,
      [world.id, `${name} xo‘jaligi`]);
    await client.query(
      `INSERT INTO organization_members (org_id, user_id, member_role) VALUES ($1, $2, $3)`,
      [org.id, user.id, opts.memberRole ?? 'owner']);
    await client.query('COMMIT');
    const accessToken = signAccessToken({ sub: user.id, roles: [...roleCodes].sort(), fid: randomUUID() });
    return { userId: user.id, orgId: org.id, worldId: world.id, accessToken, phone };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
