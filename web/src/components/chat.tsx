'use client';
// The chat screen shared by the owner and the customer: all chats on the left, the open chat on the
// right. On a phone it shows one of the two at a time.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { api } from '@/lib/api';
import { cardTitle, num, say, t, wordIn, type Lang } from '@/lib/i18n';
import { Logo, Money, cx } from './ui';

export interface Message {
  id: string; businessId: string; customerId: string; from: 'owner' | 'customer'; type: string; text: string | null; amount: number | null;
  items: { name: string; qty: number }[]; invoiceNumber: string | null; invoiceStatus: 'paid' | 'partly_paid' | 'unpaid' | null; invoiceBalance: number | null; createdAt: string;
}
export interface Chat { id: string; name: string; phone: string | null; due: number; unread: number; last: Message | null }

const time = (iso: string) => {
  const d = new Date(iso), today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'numeric' });
};
const preview = (m: Message | null, L: Lang) => (!m ? '' : m.type === 'text' ? m.text : `${cardTitle(m.type, L)}${m.amount ? ` · ${num(m.amount)}` : ''}`);

export function ChatLayout({ L, chatOpen, sidebar, children }: { L: Lang; chatOpen: boolean; sidebar: ReactNode; children: ReactNode }) {
  return (
    <div dir="ltr" lang={L} className="flex h-dvh">
      <aside dir="rtl" className={cx('w-full shrink-0 flex-col gap-4 overflow-y-auto border-line bg-panel px-3 py-5 md:flex md:w-90 md:border-r', chatOpen ? 'hidden' : 'flex')}>{sidebar}</aside>
      <main dir="rtl" className={cx('min-w-0 flex-1 flex-col md:flex', chatOpen ? 'flex' : 'hidden')}>{children}</main>
    </div>
  );
}

export function ChatRow({ name, last, at, unread = 0, due, active, bot, onOpen }: {
  name: string; last?: string | null; at?: string; unread?: number; due?: number; active: boolean; bot?: boolean; onOpen: () => void;
}) {
  return (
    <button type="button" onClick={onOpen} aria-current={active} className={cx('flex min-h-19 w-full items-center gap-3.5 rounded-xl px-3 py-1 text-start', active ? 'md:bg-picked' : 'hover:bg-soft')}>
      {bot ? <Logo className="size-11.5 rounded-full" /> : <span className="grid size-11.5 shrink-0 place-items-center rounded-full bg-avatar text-lg leading-none font-semibold">{name[0]}</span>}
      <span className="flex min-w-0 flex-1 flex-col"><span className="truncate font-semibold">{name}</span><span className="truncate text-[13px] text-ink-2">{last}</span></span>
      <span className="flex flex-col items-center gap-1.5 text-xs text-ink-2">
        {due ? <span className="num text-[15px] font-semibold text-ink">{num(due)}</span> : at && <span className="num">{time(at)}</span>}
        {unread > 0 && <span className="num grid h-5 min-w-5 place-items-center rounded-full bg-ink px-1 leading-none font-semibold text-white">{unread}</span>}
      </span>
    </button>
  );
}
export const lastLine = preview;

export function ChatHeader({ L, name, phone, due, onBack }: { L: Lang; name: string; phone?: string | null; due?: number; onBack: () => void }) {
  return (
    <header className="flex h-17 shrink-0 items-center gap-3.5 border-b border-line px-4 md:px-8">
      <button type="button" aria-label={t(L, 'back')} onClick={onBack} className="grid size-11 place-items-center md:hidden"><ArrowRight className="size-6" aria-hidden /></button>
      <h2 className="truncate text-lg font-semibold">{name}</h2>
      {phone && <span className="num text-sm text-ink-2">{phone.replace(/^\+92/, '0').replace(/^(\d{4})\d{3}/, '$1 ••• ')}</span>}
      {!!due && <span className="ms-auto text-sm text-ink-2">{t(L, 'left')} <b className="num text-lg font-semibold text-ink">{num(due)}</b></span>}
    </header>
  );
}

/** Scrolls to the newest message whenever `on` changes. */
export function Scroller({ on, children }: { on: unknown; children: ReactNode }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView(); }, [on]);
  return <section className="flex-1 overflow-y-auto"><div className="mx-auto flex min-h-full max-w-215 flex-col gap-2.5 px-4 py-6 md:px-8">{children}<div ref={end} /></div></section>;
}

export const bubble = (mine: boolean, card = false) => cx('max-w-[85%] rounded-[20px] px-4.5 py-1.5 md:max-w-120', mine ? 'self-start' : 'self-end', card ? 'bg-card' : mine ? 'bg-ink text-white' : 'bg-bubble');

