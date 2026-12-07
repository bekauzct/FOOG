/** Build-time feature flags. Unfinished features stay hidden unless explicitly enabled. */
export const flags = {
  devLogin: process.env.NEXT_PUBLIC_DEV_LOGIN === 'true',
  notifications: process.env.NEXT_PUBLIC_FEATURE_NOTIFICATIONS === 'true',
  websocket: process.env.NEXT_PUBLIC_FEATURE_WS === 'true',
} as const;

const pollRaw = Number(process.env.NEXT_PUBLIC_POLL_MS ?? '10000');
export const POLL_MS = Number.isFinite(pollRaw) && pollRaw >= 2000 ? pollRaw : 10000;
