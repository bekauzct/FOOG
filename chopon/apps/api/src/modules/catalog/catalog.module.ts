import { Module } from '@nestjs/common';
import { CATALOG_API } from '../inventory/inventory.contract';
import { CatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';

@Module({
  controllers: [CatalogController],
  providers: [CatalogService, { provide: CATALOG_API, useExisting: CatalogService }],
  exports: [CatalogService, CATALOG_API],
})
export class CatalogModule {}