/** The customer's two answers to an open bill. They are ordinary chat messages; nothing changes by itself. */
function BillReplies({ L, number, status, reply }: { L: Lang; number: string; status: 'unpaid' | 'partly_paid'; reply: (text: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const send = async (word: 'iPaid' | 'billWrong') => {
    setBusy(true); setFailed(false);
    try { await reply(`${t(L, word)}: ${number}`); } catch { setFailed(true); } finally { setBusy(false); }
  };
  return (
    <div className="mt-3 flex flex-col gap-2">
      {status === 'unpaid' && <button type="button" disabled={busy} onClick={() => void send('iPaid')} className="min-h-11 rounded-full bg-ink px-4 text-white disabled:opacity-40">{t(L, 'iPaid')}</button>}
      <button type="button" disabled={busy} onClick={() => void send('billWrong')} className="min-h-11 rounded-full border border-ink-2 px-4 disabled:opacity-40">{t(L, 'billWrong')}</button>
      {failed && <p role="alert" className="text-sm">{say(L, { code: 'FAILED' })}</p>}
    </div>
  );
}

/** The owner's two answers when a customer says a bill is not correct: a discount on it, or the right bill sent again. */
function BillDispute({ L, number, base, chatId }: { L: Lang; number: string; base: string; chatId: string }) {
  const qc = useQueryClient();
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['messages', chatId] }); void qc.invalidateQueries({ queryKey: ['chats'] }); };
  const discount = async () => {
    setBusy(true); setFailed(false);
    try {
      const inv = await api<{ _id: string }>(`/invoices/${number}`);
      await api('/invoices/discount', { method: 'POST', json: { amount: Number(amount), invoiceId: inv._id } });
      setAmount(''); refresh();
    } catch { setFailed(true); } finally { setBusy(false); }
  };
  const right = async () => {
    setBusy(true); setFailed(false);
    try { await api(`${base}/${chatId}/messages`, { method: 'POST', json: { text: `${t(L, 'rightBill')}: ${number}` } }); refresh(); }
    catch { setFailed(true); } finally { setBusy(false); }
  };
  return (
    <div className="mt-2 flex flex-col gap-2">
      <div className="flex gap-2">
        <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" dir="ltr" aria-label={t(L, 'applyDiscount')} className="num h-11 min-w-0 flex-1 rounded-full border border-ink-2 px-4 text-center" />
        <button type="button" disabled={busy || !amount} onClick={() => void discount()} className="min-h-11 rounded-full bg-ink px-4 text-white disabled:opacity-40">{t(L, 'applyDiscount')}</button>
      </div>
      <button type="button" disabled={busy} onClick={() => void right()} className="min-h-11 rounded-full border border-ink-2 px-4 disabled:opacity-40">{t(L, 'rightBill')}</button>
      {failed && <p role="alert" className="text-sm">{say(L, { code: 'FAILED' })}</p>}
    </div>
  );
}

function MessageBubble({ m, me, L, reply, owner }: { m: Message; me: 'owner' | 'customer'; L: Lang; reply?: (text: string) => Promise<void>; owner?: { base: string; chatId: string } }) {
  const mine = m.from === me;
  if (m.type === 'text') {
    const bill = /INV-\d{6}/.exec(m.text ?? '')?.[0];
    const disputed = owner && m.from === 'customer' && bill && wordIn('billWrong', m.text ?? '');
    return (
      <div className={cx('flex flex-col', mine ? 'items-start' : 'items-end')}>
        <p dir="auto" className={cx(bubble(mine), 'wrap-anywhere whitespace-pre-wrap')}>{m.text}</p>
        {disputed && <div className="w-85 max-w-full"><BillDispute L={L} number={bill} base={owner.base} chatId={owner.chatId} /></div>}
      </div>
    );
  }
  return (
    <article className={cx(bubble(mine, true), 'w-85 py-2.5')}>
      <div className="flex items-center justify-between"><h3 className="font-semibold">{cardTitle(m.type, L)}</h3><span className="num text-[13px] text-ink-2">{m.invoiceNumber}</span></div>
      <Money value={m.amount} className="block text-right text-4xl leading-tight font-semibold tracking-tight" />
      {m.type === 'invoice.created' && (
        <dl className="mt-2 text-[15px]">
          {m.items.map((it, i) => <div key={i} className="flex justify-between border-t border-avatar"><dt>{it.name}</dt><dd className="num">× {it.qty}</dd></div>)}
          <div className="flex justify-between border-t border-avatar"><dt>{t(L, 'date')}</dt><dd className="num">{new Date(m.createdAt).toLocaleDateString('en-GB')}</dd></div>
          {m.invoiceStatus && <div className="flex justify-between border-t border-avatar font-semibold"><dt>{t(L, m.invoiceStatus)}</dt>{m.invoiceStatus === 'partly_paid' && <dd>{t(L, 'left')} <span className="num">{num(m.invoiceBalance)}</span></dd>}</div>}
        </dl>
      )}
      {reply && m.type === 'invoice.created' && m.invoiceNumber && (m.invoiceStatus === 'unpaid' || m.invoiceStatus === 'partly_paid') && (
        <BillReplies L={L} number={m.invoiceNumber} status={m.invoiceStatus} reply={reply} />
      )}
    </article>
  );
}

/** One conversation. `base` is /chats for the owner and /portal/chats for the customer. */
export function Conversation({ base, chat, me, L }: { base: string; chat: Chat; me: 'owner' | 'customer'; L: Lang }) {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['messages', chat.id], queryFn: () => api<{ items: Message[] }>(`${base}/${chat.id}/messages`) });
  const items = data?.items ?? [];
  useEffect(() => {
    if (chat.unread) void api(`${base}/${chat.id}/read`, { method: 'POST', json: {} }).then(() => qc.invalidateQueries({ queryKey: ['chats'] })).catch(() => undefined);
  }, [base, chat.id, chat.unread, qc]);
  return (
    <Scroller on={items.at(-1)?.id}>
      {data && !items.length && <p className="m-auto text-ink-2">{t(L, 'nothingYet')}</p>}
      {items.map((m) => <MessageBubble key={m.id} m={m} me={me} L={L}
        owner={me === 'owner' ? { base, chatId: chat.id } : undefined}
        reply={me === 'customer' ? async (text) => { await api(`${base}/${chat.id}/messages`, { method: 'POST', json: { text } }); void qc.invalidateQueries({ queryKey: ['messages', chat.id] }); } : undefined} />)}
    </Scroller>
  );
}
