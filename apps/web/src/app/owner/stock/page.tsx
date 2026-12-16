'use client';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Package } from 'lucide-react';
import { api } from '@/lib/api';
import { rs, t } from '@/lib/i18n';
import { OwnerShell, useOwner } from '@/components/OwnerShell';
import { BigNumber, Card, EmptyState, ErrorNote, Pill, Skeleton } from '@/components/ui';

export default function Stock() { return <OwnerShell><View /></OwnerShell>; }

function View() {
  const { L } = useOwner();
  const q = useQuery({ queryKey: ['inventory'], queryFn: () => api('/reports/inventory') });
  return (
    <div className="flex flex-col gap-6 pt-2">
      <h1 className="heading-script text-4xl">{t(L, 'products')}</h1>
      {q.isError && <ErrorNote text={t(L, 'offline')} onRetry={() => q.refetch()} />}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card><BigNumber value={q.data?.productCount ?? '—'} unit={t(L, 'products')} /></Card>
        <Card tone="accent"><BigNumber value={q.data?.lowStockCount ?? '—'} unit={<AlertTriangle className="size-4" aria-hidden />} /></Card>
        <Card tone="ink"><BigNumber value={rs(q.data?.totalStockValue)} /></Card>
      </div>
      <Card className="p-2 sm:p-4">
        {q.isLoading ? <Skeleton className="h-48" /> : !q.data?.items.length ? <EmptyState icon={<Package className="size-6" aria-hidden />} text={t(L, 'nothingYet')} /> : (
          <ul>
            {q.data.items.map((p: any) => (
              <li key={p.productId} className="flex items-center gap-3 border-b border-line p-3 last:border-0">
                <span className="grid size-10 place-items-center rounded-full bg-frame"><Package className="size-5" aria-hidden /></span>
                <span className="flex-1 text-lg">{p.name}</span>
                {p.lowStock && <Pill tone="warning"><AlertTriangle className="size-4" aria-hidden /></Pill>}
                <span className="num w-24 text-end">{p.stockQty} {p.unit}</span>
                <span className="num w-28 text-end text-ink-3">{rs(p.price)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
