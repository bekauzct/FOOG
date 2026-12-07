'use client';
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { flags } from './flags';
import { useUiStore } from './store';

/**
 * Optional realtime hook (feature flag NEXT_PUBLIC_FEATURE_WS). Server only pushes; on any event
 * we invalidate the matching queries and let TanStack refetch over REST (single source of truth).
 * Message shape assumed: { channel: "org:{id}:wallet" | "market:{productId}" | "world:{id}:clock" | ..., event?: {...} }
 * URL: NEXT_PUBLIC_WS_URL or same-origin /ws.
 */
export function useRealtime() {
  const qc = useQueryClient();
  const orgId = useUiStore((s) => s.orgId);

  useEffect(() => {
    if (!flags.websocket || typeof window === 'undefined') return;
    const base = process.env.NEXT_PUBLIC_WS_URL || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    let ws: WebSocket | null = null;
    let retry = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let closed = false;

    const connect = () => {
      ws = new WebSocket(base);
      ws.onopen = () => {
        retry = 0;
      };
      ws.onmessage = (msg) => {
        let channel = '';
        try {
          channel = String((JSON.parse(String(msg.data)) as { channel?: string }).channel ?? '');
        } catch {
          return;
        }
        if (channel.endsWith(':wallet')) {
          qc.invalidateQueries({ queryKey: ['wallets'] });
          qc.invalidateQueries({ queryKey: ['portfolio'] });
          qc.invalidateQueries({ queryKey: ['transactions'] });
        } else if (channel.endsWith(':inventory')) {
          qc.invalidateQueries({ queryKey: ['inventory'] });
          qc.invalidateQueries({ queryKey: ['animals'] });
        } else if (channel.startsWith('market:')) {
          qc.invalidateQueries({ queryKey: ['book'] });
          qc.invalidateQueries({ queryKey: ['orders'] });
        } else if (channel.endsWith(':clock')) {
          qc.invalidateQueries({ queryKey: ['clock'] });
        }
      };
      ws.onclose = () => {
        if (closed) return;
        retry = Math.min(retry + 1, 6);
        timer = setTimeout(connect, 1000 * 2 ** retry);
      };
    };
    connect();
    return () => {
      closed = true;
      if (timer) clearTimeout(timer);
      ws?.close();
    };
  }, [qc, orgId]);
}
