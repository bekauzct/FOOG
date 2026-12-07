import { Module } from '@nestjs/common';
import { ConfigService } from './config.service';
import { CONFIG_API } from './economy-config';

@Module({
  providers: [ConfigService, { provide: CONFIG_API, useExisting: ConfigService }],
  exports: [ConfigService, CONFIG_API],
})
export class ConfigModule {}
