import { Body, Controller, Get, HttpCode, Post, Query, UseGuards } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DbService } from '../../common/db/db.service';
import { Errors } from '../../common/errors';
import { gameWorlds } from '../../db/schema';
import { AdminGuard, AuthGuard, isUuid } from '../identity/guards';
import { ClockState, SimulationService } from './simulation.service';

const view = (s: ClockState) => ({
  worldId: s.worldId,
  currentTick: s.currentTick.toString(),
  gameDay: s.gameDay.toString(),
  ticksPerGameDay: s.ticksPerGameDay,
  realSecondsPerTick: s.realSecondsPerTick,
  paused: s.paused,
  season: s.season,
});

@Controller()
export class ClockController {
  constructor(private readonly sim: SimulationService, private readonly dbService: DbService) {}

  /** World: explicit `worldId` (uuid) or the server's WORLD_CODE world. */
  private async resolveWorld(worldId?: string): Promise<string> {
    if (worldId !== undefined) {
      if (!isUuid(worldId)) throw Errors.validation({ field: 'worldId' });
      return worldId;
    }
    const code = process.env.WORLD_CODE ?? 'main';
    const [w] = await this.dbService.db.select({ id: gameWorlds.id }).from(gameWorlds).where(eq(gameWorlds.code, code));
    if (!w) throw Errors.notFound('Dunyo');
    return w.id;
  }

  @UseGuards(AuthGuard)
  @Get('clock')
  async get(@Query('worldId') worldId?: string) {
    return view(await this.sim.getState(await this.resolveWorld(worldId)));
  }

  @UseGuards(AuthGuard, AdminGuard)
  @Post('admin/clock/pause')
  @HttpCode(200)
  async pause(@Body() body: { worldId?: string } = {}) {
    return view(await this.sim.setPaused(await this.resolveWorld(body?.worldId), true));
  }

  @UseGuards(AuthGuard, AdminGuard)
  @Post('admin/clock/resume')
  @HttpCode(200)
  async resume(@Body() body: { worldId?: string } = {}) {
    return view(await this.sim.setPaused(await this.resolveWorld(body?.worldId), false));
  }

  /** Manual single tick (works while paused). */
  @UseGuards(AuthGuard, AdminGuard)
  @Post('admin/clock/tick')
  @HttpCode(200)
  async tick(@Body() body: { worldId?: string } = {}) {
    const worldId = await this.resolveWorld(body?.worldId);
    const r = await this.sim.runTick(worldId, { force: true });
    return { status: r.status, tick: r.tick?.toString() ?? null, recovered: r.recovered ?? false, clock: view(await this.sim.getState(worldId)) };
  }
}
