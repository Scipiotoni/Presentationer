import { create } from 'zustand';
import { Assets, Auth, type BrandKit } from '../api';
import type { User } from '../lib/types';

interface AppState {
  user: User | null;
  ready: boolean;
  brand: BrandKit | null;
  recentColors: string[];
  theme: 'light' | 'dark';
  refreshUser: () => Promise<void>;
  setUser: (u: User | null) => void;
  loadBrand: () => Promise<void>;
  saveBrand: (b: BrandKit) => Promise<void>;
  pushRecentColor: (c: string) => void;
  setTheme: (t: 'light' | 'dark') => void;
}

const storedTheme = (() => {
  try { return (localStorage.getItem('pt-theme') as 'light' | 'dark') || 'light'; } catch { return 'light'; }
})();
document.documentElement.dataset.theme = storedTheme;

const storedRecent = (() => {
  try { return JSON.parse(localStorage.getItem('pt-recent-colors') || '[]') as string[]; } catch { return []; }
})();

export const useApp = create<AppState>()((set, get) => ({
  user: null,
  ready: false,
  brand: null,
  recentColors: storedRecent,
  theme: storedTheme,
  refreshUser: async () => {
    try {
      const { user } = await Auth.me();
      set({ user, ready: true });
    } catch {
      set({ user: null, ready: true });
    }
  },
  setUser: (user) => set({ user }),
  loadBrand: async () => {
    if (get().brand) return;
    try {
      const { brand } = await Assets.brand();
      set({ brand });
    } catch { /* offline */ }
  },
  saveBrand: async (b) => {
    set({ brand: b });
    await Assets.saveBrand(b);
  },
  pushRecentColor: (c) => {
    const list = [c, ...get().recentColors.filter((x) => x !== c)].slice(0, 14);
    set({ recentColors: list });
    try { localStorage.setItem('pt-recent-colors', JSON.stringify(list)); } catch { /* ignore */ }
  },
  setTheme: (t) => {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('pt-theme', t); } catch { /* ignore */ }
    set({ theme: t });
  },
}));
