'use client';
import Link from 'next/link';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Store, UserRound } from 'lucide-react';
import { t } from '@/lib/i18n';
import { usePageLanguage, useSavedLanguage, useSession } from '@/lib/session';
import { Brand, LanguageSwitch } from '@/components/ui';

export default function Landing() {
  const session = useSession(), router = useRouter();
  const [L, setL] = useSavedLanguage();
  usePageLanguage(L);
  useEffect(() => { if (session) router.replace(session.role === 'owner' ? '/owner' : '/portal'); }, [session, router]);
  return (
    <main lang={L} className="mx-auto flex min-h-dvh max-w-150 flex-col justify-center gap-9 p-6">
      <Brand><h1 className="text-3xl font-bold">{t(L, 'appName')}</h1></Brand>
      <div className="grid grid-cols-2 gap-4">
        <Link href="/login/owner" className="flex flex-col items-center gap-3 rounded-card bg-ink py-9 text-2xl font-bold text-white"><Store className="size-9" aria-hidden />{t(L, 'owner')}</Link>
        <Link href="/login/customer" className="flex flex-col items-center gap-3 rounded-card bg-white shadow-card py-9 text-2xl font-bold"><UserRound className="size-9" aria-hidden />{t(L, 'customer')}</Link>
      </div>
      <LanguageSwitch L={L} onPick={setL} />
    </main>
  );
}
