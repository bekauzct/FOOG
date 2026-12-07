'use client';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api, qk } from './api';
import { useUiStore } from './store';
import { POLL_MS } from './flags';

export function useOrgId() {
  return useUiStore((s) => s.orgId);
}

export function useMe() {
  return useQuery({ queryKey: qk.me, queryFn: api.me, staleTime: 60_000, retry: false });
}

export function useClock() {
  return useQuery({ queryKey: qk.clock, queryFn: api.clock, refetchInterval: POLL_MS });
}

export function useWallets() {
  const org = useOrgId();
  return useQuery({ queryKey: qk.wallets(org), queryFn: api.wallets, enabled: !!org, refetchInterval: POLL_MS });
}

export function usePortfolio() {
  const org = useOrgId();
  return useQuery({ queryKey: qk.portfolio(org), queryFn: api.portfolio, enabled: !!org, refetchInterval: POLL_MS });
}

export function useAnimals() {
  const org = useOrgId();
  return useQuery({ queryKey: qk.animals(org), queryFn: api.animals, enabled: !!org, refetchInterval: POLL_MS });
}

export function useWarehouses() {
  const org = useOrgId();
  return useQuery({ queryKey: qk.warehouses(org), queryFn: api.warehouses, enabled: !!org, staleTime: 60_000 });
}

export function useInventory(warehouseId?: string) {
  const org = useOrgId();
  return useQuery({
    queryKey: qk.inventory(org, warehouseId),
    queryFn: () => api.inventoryBatches(warehouseId),
    enabled: !!org,
    refetchInterval: POLL_MS,
  });
}

export function useOrderBook(sku: string) {
  const org = useOrgId();
  return useQuery({ queryKey: [...qk.book(sku), org], queryFn: () => api.orderBook(sku), enabled: !!org, refetchInterval: POLL_MS });
}

export function usePrices(sku: string) {
  const org = useOrgId();
  return useQuery({ queryKey: [...qk.prices(sku), org], queryFn: () => api.prices(sku), enabled: !!org, refetchInterval: POLL_MS * 6 });
}

export function useProducts() {
  return useQuery({ queryKey: qk.products, queryFn: api.products, staleTime: 10 * 60_000 });
}

export function useShipmentDetail(id: string, enabled: boolean) {
  const org = useOrgId();
  return useQuery({ queryKey: qk.shipment(org, id), queryFn: () => api.shipment(id), enabled: enabled && !!org, refetchInterval: POLL_MS });
}

/** Ticks per game day from the live clock (fallback 24). */
export function useTicksPerDay(): number {
  const c = useClock();
  return c.data?.ticksPerGameDay ?? 24;
}

export function useMyOrders() {
  const org = useOrgId();
  return useQuery({ queryKey: qk.orders(org), queryFn: api.myOrders, enabled: !!org, refetchInterval: POLL_MS });
}

export function useShipments() {
  const org = useOrgId();
  return useQuery({ queryKey: qk.shipments(org), queryFn: api.shipments, enabled: !!org, refetchInterval: POLL_MS });
}

export function useTransactions() {
  const org = useOrgId();
  return useInfiniteQuery({
    queryKey: qk.transactions(org),
    queryFn: ({ pageParam }) => api.transactions(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: !!org,
    refetchInterval: POLL_MS,
  });
}
