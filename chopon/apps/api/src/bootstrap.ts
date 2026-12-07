import './common/http/bigint-json';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { env } from './common/env';

/** Shared HTTP setup for main.ts and e2e tests. */
export function configureApp(app: INestApplication, opts: { swagger?: boolean } = {}) {
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'telegram/webhook'] });
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({ origin: env().WEB_ORIGIN, credentials: true });
  app.enableShutdownHooks();
  if (opts.swagger) {
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('Cho‘pon AI API').setVersion('1.0').addBearerAuth().build(),
    );
    SwaggerModule.setup('api/docs', app, doc);
  }
  return app;
}
