'use client';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** UI state only. Server data lives in TanStack Query. */
interface UiState {
  orgId: string | null;
  sidebarOpen: boolean;
  theme: 'light' | 'dark';
  setOrgId: (id: string | null) => void;
  setSidebarOpen: (open: boolean) => void;
  toggleTheme: () => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      orgId: null,
      sidebarOpen: false,
      theme: 'light',
      setOrgId: (orgId) => set({ orgId }),
      setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
      toggleTheme: () => set((s) => ({ theme: s.theme === 'light' ? 'dark' : 'light' })),
    }),
    { name: 'chopon-ui', partialize: (s) => ({ orgId: s.orgId, theme: s.theme }) },
  ),
);
