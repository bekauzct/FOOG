import { Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { AuthUser, CurrentOrg, CurrentUser, Idempotent, OrgContext, RequirePermission } from '../../common/auth/auth.contract';
import { qstr } from '../../common/money';
import { AuthGuard, OrgGuard } from '../identity/guards';
import { InvestmentService } from './investment.service';

@Controller('investments')
@UseGuards(AuthGuard, OrgGuard)
export class InvestmentController {
  constructor(private readonly investments: InvestmentService) {}

  /** 5 000 VSOM starter kit (ECONOMY §6). Body is ignored: all prices come from config. */
  @Post('starter-kit')
  @HttpCode(201)
  @Idempotent()
  @RequirePermission('market:order:create')
  async starterKit(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext) {
    const r = await this.investments.claimStarterKit(user.id, org.orgId, org.worldId);
    return {
      batchId: r.batchId,
      bonus: r.bonus.toString(),
      henPrice: r.henPrice.toString(),
      feedQuantity: qstr(r.feedQuantity),
      feedUnit: 'kg',
      feedPrice: r.feedPrice.toString(),
      total: r.total.toString(),
      cash: r.cashAfter.toString(),
      gameTick: r.gameTick.toString(),
    };
  }

  @Get('portfolio')
  @RequirePermission('ledger:read')
  portfolio(@CurrentOrg() org: OrgContext) {
    return this.investments.portfolio(org.orgId, org.worldId);
  }
}
