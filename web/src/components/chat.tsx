'use client';
// The chat screen shared by the owner and the customer: all chats on the left, the open chat on the
// right. On a phone it shows one of the two at a time.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, CheckCheck, Mic, Pause, Play } from 'lucide-react';
import { ApiError, api, apiBlob } from '@/lib/api';
import { useRecorder } from '@/lib/recorder';
import { stopSpeaking } from '@/lib/speak';
import { cardTitle, num, say, t, wordIn, type Lang } from '@/lib/i18n';
import { orderSays } from '@/lib/orders';
import { Avatar, Button, Money, ProductImage, cx } from './ui';

export interface Message {
  id: string; businessId: string; customerId: string; from: 'owner' | 'customer'; type: string; text: string | null; amount: number | null;
  seconds: number | null; state: 'open' | 'accepted' | 'refused' | null; orderChange?: string | null; seen: boolean;
  items: { name: string; qty: number; image?: string | null }[]; invoiceNumber: string | null; invoiceStatus: 'paid' | 'partly_paid' | 'unpaid' | 'cancelled' | null; invoiceBalance: number | null; createdAt: string;
}
export interface Chat { id: string; name: string; phone: string | null; due: number; unread: number; promiseDate?: string | null; online?: boolean; last: Message | null }

const time = (iso: string) => {
  const d = new Date(iso), today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'numeric' });
};
const titleOf = (m: Message, L: Lang) => (m.orderChange ? t(L, orderSays(m.orderChange)) : cardTitle(m.type, L));
const preview = (m: Message | null, L: Lang) => (!m ? '' : m.type === 'text' ? m.text : m.type === 'voice' ? t(L, 'voiceMessage') : m.type === 'claim.paid' ? `${t(L, 'paidClaim')} · ${num(m.amount)}` : `${titleOf(m, L)}${m.amount ? ` · ${num(m.amount)}` : ''}`);

export function ChatLayout({ L, chatOpen, sidebar, children }: { L: Lang; chatOpen: boolean; sidebar: ReactNode; children: ReactNode }) {
  return (
    <div dir="ltr" lang={L} className="flex h-dvh">
      <aside dir="rtl" className={cx('w-full shrink-0 flex-col gap-4 overflow-y-auto bg-white px-3 py-5 md:flex md:w-90', chatOpen ? 'hidden' : 'flex')}>{sidebar}</aside>
      <main dir="rtl" className={cx('min-w-0 flex-1 flex-col md:flex', chatOpen ? 'flex' : 'hidden')}>{children}</main>
    </div>
  );
}

