import { Module } from '@nestjs/common';
import { AnimalsModule } from '../animals/animals.module';
import { CatalogModule } from '../catalog/catalog.module';
import { ConfigModule } from '../config/config.module';
import { InventoryModule } from '../inventory/inventory.module';
import { LedgerModule } from '../ledger/ledger.module';
import { InvestmentController } from './investment.controller';
import { InvestmentService } from './investment.service';

@Module({
  imports: [LedgerModule, InventoryModule, CatalogModule, ConfigModule, AnimalsModule],
  controllers: [InvestmentController],
  providers: [InvestmentService],
  exports: [InvestmentService],
})
export class InvestmentModule {}
