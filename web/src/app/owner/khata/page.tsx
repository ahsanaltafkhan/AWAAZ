'use client';
// Every customer's account: the list on the left, the account in the middle, the chat on the right.
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Check, ReceiptText } from 'lucide-react';
import { Main, Side, useShell } from '@/components/OwnerShell';
import { Conversation, lastLine, type Chat } from '@/components/chat';
import { Avatar, Card, Empty, Loaded, Money, SearchBox, cx } from '@/components/ui';
import { api } from '@/lib/api';
import { num, t, type Lang } from '@/lib/i18n';
import { contains, day, type Bill, type Payment } from '@/lib/shop';

export default function KhataPage() { return <Suspense><Khata /></Suspense>; }

function Khata() {
  const { L, setCustomer } = useShell();
  const router = useRouter(), wanted = useSearchParams().get('customer');
  const [q, setQ] = useState('');
  const chats = useQuery({ queryKey: ['chats'], queryFn: () => api<{ items: Chat[] }>('/chats') });
  const items = chats.data?.items ?? [];
  const chat = items.find((c) => c.id === wanted) ?? items[0];
  // What is said on this page is about the open customer.
  useEffect(() => { setCustomer(chat?.id ?? null); return () => setCustomer(null); }, [chat?.id, setCustomer]);
  const shown = items.filter((c) => !q.trim() || contains(c.name, q));
  return (
    <>
      <Side basis={310} label={t(L, 'customers')} className="grow-0 gap-2 p-3.5">
        <SearchBox L={L} value={q} onChange={setQ} label="searchCustomer" look="soft" />
        <Loaded L={L} query={chats} empty={(d) => !d.items.length && t(L, 'noCustomers')}>
          {() => (
            <nav aria-label={t(L, 'customers')} className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
              {shown.map((c) => (
                <button key={c.id} type="button" aria-current={c.id === chat?.id} onClick={() => router.replace(`/owner/khata?customer=${c.id}`)} className={cx('flex min-h-18 shrink-0 items-center gap-3 rounded-row px-3 text-start', c.id === chat?.id && 'bg-soft')}>
                  <Avatar name={c.name} dark={c.id === chat?.id} />
                  <span className="flex min-w-0 flex-1 flex-col"><b className="truncate font-semibold">{c.name}</b><span className="truncate text-[13px] text-ink-2">{lastLine(c.last, L)}</span></span>
                  <span className="flex flex-col items-end gap-1.5">
                    {c.due ? <span className="num text-[15px] font-semibold text-owed">{num(c.due)}</span> : <span className="text-sm text-got">{t(L, 'clear')}</span>}
                    {c.unread > 0 && <span role="img" aria-label={t(L, 'newMessage')} className="size-2 rounded-full bg-ink" />}
                  </span>
                </button>
              ))}
              {!shown.length && <Empty>{t(L, 'notFound')}</Empty>}
            </nav>
          )}
        </Loaded>
      </Side>
      <Main example="exampleKhata">{chat && <Account key={chat.id} L={L} chat={chat} />}</Main>
      {chat && (
        <Side basis={290} label={t(L, 'message')} className="max-lg:h-130">
          <Conversation base="/chats" chat={chat} me="owner" L={L} />
        </Side>
      )}
    </>
  );
}

function Account({ L, chat }: { L: Lang; chat: Chat }) {
  const entries = useQuery({
    queryKey: ['account', chat.id],
    queryFn: async () => {
      const [bills, payments] = await Promise.all([api<{ items: Bill[] }>(`/invoices?limit=50&customerId=${chat.id}`), api<{ items: Payment[] }>(`/payments?limit=50&customerId=${chat.id}`)]);
      return [...bills.items.map((b) => ({ id: b._id, at: b.date, bill: b.invoiceNumber as string | null, amount: b.total })), ...payments.items.map((p) => ({ id: p._id, at: p.receivedAt, bill: null, amount: p.amount }))]
        .sort((a, b) => b.at.localeCompare(a.at));
    },
  });
  return (
    <>
      <Card className="flex flex-wrap items-end justify-between gap-4 px-7 py-6">
        <div><h1 className="text-[22px] font-semibold">{chat.name}</h1><p className="text-[15px] text-ink-2">{chat.due ? t(L, 'owes', { name: chat.name }) : t(L, 'clear')}</p></div>
        <Money value={chat.due} size={68} tone={chat.due ? 'owed' : 'got'} />
      </Card>
      <Card className="px-6 py-3">
        <Loaded L={L} query={entries} empty={(d) => !d.length && t(L, 'nothingYet')}>
          {(d) => (
            <ul>
              {d.map((e) => (
                <li key={e.id} className="flex min-h-16.5 items-center gap-3.5 border-t border-line first:border-0">
                  <span aria-hidden className={cx('grid size-10 shrink-0 place-items-center rounded-full', e.bill ? 'bg-soft' : 'bg-got-soft text-got')}>{e.bill ? <ReceiptText className="size-5" strokeWidth={1.6} /> : <Check className="size-5" strokeWidth={2} />}</span>
                  <span className="flex flex-1 flex-col"><b className="font-semibold">{t(L, e.bill ? 'bill' : 'received')}</b><span className="text-[13px] text-ink-2"><span className="num">{e.bill}</span> <span className="num">{day(e.at)}</span></span></span>
                  <Money value={e.amount} size={17} tone={e.bill ? undefined : 'got'} />
                </li>
              ))}
            </ul>
          )}
        </Loaded>
      </Card>
    </>
  );
}
