import { Controller, Get } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DbService } from '../db/db.service';

@Controller('health')
export class HealthController {
  constructor(private readonly db: DbService) {}
  @Get()
  async health() {
    await this.db.db.execute(sql`SELECT 1`);
    return { ok: true };
  }
}
