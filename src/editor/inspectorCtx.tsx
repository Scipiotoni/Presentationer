// Shared state for the properties panel: collapsed sections (remembered) and the "find a setting" filter.
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

const KEY = 'vela-inspector-collapsed';

function loadCollapsed(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

interface InspectorState {
  query: string;
  setQuery: (q: string) => void;
  isCollapsed: (key: string, byDefault?: boolean) => boolean;
  setCollapsed: (key: string, v: boolean) => void;
  setAll: (keys: string[], v: boolean) => void;
}

const Ctx = createContext<InspectorState | null>(null);

export function InspectorProvider({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsedMap] = useState<Record<string, boolean>>(loadCollapsed);
  const save = (m: Record<string, boolean>) => {
    try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* storage blocked */ }
    return m;
  };
  const isCollapsed = useCallback((key: string, byDefault = false) => collapsed[key] ?? byDefault, [collapsed]);
  const setCollapsed = useCallback((key: string, v: boolean) => setCollapsedMap((m) => save({ ...m, [key]: v })), []);
  const setAll = useCallback((keys: string[], v: boolean) => setCollapsedMap((m) => save({ ...m, ...Object.fromEntries(keys.map((k) => [k, v])) })), []);
  const value = useMemo(() => ({ query, setQuery, isCollapsed, setCollapsed, setAll }), [query, isCollapsed, setCollapsed, setAll]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useInspector = () => useContext(Ctx);

/** Stable key for a section: its text title without counts like "(3)". */
export function sectKey(title: ReactNode, explicit?: string) {
  if (explicit) return explicit;
  if (typeof title === 'string') return title.replace(/\s*\(\d+\)\s*$/, '').trim();
  return null;
}
