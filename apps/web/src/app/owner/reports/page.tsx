'use client';
// Reports, read from MongoDB through the same endpoints the voice "questions" use.
import { useQuery } from '@tanstack/react-query';
import { Award, Receipt, Wallet } from 'lucide-react';
import { api } from '@/lib/api';
import { rs, t } from '@/lib/i18n';
import { OwnerShell, useOwner } from '@/components/OwnerShell';
import { BigNumber, Card, ErrorNote, Skeleton } from '@/components/ui';

export default function Reports() { return <OwnerShell><View /></OwnerShell>; }

function View() {
  const { L } = useOwner();
  const day = useQuery({ queryKey: ['summary'], queryFn: () => api('/reports/daily-summary') });
  const best = useQuery({ queryKey: ['best'], queryFn: () => api('/reports/best-customers?period=month') });
  const d = day.data;
  const max = Math.max(1, ...(best.data?.customers ?? []).map((c: any) => c.spent));
  return (
    <div className="flex flex-col gap-6 pt-2">
      <h1 className="heading-script text-4xl">{t(L, 'reports')}</h1>
      {day.isError && <ErrorNote text={t(L, 'offline')} onRetry={() => day.refetch()} />}
      {day.isLoading ? <Skeleton className="h-32" /> : d && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Card><p className="mb-2 flex items-center gap-2 text-ink-3"><Receipt className="size-4" aria-hidden />{t(L, 'sales')}</p><BigNumber value={rs(d.salesTotal)} /></Card>
          <Card><p className="mb-2 text-ink-3">{t(L, 'received')}</p><BigNumber value={rs(d.paymentsReceived)} /></Card>
          <Card><p className="mb-2 num text-ink-3">Expenses · Purchases</p><BigNumber value={rs((d.expensesTotal ?? 0) + (d.purchasesTotal ?? 0))} /></Card>
          <Card tone="ink"><p className="mb-2 flex items-center gap-2 text-white/70"><Wallet className="size-4" aria-hidden />{t(L, 'dues')}</p><BigNumber value={rs(d.pendingDuesTotal)} /></Card>
        </div>
      )}
      <Card className="flex flex-col gap-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><Award className="size-5" aria-hidden />{t(L, 'customers')}</h2>
        {best.isLoading ? <Skeleton className="h-32" /> : (best.data?.customers ?? []).map((c: any, i: number) => (
          <div key={c.customerId} className="flex items-center gap-3">
            <span className="w-32 truncate">{c.customerName}</span>
            <div className="h-9 flex-1 overflow-hidden rounded-full bg-frame">
              <div className={i === 0 ? 'hatch h-full rounded-full bg-accent' : 'h-full rounded-full bg-ink'} style={{ width: `${(c.spent / max) * 100}%` }} />
            </div>
            <span className="num w-28 text-end">{rs(c.spent)}</span>
          </div>
        ))}
        {best.data && !best.data.customers.length && <p className="text-ink-3">{t(L, 'nothingYet')}</p>}
      </Card>
    </div>
  );
}
