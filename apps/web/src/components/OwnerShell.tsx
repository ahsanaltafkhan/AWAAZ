'use client';
// Owner layout: left rail on desktop (as in the reference), bottom tab bar on phones.
// Direction and fonts follow the owner's language (all six are right-to-left scripts).
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { BarChart3, Home, LogOut, Mic, Package, Receipt } from 'lucide-react';
import { logout } from '@/lib/api';
import { LANG_INFO, t, type Lang } from '@/lib/i18n';
import { useMe, useSession } from '@/lib/session';
import { Spinner, cx } from './ui';

export function useOwner() {
  const session = useSession();
  const router = useRouter();
  const me = useMe(session?.role === 'owner');
  useEffect(() => {
    if (session === null || (session && session.role !== 'owner')) router.replace('/login/owner');
    else if (me.data && !me.data.business?.onboarded) router.replace('/onboarding');
  }, [session, me.data, router]);
  const L: Lang = me.data?.business?.language ?? 'ur';
  return { ready: Boolean(me.data?.business?.onboarded), L, business: me.data?.business, me };
}

export function OwnerShell({ children }: { children: ReactNode }) {
  const { ready, L, business } = useOwner();
  const path = usePathname();
  const router = useRouter();
  const nav = [
    { href: '/owner', icon: Home, label: t(L, 'home') },
    { href: '/owner/invoices', icon: Receipt, label: t(L, 'invoices') },
    { href: '/owner/stock', icon: Package, label: t(L, 'products') },
    { href: '/owner/reports', icon: BarChart3, label: t(L, 'reports') },
  ];
  if (!ready) return <div className="grid min-h-dvh place-items-center"><Spinner className="size-8" /></div>;
  return (
    <div dir="rtl" lang={L} className="min-h-dvh p-0 lg:p-6">
      <div className="mx-auto flex min-h-dvh max-w-[1400px] gap-6 bg-frame p-4 pb-28 lg:min-h-[calc(100dvh-3rem)] lg:rounded-[var(--radius-panel)] lg:p-5 lg:pb-5">
        <aside className="hidden w-64 shrink-0 flex-col gap-4 lg:flex">
          <div className="flex items-center gap-3 rounded-[var(--radius-card)] bg-surface p-3 shadow-[var(--shadow-card)]">
            <span className="grid size-11 place-items-center rounded-full bg-accent"><Mic className="size-5" aria-hidden /></span>
            <div className="min-w-0">
              <p className="truncate font-semibold">{business?.name}</p>
              <p className="text-sm text-ink-3">{t(L, 'owner')} · {LANG_INFO[L].native}</p>
            </div>
          </div>
          <nav className="flex flex-col gap-1 rounded-[var(--radius-card)] bg-surface p-2 shadow-[var(--shadow-card)]">
            {nav.map((n) => {
              const active = path === n.href;
              return (
                <Link key={n.href} href={n.href} aria-current={active ? 'page' : undefined}
                  className={cx('flex items-center gap-3 rounded-2xl px-2 py-2 text-lg transition', active ? 'bg-muted font-semibold' : 'text-ink-2 hover:bg-muted')}>
                  <span className={cx('grid size-10 place-items-center rounded-full', active ? 'bg-ink text-white' : '')}><n.icon className="size-5" aria-hidden /></span>
                  {n.label}
                </Link>
              );
            })}
          </nav>
          <button onClick={async () => { await logout(); router.replace('/'); }}
            className="mt-auto flex items-center gap-3 rounded-full px-4 py-3 text-ink-3 ring-1 ring-line hover:bg-surface">
            <LogOut className="size-5" aria-hidden />{t(L, 'signOut')}
          </button>
        </aside>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-20 flex justify-around border-t border-line bg-surface/95 px-2 py-2 backdrop-blur lg:hidden">
        {nav.map((n) => (
          <Link key={n.href} href={n.href} aria-current={path === n.href ? 'page' : undefined}
            className={cx('flex flex-col items-center gap-1 rounded-xl px-3 py-1 text-xs', path === n.href ? 'text-ink' : 'text-ink-3')}>
            <n.icon className="size-6" aria-hidden />{n.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
