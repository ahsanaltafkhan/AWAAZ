'use client';
// The owner's inventory page: stock, bills and payments in one place, with today's basic figures.
// Read-only: changes are made by voice (or typed) in the assistant, and confirmed there.
import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { num, t, unit, type Lang } from '@/lib/i18n';
import { useMe, useSession } from '@/lib/session';

interface Product { _id: string; name: string; unit?: string; price?: number | null; stockQty?: number }
interface Bill { _id: string; invoiceNumber: string; customerName?: string; total: number; balance: number; status: 'paid' | 'partly_paid' | 'unpaid'; date: string }
interface Payment { _id: string; amount: number; method?: string; receivedAt: string }
interface Summary { today: { salesTotal: number; paymentsReceived: number }; dues: { totalDue: number } }

export default function InventoryPage() {
  const session = useSession(), router = useRouter();
  const isOwner = session?.role === 'owner';
  const me = useMe(isOwner);
  const business = me.data?.business;
  const L: Lang = business?.language ?? 'ur';
  useEffect(() => {
    if (session === null || (session && !isOwner)) router.replace('/login/owner');
  }, [session, isOwner, router]);

  const summary = useQuery({ queryKey: ['dashboard'], queryFn: () => api<Summary>('/dashboard/summary'), enabled: isOwner });
  const products = useQuery({ queryKey: ['inv-products'], queryFn: () => api<{ items: Product[] }>('/products?limit=100'), enabled: isOwner });
  const bills = useQuery({ queryKey: ['inv-bills'], queryFn: () => api<{ items: Bill[] }>('/invoices?limit=30'), enabled: isOwner });
  const payments = useQuery({ queryKey: ['inv-payments'], queryFn: () => api<{ items: Payment[] }>('/payments?limit=30'), enabled: isOwner });

  const figures: [string, number | undefined][] = [
    [t(L, 'salesToday'), summary.data?.today.salesTotal],
    [t(L, 'receivedToday'), summary.data?.today.paymentsReceived],
    [t(L, 'dues'), summary.data?.dues.totalDue],
  ];

  return (
    <div dir="rtl" lang={L} className="mx-auto flex min-h-dvh max-w-4xl flex-col gap-6 px-4 py-6">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-[24px] font-bold">{t(L, 'inventory')}</h1>
        <Link href="/owner" className="min-h-11 rounded-full border border-ink-2 px-5 leading-11">{t(L, 'back')}</Link>
      </header>

      <section className="grid grid-cols-3 gap-3">
        {figures.map(([label, n]) => (
          <div key={label} className="flex flex-col rounded-2xl bg-white px-4 py-3">
            <span className="text-[13px] text-ink-2">{label}</span>
            <span className="num text-[24px] font-semibold tracking-tight">{num(n ?? 0)}</span>
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-[18px] font-semibold">{t(L, 'stock')} · {t(L, 'products')}</h2>
        <div className="overflow-x-auto rounded-2xl bg-white">
          <table className="w-full text-[15px]">
            <tbody>
              {products.data?.items.map((p) => (
                <tr key={p._id} className="border-t border-avatar first:border-t-0">
                  <td className="px-4 py-2.5 font-medium">{p.name}</td>
                  <td className="px-2 py-2.5 text-ink-2">{unit(p.unit)}</td>
                  <td className="num px-2 py-2.5">{p.price == null ? '—' : num(p.price)}</td>
                  <td className="num px-4 py-2.5 text-end font-semibold">{p.stockQty ?? 0}</td>
                </tr>
              ))}
              {products.data && !products.data.items.length && <tr><td className="px-4 py-4 text-ink-2">—</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-[18px] font-semibold">{t(L, 'bills')}</h2>
        <div className="overflow-x-auto rounded-2xl bg-white">
          <table className="w-full text-[15px]">
            <tbody>
              {bills.data?.items.map((b) => (
                <tr key={b._id} className="border-t border-avatar first:border-t-0">
                  <td className="num px-4 py-2.5 text-ink-2">{b.invoiceNumber}</td>
                  <td className="px-2 py-2.5 font-medium">{b.customerName ?? ''}</td>
                  <td className="px-2 py-2.5 text-ink-2">{t(L, b.status)}</td>
                  <td className="num px-4 py-2.5 text-end font-semibold">{num(b.total)}</td>
                </tr>
              ))}
              {bills.data && !bills.data.items.length && <tr><td className="px-4 py-4 text-ink-2">—</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-[18px] font-semibold">{t(L, 'payments')}</h2>
        <div className="overflow-x-auto rounded-2xl bg-white">
          <table className="w-full text-[15px]">
            <tbody>
              {payments.data?.items.map((p) => (
                <tr key={p._id} className="border-t border-avatar first:border-t-0">
                  <td className="num px-4 py-2.5 text-ink-2">{new Date(p.receivedAt).toLocaleDateString('en-GB')}</td>
                  <td className="px-2 py-2.5 text-ink-2">{p.method ?? ''}</td>
                  <td className="num px-4 py-2.5 text-end font-semibold">{num(p.amount)}</td>
                </tr>
              ))}
              {payments.data && !payments.data.items.length && <tr><td className="px-4 py-4 text-ink-2">—</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
