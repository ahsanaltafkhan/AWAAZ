'use client';
import { useQuery } from '@tanstack/react-query';
import { Main, useShell } from '@/components/OwnerShell';
import { Card, Loaded, Money } from '@/components/ui';
import { api } from '@/lib/api';
import { t } from '@/lib/i18n';
import { day, type Bill, type Payment } from '@/lib/shop';

interface Summary { today: { salesTotal: number; paymentsReceived: number }; dues: { totalDue: number } }
const row = 'flex min-h-14 items-center gap-3 border-t border-line first:border-0';

export default function TodayPage() {
  const { L } = useShell();
  const summary = useQuery({ queryKey: ['summary'], queryFn: () => api<Summary>('/dashboard/summary') });
  const bills = useQuery({ queryKey: ['bills'], queryFn: () => api<{ items: Bill[] }>('/invoices?limit=30') });
  const payments = useQuery({ queryKey: ['payments'], queryFn: () => api<{ items: Payment[] }>('/payments?limit=30') });
  return (
    <Main example="exampleToday">
      <Card className="flex flex-wrap items-end gap-x-14 gap-y-5 px-9 py-7">
        <Loaded L={L} query={summary}>
          {(d) => (
            <>
              <div><h1 className="text-[15px] text-ink-2">{t(L, 'salesToday')}</h1><Money value={d.today.salesTotal} size={84} /></div>
              <div><p className="text-sm text-ink-2">{t(L, 'receivedToday')}</p><Money value={d.today.paymentsReceived} size={26} tone="got" /></div>
              <div><p className="text-sm text-ink-2">{t(L, 'dues')}</p><Money value={d.dues.totalDue} size={26} tone="owed" /></div>
            </>
          )}
        </Loaded>
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="px-6 py-5">
          <h2 className="text-lg font-semibold">{t(L, 'bills')}</h2>
          <Loaded L={L} query={bills} empty={(d) => !d.items.length && t(L, 'nothingYet')}>
            {(d) => <ul>{d.items.map((b) => <li key={b._id} className={row}><span className="flex flex-1 flex-col"><b className="font-semibold">{b.customerName}</b><span className="text-[13px] text-ink-2"><span className="num">{b.invoiceNumber}</span> · {t(L, b.status)}</span></span><Money value={b.total} size={17} /></li>)}</ul>}
          </Loaded>
        </Card>
        <Card className="px-6 py-5">
          <h2 className="text-lg font-semibold">{t(L, 'payments')}</h2>
          <Loaded L={L} query={payments} empty={(d) => !d.items.length && t(L, 'nothingYet')}>
            {(d) => <ul>{d.items.map((p) => <li key={p._id} className={row}><span className="flex flex-1 flex-col"><b className="font-semibold">{p.customerName}</b><span className="num self-start text-[13px] text-ink-2">{day(p.receivedAt)}</span></span><Money value={p.amount} size={17} tone="got" /></li>)}</ul>}
          </Loaded>
        </Card>
      </div>
    </Main>
  );
}
