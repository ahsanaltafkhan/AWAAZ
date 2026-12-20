'use client';
// Customer portal: bills, payments and reminders from every shop that has billed this phone number,
// plus notifications that arrive live over Socket.IO (simulated delivery: no SMS/WhatsApp is sent).
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellRing, Banknote, LogOut, Receipt, Store } from 'lucide-react';
import { api, logout } from '@/lib/api';
import { rs, t, type UiLang } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useSocketEvent } from '@/lib/socket';
import { BigNumber, Button, Card, EmptyState, ErrorNote, Pill, Skeleton, StatusBadge, cx } from '@/components/ui';

type Tab = 'invoices' | 'payments' | 'reminders';

export default function Portal() {
  const session = useSession();
  const router = useRouter();
  const qc = useQueryClient();
  const [lang, setLang] = useState<UiLang>('ur');
  const [tab, setTab] = useState<Tab>('invoices');
  const [toast, setToast] = useState<any | null>(null);
  useEffect(() => { if (session === null || (session && session.role !== 'customer')) router.replace('/login/customer'); }, [session, router]);
  const enabled = session?.role === 'customer';

  const invoices = useQuery({ queryKey: ['p-invoices'], queryFn: () => api('/portal/invoices'), enabled });
  const payments = useQuery({ queryKey: ['p-payments'], queryFn: () => api('/portal/payments'), enabled });
  const reminders = useQuery({ queryKey: ['p-reminders'], queryFn: () => api('/portal/reminders'), enabled });
  const notes = useQuery({ queryKey: ['p-notes'], queryFn: () => api('/portal/notifications'), enabled });
  const markRead = useMutation({ mutationFn: () => api('/portal/notifications/read', { method: 'POST', json: {} }), onSuccess: () => qc.invalidateQueries({ queryKey: ['p-notes'] }) });

  useSocketEvent('notification', useCallback((n: any) => {
    setToast(n);
    setTimeout(() => setToast(null), 6000);
    ['p-notes', 'p-invoices', 'p-payments', 'p-reminders'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  }, [qc]));

  const L = lang;
  const labels = { paid: t(L, 'paid'), partly: t(L, 'partlyPaid'), unpaid: t(L, 'unpaid') };
  const owed = (invoices.data?.invoices ?? []).reduce((a: number, i: any) => a + (i.balance ?? 0), 0);
  const noteText = (n: any) => ({
    'invoice.created': `${t(L, 'newBill')} #${n.invoiceNumber}`, 'payment.recorded': t(L, 'paymentReceived'),
    'reminder.sent': t(L, 'reminder'), 'invoice.discounted': `${t(L, 'discount')} #${n.invoiceNumber}`,
  } as Record<string, string>)[n.type] ?? n.type;

  if (!enabled) return null;
  return (
    <div dir={L === 'en' ? 'ltr' : 'rtl'} className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-6 p-4 sm:p-6">
      <header className="flex items-center justify-between gap-3">
        <div>
          <p className="text-ink-3">{t(L, 'customer')}</p>
          <h1 className={cx('text-4xl', L !== 'en' && 'heading-script')}>{t(L, 'appName')}</h1>
        </div>
        <div className="flex items-center gap-2">
          <button className="rounded-full bg-surface px-3 py-2 text-sm shadow-[var(--shadow-card)]" onClick={() => setLang(L === 'en' ? 'ur' : 'en')}>{L === 'en' ? 'اردو' : 'English'}</button>
          <button aria-label={t(L, 'signOut')} className="grid size-10 place-items-center rounded-full bg-surface shadow-[var(--shadow-card)]" onClick={async () => { await logout(); router.replace('/'); }}>
            <LogOut className="size-5" aria-hidden />
          </button>
        </div>
      </header>

      {toast && (
        <div role="status" className="fixed inset-x-4 top-4 z-30 mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-ink p-4 text-white shadow-xl" data-testid="live-toast">
          <BellRing className="size-6 text-accent" aria-hidden />
          <div className="flex-1"><p className="font-semibold">{noteText(toast)}</p><p className="text-sm text-white/70">{toast.businessName}</p></div>
          {toast.amount != null && <span className="num">{rs(toast.amount)}</span>}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Card tone="ink"><p className="mb-2 text-white/70">{t(L, 'balance')}</p><BigNumber value={rs(owed)} /></Card>
        <Card className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 font-semibold"><Bell className="size-5" aria-hidden />{t(L, 'notifications')}</span>
            {notes.data?.unread > 0 && <Pill tone="accent"><span className="num">{notes.data.unread}</span> <span className="size-2 rounded-full bg-accent" />{t(L, 'live')}</Pill>}
          </div>
          <ul className="flex max-h-48 flex-col overflow-auto">
            {(notes.data?.notifications ?? []).slice(0, 8).map((n: any) => (
              <li key={n.id} className={cx('flex justify-between gap-2 border-b border-line py-2 text-sm last:border-0', !n.read && 'font-semibold')}>
                <span>{noteText(n)} · {n.businessName}</span>{n.amount != null && <span className="num">{rs(n.amount)}</span>}
              </li>
            ))}
            {notes.data && !notes.data.notifications.length && <li className="text-ink-3">{t(L, 'nothingYet')}</li>}
          </ul>
          {notes.data?.unread > 0 && <Button tone="ghost" className="min-h-9 self-start px-3 text-sm" onClick={() => markRead.mutate()}>{t(L, 'markRead')}</Button>}
        </Card>
      </div>

      <div className="flex w-fit gap-1 rounded-full bg-surface p-1 shadow-[var(--shadow-card)]" role="tablist">
        {(['invoices', 'payments', 'reminders'] as Tab[]).map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={cx('rounded-full px-4 py-2', tab === k ? 'bg-ink text-white' : 'text-ink-2 hover:bg-muted')}>{t(L, k)}</button>
        ))}
      </div>

      {[invoices, payments, reminders].some((q) => q.isError) && <ErrorNote text={t(L, 'offline')} />}
      <Card className="p-2 sm:p-4">
        {tab === 'invoices' && (invoices.isLoading ? <Skeleton className="h-40" /> : !invoices.data?.invoices.length ? <EmptyState icon={<Receipt className="size-6" aria-hidden />} text={t(L, 'nothingYet')} /> : (
          <ul data-testid="portal-invoices">
            {invoices.data.invoices.map((i: any) => (
              <li key={i._id ?? i.id} className="flex items-center gap-3 border-b border-line p-3 last:border-0">
                <span className="grid size-10 place-items-center rounded-full bg-frame"><Store className="size-5" aria-hidden /></span>
                <div className="min-w-0 flex-1"><p className="truncate">{i.businessName ?? ''} <span className="num text-ink-3">#{i.number}</span></p>
                  <p className="num text-sm text-ink-3">{new Date(i.date).toLocaleDateString('en-PK')}</p></div>
                <StatusBadge status={i.status} labels={labels} />
                <span className="num w-24 text-end">{rs(i.total)}</span>
              </li>
            ))}
          </ul>
        ))}
        {tab === 'payments' && (payments.isLoading ? <Skeleton className="h-40" /> : !payments.data?.payments.length ? <EmptyState icon={<Banknote className="size-6" aria-hidden />} text={t(L, 'nothingYet')} /> : (
          <ul>{payments.data.payments.map((p: any) => (
            <li key={p._id ?? p.id} className="flex items-center gap-3 border-b border-line p-3 last:border-0">
              <Banknote className="size-5 text-success" aria-hidden /><span className="flex-1">{p.businessName ?? ''} <span className="num text-sm text-ink-3">{p.method}</span></span>
              <span className="num text-sm text-ink-3">{new Date(p.date ?? p.createdAt).toLocaleDateString('en-PK')}</span><span className="num w-24 text-end">{rs(p.amount)}</span>
            </li>))}</ul>
        ))}
        {tab === 'reminders' && (reminders.isLoading ? <Skeleton className="h-40" /> : !reminders.data?.reminders.length ? <EmptyState icon={<Bell className="size-6" aria-hidden />} text={t(L, 'nothingYet')} /> : (
          <ul>{reminders.data.reminders.map((r: any) => (
            <li key={r._id ?? r.id} className="flex items-center gap-3 border-b border-line p-3 last:border-0">
              <Bell className="size-5 text-accent" aria-hidden /><span className="flex-1">{r.businessName ?? ''}</span>
              <span className="num text-sm text-ink-3">{new Date(r.createdAt).toLocaleDateString('en-PK')}</span><span className="num w-24 text-end">{rs(r.amount ?? r.totalDue)}</span>
            </li>))}</ul>
        ))}
      </Card>
    </div>
  );
}
