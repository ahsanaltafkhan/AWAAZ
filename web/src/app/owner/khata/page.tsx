'use client';
// Every customer's account: the list on the left, the account in the middle, the chat on the right.
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Account } from '@/components/Account';
import { Main, Side, useShell } from '@/components/OwnerShell';
import { Conversation, VoiceMessage, lastLine, type Chat } from '@/components/chat';
import { Avatar, Empty, Loaded, SearchBox, cx } from '@/components/ui';
import { api } from '@/lib/api';
import { num, t, today } from '@/lib/i18n';
import { contains } from '@/lib/shop';

export default function KhataPage() { return <Suspense><Khata /></Suspense>; }

function Khata() {
  const { L, setCustomer, ask } = useShell();
  const router = useRouter(), wanted = useSearchParams().get('customer');
  const [q, setQ] = useState('');
  const chats = useQuery({ queryKey: ['chats'], queryFn: () => api<{ items: Chat[] }>('/chats') });
  const items = chats.data?.items ?? [];
  const chat = items.find((c) => c.id === wanted) ?? items[0];
  // What is said on this page is about the open customer.
  useEffect(() => { setCustomer(chat?.id ?? null); return () => setCustomer(null); }, [chat?.id, setCustomer]);
  const [hidden, setHidden] = useState(false);
  useEffect(() => setHidden(localStorage.getItem('kiryana.hidden') === '1'), []);
  const hide = () => { localStorage.setItem('kiryana.hidden', hidden ? '0' : '1'); setHidden(!hidden); };
  const total = items.reduce((sum, c) => sum + Math.max(0, c.due), 0);
  const shown = items.filter((c) => !q.trim() || contains(c.name, q));
  return (
    <div className="contents" data-private={hidden || undefined}>
      <Side basis={310} label={t(L, 'customers')} className="grow-0 gap-2 p-3.5">
        <div className="flex items-center justify-between px-3 pt-1.5 pb-1"><h2 className="text-xl font-semibold">{t(L, 'customers')}</h2><b className="num font-semibold text-owed">{num(total)}</b></div>
        <SearchBox L={L} value={q} onChange={setQ} label="searchCustomer" look="soft" />
        <Loaded L={L} query={chats} empty={(d) => !d.items.length && t(L, 'noCustomers')}>
          {() => (
            <nav aria-label={t(L, 'customers')} className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
              {shown.map((c) => (
                <button key={c.id} type="button" aria-current={c.id === chat?.id} onClick={() => router.replace(`/owner/khata?customer=${c.id}`)} className={cx('flex min-h-18 shrink-0 items-center gap-3 rounded-row px-3 text-start', c.id === chat?.id && 'bg-soft')}>
                  <Avatar name={c.name} dark={c.id === chat?.id} />
                  <span className="flex min-w-0 flex-1 flex-col"><b className="truncate font-semibold">{c.name}</b><span className={cx('truncate text-[13px]', c.unread ? 'font-semibold' : 'text-ink-2')}>{c.due > 0 && c.promiseDate === today() && !c.unread ? t(L, 'promiseToday') : lastLine(c.last, L)}</span></span>
                  <span className="flex items-center gap-3">
                    {c.due ? <span className={cx('num text-[15px] font-semibold', c.due > 0 ? 'text-owed' : 'text-got')}>{num(Math.abs(c.due))}</span> : <span className="text-sm text-got">{t(L, 'clear')}</span>}
                    {c.unread > 0 && <span role="img" aria-label={t(L, 'newMessage')} className="size-2 rounded-full bg-ink" />}
                  </span>
                </button>
              ))}
              {!shown.length && <Empty>{t(L, 'notFound')}</Empty>}
            </nav>
          )}
        </Loaded>
      </Side>
      <Main example="exampleKhata">{chat && <Account key={chat.id} L={L} id={chat.id} hidden={hidden} onHide={hide} />}</Main>
      {chat && (
        <Side basis={290} label={t(L, 'message')} className="max-lg:h-130">
          <header className="flex items-center gap-3 px-5 pt-5"><Avatar name={chat.name} size={44} /><span className="flex min-w-0 flex-col"><b className="truncate font-semibold">{chat.name}</b><span className="min-h-5 text-[13px] text-ink-2">{chat.online && t(L, 'online')}</span></span></header>
          <Conversation base="/chats" chat={chat} me="owner" L={L} onClaim={(m, came) => ask(came ? 'claim.accept' : 'claim.refuse', {}, { customerId: chat.id, entryId: m.id })} />
          <div className="p-5 pt-2.5"><VoiceMessage L={L} base="/chats" chatId={chat.id} /></div>
        </Side>
      )}
    </div>
  );
}
