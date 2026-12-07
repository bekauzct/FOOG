/** Test-only fixtures for the ledger module (not imported by production code). */
import { gameWorlds, organizations } from '../../db/schema';
import { DbService } from '../../common/db/db.service';

export function makeDbService(poolMax = 40): DbService {
  const prev = process.env.DB_POOL_MAX;
  process.env.DB_POOL_MAX = String(poolMax);
  const s = new DbService();
  if (prev === undefined) delete process.env.DB_POOL_MAX;
  else process.env.DB_POOL_MAX = prev;
  return s;
}

export async function createWorldWithOrgs(dbs: DbService, n = 2, code = 'test') {
  const [world] = await dbs.db.insert(gameWorlds).values({ code, name: `World ${code}` }).returning();
  const orgs = await dbs.db
    .insert(organizations)
    .values(Array.from({ length: n }, (_, i) => ({ worldId: world.id, name: `Org ${i + 1}`, kind: 'player' })))
    .returning();
  return { worldId: world.id, orgIds: orgs.map((o) => o.id) };
}
