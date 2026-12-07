import 'dotenv/config';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap';
import { env } from './common/env';

async function main() {
  const app = await NestFactory.create(AppModule);
  (app.getHttpAdapter().getInstance() as any).set('trust proxy', 1);
  configureApp(app, { swagger: env().NODE_ENV !== 'production' });
  await app.listen(env().PORT);
  console.log(`Cho‘pon API: http://localhost:${env().PORT}/api/v1  (docs: /api/docs)`);
}
main();
