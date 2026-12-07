import { Injectable, Logger } from '@nestjs/common';
import { identityConfig } from './identity.config';

export const TELEGRAM_CLIENT = Symbol('TELEGRAM_CLIENT');

export interface TelegramClient {
  sendMessage(chatId: number | string, text: string, replyMarkup?: Record<string, unknown>): Promise<void>;
}

/** Real Bot API client. No-op when TELEGRAM_BOT_TOKEN is not set (dev/tests). Never throws. */
@Injectable()
export class HttpTelegramClient implements TelegramClient {
  private readonly log = new Logger('TelegramClient');

  async sendMessage(chatId: number | string, text: string, replyMarkup?: Record<string, unknown>): Promise<void> {
    const token = identityConfig().telegramBotToken;
    if (!token) return;
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text, reply_markup: replyMarkup }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) this.log.warn(`sendMessage failed: HTTP ${res.status}`);
    } catch (e) {
      this.log.warn(`sendMessage failed: ${e?.message ?? e}`);
    }
  }
}
