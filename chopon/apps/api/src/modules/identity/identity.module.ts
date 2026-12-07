import { Module } from '@nestjs/common';
import { AuthController, TelegramWebhookController, UsersController } from './auth.controller';
import { AuthService } from './auth.service';
import { AdminGuard, AuthGuard, OrgGuard } from './guards';
import { HttpTelegramClient, TELEGRAM_CLIENT } from './telegram.client';

/**
 * Identity: auth (dev/Telegram login, refresh rotation, logout), /users/me, guards.
 * Guards are self-contained (global DbService + Reflector), so other modules can use
 * @UseGuards(AuthGuard, OrgGuard) without importing this module. They are also exported here.
 */
@Module({
  controllers: [AuthController, TelegramWebhookController, UsersController],
  providers: [
    AuthService,
    AuthGuard,
    OrgGuard,
    AdminGuard,
    { provide: TELEGRAM_CLIENT, useClass: HttpTelegramClient },
  ],
  exports: [AuthService, AuthGuard, OrgGuard, AdminGuard, TELEGRAM_CLIENT],
})
export class IdentityModule {}
