import { create } from 'zustand';
import type { SessionView } from '@microflow/core';
import type { ThemeMode } from '../theme/theme';

const ls = {
  get: (k: string, d: string) => {
    try {
      return localStorage.getItem(k) ?? d;
    } catch {
      return d;
    }
  },
  set: (k: string, v: string) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* storage unavailable */
    }
  },
};

export interface Tab { path: string; title: string }

interface AppState {
  session: SessionView | null;
  settings: Record<string, string>;
  theme: ThemeMode;
  accentOverride: string | null;
  density: 'comfortable' | 'compact';
  lang: 'en' | 'bn';
  banglaDigits: boolean;
  navCollapsed: boolean;
  tabs: Tab[];
  online: boolean;
  pending: number;
  locked: boolean;
  tour: boolean;
  setSession: (s: SessionView | null) => void;
  setSettings: (s: Record<string, string>) => void;
  setPref: <K extends 'theme' | 'accentOverride' | 'density' | 'lang' | 'banglaDigits' | 'navCollapsed'>(k: K, v: AppState[K]) => void;
  openTab: (t: Tab) => void;
  closeTab: (path: string) => void;
  setSync: (online: boolean, pending: number) => void;
  setLocked: (v: boolean) => void;
  setTour: (v: boolean) => void;
}

export const useApp = create<AppState>((set, get) => ({
  session: null,
  settings: {},
  theme: ls.get('mf.theme', 'light') as ThemeMode,
  accentOverride: ls.get('mf.accent', '') || null,
  density: ls.get('mf.density', 'comfortable') as 'comfortable' | 'compact',
  lang: ls.get('mf.lang', 'en') as 'en' | 'bn',
  banglaDigits: ls.get('mf.bndigits', 'false') === 'true',
  navCollapsed: ls.get('mf.nav', 'false') === 'true',
  tabs: JSON.parse(ls.get('mf.tabs', '[]')) as Tab[],
  online: true,
  pending: 0,
  locked: false,
  tour: false,
  setSession: (session) => set({ session }),
  setSettings: (settings) => set({ settings }),
  setPref: (k, v) => {
    const key = { theme: 'mf.theme', accentOverride: 'mf.accent', density: 'mf.density', lang: 'mf.lang', banglaDigits: 'mf.bndigits', navCollapsed: 'mf.nav' }[k];
    ls.set(key, v === null ? '' : String(v));
    set({ [k]: v } as Partial<AppState>);
  },
  openTab: (t) => {
    const tabs = get().tabs;
    const i = tabs.findIndex((x) => x.path === t.path);
    const next = i >= 0 ? tabs.map((x, j) => (j === i ? t : x)) : [...tabs, t].slice(-12);
    ls.set('mf.tabs', JSON.stringify(next));
    set({ tabs: next });
  },
  closeTab: (path) => {
    const next = get().tabs.filter((t) => t.path !== path);
    ls.set('mf.tabs', JSON.stringify(next));
    set({ tabs: next });
  },
  setSync: (online, pending) => set({ online, pending }),
  setLocked: (locked) => set({ locked }),
  setTour: (tour) => set({ tour }),
}));

export const perms = () => new Set(useApp.getState().session?.permissions ?? []);
export function useCan() {
  const s = useApp((x) => x.session);
  return (module: string, action = 'view') => !!s && (s.isSuperAdmin || s.permissions.includes(`${module}.${action}`));
}