export function ChatRow({ name, last, at, unread = 0, due, active, onOpen }: {
  name: string; last?: string | null; at?: string; unread?: number; due?: number; active: boolean; onOpen: () => void;
}) {
  return (
    <button type="button" onClick={onOpen} aria-current={active} className={cx('flex min-h-19 w-full items-center gap-3.5 rounded-row px-3 py-1 text-start', active && 'bg-soft')}>
      <Avatar name={name} dark={active} />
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
export function Scroller({ on, children, className }: { on: unknown; children: ReactNode; className?: string }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [on]);
  return <section className="min-h-0 flex-1 overflow-y-auto p-4"><div className={cx("flex min-h-full flex-col justify-end gap-2.5", className)}>{children}<div ref={end} /></div></section>;
}

export const bubble = (mine: boolean, card = false) => cx('max-w-[88%] rounded-[20px] text-[15px] md:max-w-120', mine ? 'self-start' : 'self-end', card ? 'border border-off bg-white px-4.5 py-4' : cx('px-4 py-2.5', mine ? 'bg-ink text-white' : 'bg-soft'));

/** The customer's two answers to an open bill: "I paid" is a request to the owner, "wrong" is a message. Neither changes an amount. */
function BillReplies({ L, number, status, reply, paid }: { L: Lang; number: string; status: 'unpaid' | 'partly_paid'; reply: (text: string) => Promise<void>; paid: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (what: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await what(); } catch (e) { setError(e instanceof ApiError ? e.code : 'FAILED'); } finally { setBusy(false); }
  };
  return (
    <div className="mt-3 flex flex-col gap-2">
      {status === 'unpaid' && <button type="button" disabled={busy} onClick={() => void send(paid)} className="min-h-11 rounded-full bg-ink px-4 font-semibold text-white">{t(L, 'iPaid')}</button>}
      <button type="button" disabled={busy} onClick={() => void send(() => reply(`${t(L, 'billWrong')}: ${number}`))} className="min-h-11 rounded-full bg-soft px-4 font-semibold">{t(L, 'billWrong')}</button>
      {error && <p role="alert" className="text-sm">{say(L, { code: error })}</p>}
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
        <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" dir="ltr" aria-label={t(L, 'applyDiscount')} className="num h-11 min-w-0 flex-1 rounded-full bg-soft px-4 text-center" />
        <button type="button" disabled={busy || !amount} onClick={() => void discount()} className="min-h-11 rounded-full bg-ink px-4 font-semibold text-white">{t(L, 'applyDiscount')}</button>
      </div>
      <button type="button" disabled={busy} onClick={() => void right()} className="min-h-11 rounded-full bg-soft px-4 font-semibold">{t(L, 'rightBill')}</button>
      {failed && <p role="alert" className="text-sm">{say(L, { code: 'FAILED' })}</p>}
    </div>
  );
}

type Actions = { reply?: (text: string) => Promise<void>; paid?: (amount: number) => Promise<void>; onClaim?: (m: Message, came: boolean) => void };
function MessageBubble({ m, me, L, owner, base, ...act }: { m: Message; me: 'owner' | 'customer'; L: Lang; base: string; owner?: { base: string; chatId: string } } & Actions) {
  const mine = m.from === me, side = cx('flex flex-col gap-1', mine ? 'items-start' : 'items-end');
  const ticks = mine && <span className="flex items-center gap-1.5 text-[13px] text-ink-2">{m.seen && <CheckCheck className="size-4" strokeWidth={1.6} aria-hidden />}{t(L, m.seen ? 'seen' : 'sent')}</span>;
  if (m.type === 'text' || m.type === 'reminder.sent') {
    const bill = /INV-\d{6}/.exec(m.text ?? '')?.[0];
    const disputed = m.type === 'text' && owner && m.from === 'customer' && bill && wordIn('billWrong', m.text ?? '');
    return (
      <div className={side}>
        <p dir="auto" className={cx(bubble(mine), 'wrap-anywhere whitespace-pre-wrap')}>{m.type === 'text' ? m.text : t(L, 'reminderText', { amount: num(m.amount) })}</p>
        {disputed && <div className="w-85 max-w-full"><BillDispute L={L} number={bill} base={owner.base} chatId={owner.chatId} /></div>}
      </div>
    );
  }
  if (m.type === 'voice') return <div className={side}><Clip L={L} url={`${base}/voice/${m.id}`} id={m.id} seconds={m.seconds ?? 0} />{ticks}</div>;
  if (m.type === 'claim.paid') return (
    <div className={side}>
      <article className={cx(bubble(mine, true), me === 'owner' ? 'w-55' : 'w-85', '!max-w-full')}>
        <h3 className="font-semibold">{t(L, 'paidClaim')}</h3>
        <Money value={m.amount} size={26} tone="got" />
        {me === 'owner' && m.state === 'open' && act.onClaim
          ? <div className="mt-3 flex gap-2"><Button size={44} className="flex-1" onClick={() => act.onClaim!(m, true)}>{t(L, 'itCame')}</Button><Button size={44} look="soft" onClick={() => act.onClaim!(m, false)}>{t(L, 'itDidNot')}</Button></div>
          : <p className="text-[13px] text-ink-2">{t(L, m.state === 'accepted' ? 'claimAccepted' : m.state === 'refused' ? 'claimRefused' : 'claimOpen')}</p>}
      </article>
    </div>
  );
  const pictures = m.items.filter((i) => i.image).slice(0, 5), bill = m.type === 'invoice.created';
  const open = m.invoiceStatus === 'unpaid' || m.invoiceStatus === 'partly_paid';
  return (
    <div className={side}>
      <article className={cx(bubble(mine, true), me === 'owner' ? 'w-55' : 'w-85', '!max-w-full')}>
        <div className="flex items-center justify-between"><h3 className={cx('font-semibold', bill && pictures.length > 0 && 'sr-only')}>{titleOf(m, L)}</h3>
          {bill && pictures.length > 0 && <span className="flex gap-2.5">{pictures.map((i, k) => <ProductImage key={k} image={i.image} name={i.name} size={32} />)}</span>}
          <span className="num text-[13px] text-ink-2">{m.invoiceNumber}</span></div>
        <div className="flex items-center justify-between gap-3">
          <Money value={m.amount} size={26} tone={m.type === 'payment.recorded' ? 'got' : undefined} />
          {bill && m.invoiceStatus && <span className={cx('text-[15px] font-semibold', m.invoiceStatus === 'paid' ? 'text-got' : open && 'text-owed')}>{m.invoiceStatus === 'unpaid' ? t(L, 'left') : m.invoiceStatus === 'partly_paid' ? <>{t(L, 'left')} <span className="num">{num(m.invoiceBalance)}</span></> : t(L, m.invoiceStatus)}</span>}
        </div>
        {(m.orderChange || (bill && !pictures.length)) && m.items.length > 0 && <p className="text-[15px]">{m.items.map((i) => `${i.name} × ${i.qty}`).join('، ')}</p>}
        {m.text && <p dir="auto" className="text-[15px] text-ink-2">{m.text}</p>}
        {ticks}
        {act.reply && act.paid && bill && m.invoiceNumber && open && <BillReplies L={L} number={m.invoiceNumber} status={m.invoiceStatus as 'unpaid' | 'partly_paid'} reply={act.reply} paid={() => act.paid!(m.invoiceBalance!)} />}
      </article>
    </div>
  );
}

/** A recording that can be played. The audio is fetched only when it is played. */
function Clip({ L, url, id, seconds }: { L: Lang; url: string; id: string; seconds: number }) {
  const [playing, setPlaying] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null), src = useRef<string | null>(null);
  useEffect(() => () => { audio.current?.pause(); if (src.current) URL.revokeObjectURL(src.current); }, []);
  async function toggle() {
    if (playing) return audio.current?.pause();
    try {
      stopSpeaking();
      src.current ??= URL.createObjectURL(await apiBlob(url));
      if (!audio.current) { audio.current = new Audio(src.current); audio.current.onpause = audio.current.onended = () => setPlaying(false); }
      await audio.current.play();
      setPlaying(true);
    } catch { setPlaying(false); }
  }
  return (
    <span className="flex items-center gap-3 rounded-full bg-soft p-1.5 pe-4">
      <button type="button" onClick={() => void toggle()} aria-label={`${t(L, 'play')} ${t(L, 'voiceMessage')}`} className="grid size-11 place-items-center rounded-full bg-ink text-white">{playing ? <Pause className="size-4 fill-current" aria-hidden /> : <Play className="size-4 fill-current" aria-hidden />}</button>
      <span aria-hidden className="flex h-6 items-center gap-1">{Array.from({ length: 16 }, (_, i) => <span key={i} className={cx('w-0.75 rounded-full bg-ink', playing && 'bar')} style={{ height: 6 + (id.charCodeAt(i % id.length) * (i + 3)) % 17 }} />)}</span>
      <span className="num text-[13px] text-ink-2">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
    </span>
  );
}

