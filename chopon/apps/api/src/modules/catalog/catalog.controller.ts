import { Controller, Get, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../identity/guards';
import { CatalogService } from './catalog.service';

@Controller('catalog')
@UseGuards(AuthGuard)
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('products')
  async products() {
    return { items: await this.catalog.listProducts() };
  }
}
