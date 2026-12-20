'use client';
// Bills list: one aggregate query on the API (customer joined with $lookup, no N+1).
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Receipt } from 'lucide-react';
import { api } from '@/lib/api';
import { rs, t } from '@/lib/i18n';
import { OwnerShell, useOwner } from '@/components/OwnerShell';
import { Card, EmptyState, ErrorNote, Skeleton, StatusBadge, cx } from '@/components/ui';

export default function Invoices() { return <OwnerShell><List /></OwnerShell>; }

function List() {
  const { L } = useOwner();
  const [status, setStatus] = useState<'' | 'unpaid' | 'partly_paid' | 'paid'>('');
  const q = useQuery({ queryKey: ['invoices', status], queryFn: () => api<{ items: any[] }>(`/invoices?limit=50${status ? `&status=${status}` : ''}`) });
  const labels = { paid: t(L, 'paid'), partly: t(L, 'partlyPaid'), unpaid: t(L, 'unpaid') };
  const tabs: [typeof status, string][] = [['', t(L, 'invoices')], ['unpaid', labels.unpaid], ['partly_paid', labels.partly], ['paid', labels.paid]];
  return (
    <div className="flex flex-col gap-6 pt-2">
      <h1 className="heading-script text-4xl">{t(L, 'invoices')}</h1>
      <div className="flex w-fit gap-1 rounded-full bg-surface p-1 shadow-[var(--shadow-card)]" role="tablist">
        {tabs.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={status === k} onClick={() => setStatus(k)}
            className={cx('rounded-full px-4 py-2', status === k ? 'bg-ink text-white' : 'text-ink-2 hover:bg-muted')}>{label}</button>
        ))}
      </div>
      {q.isError && <ErrorNote text={t(L, 'offline')} onRetry={() => q.refetch()} />}
      <Card className="p-2 sm:p-4">
        {q.isLoading ? <Skeleton className="h-48" /> : !q.data?.items.length ? <EmptyState icon={<Receipt className="size-6" aria-hidden />} text={t(L, 'nothingYet')} /> : (
          <ul className="flex flex-col" data-testid="invoice-list">
            {q.data.items.map((inv) => (
              <li key={inv._id ?? inv.id} className="grid grid-cols-[auto_1fr_auto] items-center gap-x-4 gap-y-1 border-b border-line p-3 last:border-0 sm:grid-cols-[auto_1fr_auto_auto_auto]">
                <span className="num grid h-10 min-w-14 place-items-center rounded-full bg-frame px-3 text-sm font-semibold">#{inv.number}</span>
                <div className="min-w-0">
                  <p className="truncate text-lg">{inv.customerName ?? inv.customer?.name}</p>
                  <p className="num text-sm text-ink-3">{new Date(inv.date).toLocaleDateString('en-PK')}</p>
                </div>
                <StatusBadge status={inv.status} labels={labels} />
                <span className="num hidden text-end text-ink-3 sm:block">{t(L, 'balance')} {rs(inv.balance)}</span>
                <span className="num col-span-3 text-end text-xl font-light sm:col-span-1">{rs(inv.total)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
