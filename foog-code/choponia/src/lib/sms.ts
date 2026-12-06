// SMS provayderlari: console (dev), Eskiz.uz, PlayMobile. SMS_PROVIDER env bilan tanlanadi.

export interface SmsProvider {
  send(phone: string, text: string): Promise<void>;
}

const consoleProvider: SmsProvider = {
  async send(phone, text) {
    console.log(`[SMS → ${phone}] ${text}`);
  },
};

let eskizToken: { value: string; until: number } | null = null;
const eskiz: SmsProvider = {
  async send(phone, text) {
    const base = 'https://notify.eskiz.uz/api';
    if (!eskizToken || eskizToken.until < Date.now()) {
      const fd = new FormData();
      fd.set('email', process.env.ESKIZ_EMAIL ?? '');
      fd.set('password', process.env.ESKIZ_PASSWORD ?? '');
      const r = await fetch(`${base}/auth/login`, { method: 'POST', body: fd });
      if (!r.ok) throw new Error(`Eskiz login: HTTP ${r.status}`);
      const j = (await r.json()) as { data?: { token?: string } };
      if (!j.data?.token) throw new Error('Eskiz login: token yoʻq');
      eskizToken = { value: j.data.token, until: Date.now() + 25 * 24 * 3600_000 };
    }
    const fd = new FormData();
    fd.set('mobile_phone', phone.replace(/\D/g, ''));
    fd.set('message', text);
    fd.set('from', process.env.ESKIZ_FROM || '4546');
    const r = await fetch(`${base}/message/sms/send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${eskizToken.value}` },
      body: fd,
    });
    if (r.status === 401) eskizToken = null;
    if (!r.ok) throw new Error(`Eskiz send: HTTP ${r.status} ${await r.text()}`);
  },
};

const playmobile: SmsProvider = {
  async send(phone, text) {
    const auth = Buffer.from(`${process.env.PLAYMOBILE_LOGIN}:${process.env.PLAYMOBILE_PASSWORD}`).toString('base64');
    const r = await fetch('https://send.smsxabar.uz/broker-api/send', {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            recipient: phone.replace(/\D/g, ''),
            'message-id': `chp${Date.now()}`,
            sms: { originator: process.env.PLAYMOBILE_ORIGINATOR || '3700', content: { text } },
          },
        ],
      }),
    });
    if (!r.ok) throw new Error(`PlayMobile: HTTP ${r.status} ${await r.text()}`);
  },
};

export function smsProvider(): SmsProvider {
  switch (process.env.SMS_PROVIDER) {
    case 'eskiz':
      return eskiz;
    case 'playmobile':
      return playmobile;
    default:
      return consoleProvider;
  }
}

/**
 * Sinov rejimi: kod sahifada koʻrsatiladi (SMS provayder ulanmaguncha).
 * Xavfsizlik: admin raqamlari uchun kod hech qachon sahifada koʻrsatilmaydi — faqat server logida.
 */
export function isDemoCode(phone?: string): boolean {
  if (process.env.AUTH_DEMO_CODE !== 'true') return false;
  if (phone && isAdminPhone(phone)) return false;
  return true;
}

export function isAdminPhone(phone: string): boolean {
  return (process.env.ADMIN_PHONES ?? '')
    .split(',')
    .map((p) => p.replace(/[^\d+]/g, ''))
    .filter(Boolean)
    .includes(phone);
}