/** Records a message; pressing again sends it. */
export function VoiceMessage({ L, base, chatId, look = 'soft' }: { L: Lang; base: string; chatId: string; look?: 'soft' | 'white' }) {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const rec = useRecorder(useCallback(async (audio: Blob) => {
    setBusy(true);
    try {
      const form = new FormData();
      form.set('audio', audio, 'message.wav');
      await api(`${base}/${chatId}/voice`, { method: 'POST', body: form });
      for (const k of ['messages', 'chats']) void qc.invalidateQueries({ queryKey: [k] });
    } catch (e) { setError(e instanceof ApiError ? e.code : 'FAILED'); } finally { setBusy(false); }
  }, [base, chatId, qc]), useCallback(() => setError('MIC_BLOCKED'), []));
  return (
    <div className="flex flex-col gap-1.5">
      <Button size={52} look={rec.recording ? 'main' : look} disabled={busy} className="w-full" onClick={() => { setError(null); if (rec.recording) rec.stop(); else { stopSpeaking(); void rec.start(); } }}><Mic className={cx('size-5', rec.recording && 'animate-pulse')} strokeWidth={1.6} aria-hidden />{t(L, rec.recording ? 'sendVoice' : 'voiceMessage')}</Button>
      {error && <p role="alert" className="text-center text-sm text-owed">{say(L, { code: error })}</p>}
    </div>
  );
}

/** One conversation. `base` is /chats for the owner and /portal/chats for the customer. */
export function Conversation({ base, chat, me, L, onClaim }: { base: string; chat: Chat; me: 'owner' | 'customer'; L: Lang; onClaim?: Actions['onClaim'] }) {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['messages', chat.id], queryFn: () => api<{ items: Message[] }>(`${base}/${chat.id}/messages`) });
  const items = data?.items ?? [];
  useEffect(() => {
    if (chat.unread) void api(`${base}/${chat.id}/read`, { method: 'POST', json: {} }).then(() => qc.invalidateQueries({ queryKey: ['chats'] })).catch(() => undefined);
  }, [base, chat.id, chat.unread, qc]);
  return (
    <Scroller on={items.at(-1)?.id}>
      {data && !items.length && <p className="m-auto text-ink-2">{t(L, 'nothingYet')}</p>}
      {items.map((m) => <MessageBubble key={m.id} m={m} me={me} L={L} base={base} onClaim={onClaim}
        paid={me === 'customer' ? async (amount) => { await api(`${base}/${chat.id}/paid`, { method: 'POST', json: { amount } }); void qc.invalidateQueries({ queryKey: ['messages', chat.id] }); } : undefined}
        owner={me === 'owner' ? { base, chatId: chat.id } : undefined}
        reply={me === 'customer' ? async (text) => { await api(`${base}/${chat.id}/messages`, { method: 'POST', json: { text } }); void qc.invalidateQueries({ queryKey: ['messages', chat.id] }); } : undefined} />)}
    </Scroller>
  );
}
