import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller';
import { INVENTORY_API } from './inventory.contract';
import { InventoryService } from './inventory.service';

@Module({
  controllers: [InventoryController],
  providers: [InventoryService, { provide: INVENTORY_API, useExisting: InventoryService }],
  exports: [InventoryService, INVENTORY_API],
})
export class InventoryModule {}
