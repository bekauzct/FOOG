import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentOrg, Idempotent, OrgContext, RequirePermission } from '../../common/auth/auth.contract';
import { AuthGuard, OrgGuard } from '../identity/guards';
import { parseCreateOrder } from './market.dto';
import { MarketService, serializeOrder, serializeTrade } from './market.service';

@Controller('market')
export class MarketController {
  constructor(private readonly market: MarketService) {}

  /** Body: {productSku|productId, side, type, quantity, limitPrice?, warehouseId, minQuality?} → {order, trades[]} */
  @Post('orders')
  @HttpCode(201)
  @UseGuards(AuthGuard, OrgGuard)
  @RequirePermission('market:order:create')
  @Idempotent()
  async create(@CurrentOrg() org: OrgContext, @Body() body: unknown) {
    const dto = parseCreateOrder(body);
    const r = await this.market.placeOrder({
      worldId: org.worldId,
      orgId: org.orgId,
      productId: dto.productId ?? (await this.market.productIdBySku(dto.productSku!)),
      side: dto.side,
      type: dto.type,
      quantity: dto.quantity,
      limitPrice: dto.limitPrice,
      warehouseId: dto.warehouseId,
      minQuality: dto.minQuality,
    });
    return { order: serializeOrder(r.order), trades: r.trades.map(serializeTrade) };
  }

  @Delete('orders/:id')
  @UseGuards(AuthGuard, OrgGuard)
  @RequirePermission('market:order:cancel')
  async cancel(@CurrentOrg() org: OrgContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return { order: serializeOrder(await this.market.cancelOrder(org.worldId, org.orgId, id)) };
  }

  @Get('products/:sku/book')
  @UseGuards(AuthGuard, OrgGuard)
  @RequirePermission('market:read')
  book(@CurrentOrg() org: OrgContext, @Param('sku') sku: string) {
    return this.market.book(org.worldId, sku);
  }

  @Get('products/:sku/prices')
  @UseGuards(AuthGuard, OrgGuard)
  @RequirePermission('market:read')
  prices(@CurrentOrg() org: OrgContext, @Param('sku') sku: string, @Query('limit') limit?: string) {
    return this.market.prices(org.worldId, sku, limit ? Number(limit) || 30 : 30);
  }
}

/** GET /orders — the org's orders and trades. */
@Controller('orders')
export class OrdersController {
  constructor(private readonly market: MarketService) {}

  @Get()
  @UseGuards(AuthGuard, OrgGuard)
  @RequirePermission('market:read')
  list(@CurrentOrg() org: OrgContext, @Query('status') status?: string, @Query('limit') limit?: string) {
    return this.market.ordersForOrg(org.worldId, org.orgId, { status, limit: limit ? Number(limit) || 50 : 50 });
  }
}
