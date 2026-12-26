'use client';
import Link from 'next/link';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Store, UserRound } from 'lucide-react';
import { t } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { Logo } from '@/components/ui';

export default function Landing() {
  const session = useSession(), router = useRouter();
  useEffect(() => { if (session) router.replace(session.role === 'owner' ? '/owner' : '/portal'); }, [session, router]);
  return (
    <main dir="rtl" lang="ur" className="mx-auto flex min-h-dvh max-w-150 flex-col justify-center gap-9 p-6">
      <div className="flex flex-col items-center gap-2"><Logo className="size-19 rounded-[20px]" /><h1 className="text-3xl font-bold">{t('ur', 'appName')}</h1></div>
      <div className="grid grid-cols-2 gap-4">
        <Link href="/login/owner" className="flex flex-col items-center gap-3 rounded-3xl bg-ink py-9 text-2xl font-bold text-white"><Store className="size-9" aria-hidden />{t('ur', 'owner')}</Link>
        <Link href="/login/customer" className="flex flex-col items-center gap-3 rounded-3xl bg-panel py-9 text-2xl font-bold"><UserRound className="size-9" aria-hidden />{t('ur', 'customer')}</Link>
      </div>
    </main>
  );
}
