import 'dotenv/config';
import 'reflect-metadata';
import './common/http/bigint-json';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ClockScheduler } from './modules/clock/clock.scheduler';
import { OutboxRelay } from './common/events/outbox.relay';

/** Worker process: simulation ticks (BullMQ) + outbox relay. No HTTP. */
async function main() {
  const app = await NestFactory.createApplicationContext(AppModule);
  app.enableShutdownHooks();
  if (process.env.SIM_ENABLED !== 'false') await app.get(ClockScheduler).start();
  const relay = app.get(OutboxRelay);
  relay.start();
  new Logger('Worker').log('worker started');
}
main();
