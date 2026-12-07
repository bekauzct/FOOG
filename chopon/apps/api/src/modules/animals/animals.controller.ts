import { Body, Controller, Get, Param, ParseUUIDPipe, Put, UseGuards } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { CurrentOrg, OrgContext, RequirePermission } from '../../common/auth/auth.contract';
import { DbService } from '../../common/db/db.service';
import { Errors } from '../../common/errors';
import { gameClock } from '../../db/schema';
import { AuthGuard, OrgGuard } from '../identity/guards';
import { AnimalsService } from './animals.service';

@Controller()
@UseGuards(AuthGuard, OrgGuard)
export class AnimalsController {
  constructor(private readonly animals: AnimalsService, private readonly dbService: DbService) {}

  private async tpd(worldId: string): Promise<number> {
    const [c] = await this.dbService.db.select({ t: gameClock.ticksPerGameDay }).from(gameClock).where(eq(gameClock.worldId, worldId));
    return c?.t ?? 24;
  }

  /** Batches owned by the org (wherever they are hosted). */
  @Get('farms/animals')
  @RequirePermission('animals:read')
  async list(@CurrentOrg() org: OrgContext) {
    const tpd = await this.tpd(org.worldId);
    const rows = await this.animals.listForOrg(org.orgId);
    return { data: await Promise.all(rows.map((r) => this.animals.view(org.worldId, r, tpd))) };
  }

  @Get('animals/batches/:id')
  @RequirePermission('animals:read')
  async get(@CurrentOrg() org: OrgContext, @Param('id', new ParseUUIDPipe()) id: string) {
    const r = await this.animals.getForOrg(org.orgId, id);
    return { ...(await this.animals.view(org.worldId, r, await this.tpd(org.worldId))), history: await this.animals.history(id) };
  }

  @Put('animals/batches/:id/feeding-policy')
  @RequirePermission('animals:feed:update')
  async feedingPolicy(@CurrentOrg() org: OrgContext, @Param('id', new ParseUUIDPipe()) id: string, @Body() body: { autoFeed?: unknown }) {
    if (typeof body?.autoFeed !== 'boolean') throw Errors.validation({ field: 'autoFeed', expected: 'boolean' });
    const extra = Object.keys(body).filter((k) => k !== 'autoFeed');
    if (extra.length) throw Errors.forbiddenField(extra[0]);
    const r = await this.animals.setFeedingPolicy(org.orgId, id, body.autoFeed);
    return this.animals.view(org.worldId, r, await this.tpd(org.worldId));
  }
}
