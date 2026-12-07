'use client';
import { useCallback, useRef } from 'react';
import { isApiError, newIdempotencyKey } from './api';

/**
 * One Idempotency-Key per user action.
 * - `keyFor(signature)` returns the pending key if the previous attempt with the same payload
 *   failed with a retryable error (network / 5xx / 429) — so a retry can never double-charge.
 * - Otherwise a fresh UUID is generated.
 * - Call `settle(error?)` after the attempt: success or a non-retryable error clears the key.
 */
export function useActionKey() {
  const pending = useRef<{ sig: string; key: string } | null>(null);

  const keyFor = useCallback((signature: string) => {
    if (pending.current && pending.current.sig === signature) return pending.current.key;
    const key = newIdempotencyKey();
    pending.current = { sig: signature, key };
    return key;
  }, []);

  const settle = useCallback((error?: unknown) => {
    if (error && (!isApiError(error) || error.retryable)) return; // keep key for retry
    pending.current = null;
  }, []);

  return { keyFor, settle };
}

/** TanStack retry predicate: only retry transient failures (the same key is reused via variables). */
export function retryTransient(count: number, error: unknown) {
  return count < 2 && isApiError(error) && error.retryable;
}
