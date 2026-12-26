'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, loadSession, onSession, type Session } from './api';
import { dirOf, LANGS, type Lang } from './i18n';

export function useSession(): Session | null | undefined {
  // undefined until mounted (no localStorage on the server), then the session or null.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const s = useSyncExternalStore((cb) => onSession(cb), () => loadSession(), () => null);
  return mounted ? s : undefined;
}

export interface Me {
  user: { id: string; role: 'owner' | 'customer'; };
  business: { id: string; name?: string; language?: Lang; onboarded: boolean } | null;
  typing: boolean;   // mock mode: show a box to type commands in
}
export function useMe(enabled = true) {
  return useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/me'), enabled });
}

/** Tells the browser the language of the page and its direction. English runs from left to right, the others from right to left. */
export function usePageLanguage(L: Lang) {
  useEffect(() => { Object.assign(document.documentElement, { lang: L, dir: dirOf(L) }); }, [L]);
}
const LANG_KEY = 'kiryana.lang';
/** The language kept in this browser: before login, and for a customer. A shop has its own language. */
export function useSavedLanguage(): [Lang, (l: Lang) => void] {
  const [L, setL] = useState<Lang>('ur');
  useEffect(() => { const saved = localStorage.getItem(LANG_KEY) as Lang; if (LANGS.includes(saved)) setL(saved); }, []);
  return [L, (l) => { setL(l); localStorage.setItem(LANG_KEY, l); }];
}
