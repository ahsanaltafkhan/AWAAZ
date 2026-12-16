'use client';
import Link from 'next/link';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Mic, Store, UserRound } from 'lucide-react';
import { useSession } from '@/lib/session';

export default function Landing() {
  const s = useSession();
  const router = useRouter();
  useEffect(() => { if (s) router.replace(s.role === 'owner' ? '/owner' : '/portal'); }, [s, router]);
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col justify-center gap-10 p-6">
      <header className="flex items-center gap-3">
        <span className="grid size-12 place-items-center rounded-full bg-accent"><Mic className="size-6" aria-hidden /></span>
        <div>
          <p className="text-sm text-ink-3">Awaaz Business</p>
          <h1 dir="rtl" className="heading-script text-3xl">آواز بزنس</h1>
        </div>
      </header>
      <div className="grid gap-4 sm:grid-cols-2">
        <Link href="/login/owner" className="group rounded-[var(--radius-panel)] bg-accent p-7 transition hover:brightness-95">
          <Store className="mb-10 size-9" aria-hidden />
          <p dir="rtl" className="heading-script text-3xl">دکاندار</p>
          <p className="mt-1 text-ink/70">Shop owner · voice</p>
        </Link>
        <Link href="/login/customer" className="rounded-[var(--radius-panel)] bg-surface p-7 shadow-[var(--shadow-card)] transition hover:bg-muted">
          <UserRound className="mb-10 size-9" aria-hidden />
          <p dir="rtl" className="heading-script text-3xl">گاہک</p>
          <p className="mt-1 text-ink-3">Customer · bills and payments</p>
        </Link>
      </div>
    </main>
  );
}
