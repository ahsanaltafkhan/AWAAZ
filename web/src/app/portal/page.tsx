'use client';
// The customer's page: what they owe, where their order is, the shop's items, and the basket.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronsUpDown, Plus, Send } from 'lucide-react';
import { Amount } from '@/components/Account';
import { Menu } from '@/components/Menu';
import { OrderSteps } from '@/components/OrderSteps';
import { VoiceBar } from '@/components/VoiceBar';
import { Conversation, VoiceMessage, type Chat } from '@/components/chat';
import { Button, Card, Empty, Loaded, Loading, Money, Popover, ProductImage, SearchBox, Stepper, Tabs, cx, useToggle } from '@/components/ui';
import { ApiError, api, logout } from '@/lib/api';
import { LANGS, dayName, num, say, t, unit, type Lang, type Word } from '@/lib/i18n';
import { clock, isOpen, orderSays, type Order } from '@/lib/orders';
import { useRecorder } from '@/lib/recorder';
import { useMe, useSession } from '@/lib/session';
import { CATEGORIES, contains, type Ledger } from '@/lib/shop';
import { useSocketEvent } from '@/lib/socket';
import { stopSpeaking } from '@/lib/speak';

const LANG_KEY = 'kiryana.lang', SHOP_KEY = 'kiryana.shop';
interface Shop { id: string; name: string; closed: boolean; due: number; address: string | null; promiseDate: string | null }
interface Item { _id: string; name: string; unit: string; price: number; image: string | null; category: string; finished: boolean }
const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
const errorOf = (e: unknown) => (e instanceof ApiError ? { code: e.code, vars: e.details as Record<string, unknown> } : { code: 'FAILED' });

export default function PortalPage() {
  const session = useSession(), router = useRouter(), qc = useQueryClient();
  const isCustomer = session?.role === 'customer';
  useEffect(() => { if (session === null || (session && !isCustomer)) router.replace('/login/customer'); }, [session, isCustomer, router]);
  const [L, setL] = useState<Lang>('ur'), [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => { const saved = localStorage.getItem(LANG_KEY) as Lang; if (LANGS.includes(saved)) setL(saved); setChosen(localStorage.getItem(SHOP_KEY)); }, []);
  const choose = (id: string | null) => { if (id) localStorage.setItem(SHOP_KEY, id); else localStorage.removeItem(SHOP_KEY); setChosen(id); };
  const shops = useQuery({ queryKey: ['shops'], queryFn: () => api<{ items: Shop[] }>('/portal/shops'), enabled: isCustomer });
  const refresh = useCallback(() => { void qc.invalidateQueries(); }, [qc]);
  useSocketEvent('message', refresh);
  useSocketEvent('order', refresh);
  if (!isCustomer) return null;
  const items = shops.data?.items ?? [];
  const shop = items.find((s) => s.id === chosen) ?? (items.length === 1 ? items[0] : undefined);
  const menu = <Menu L={L} name={shop?.name} onPick={(l) => { setL(l); localStorage.setItem(LANG_KEY, l); }} onSignOut={() => void logout().then(() => router.replace('/'))} />;
  if (shop) return <ShopPage key={shop.id} L={L} shop={shop} menu={menu} onLeave={items.length > 1 ? () => choose(null) : undefined} />;
  return (
    <main dir="rtl" lang={L} className="mx-auto flex min-h-dvh max-w-110 flex-col justify-center gap-5 px-6 py-10">
      <div className="flex items-center justify-between"><h1 className="text-[28px] font-semibold">{items.length ? t(L, 'chooseShop') : t(L, 'appName')}</h1>{menu}</div>
      <Loaded L={L} query={shops} empty={(d) => !d.items.length && t(L, 'noShop')}>
        {(d) => <Card className="flex flex-col p-2.5">{d.items.map((s) => (
          <button key={s.id} type="button" onClick={() => choose(s.id)} className="flex min-h-18 items-center justify-between gap-3 rounded-row px-4 text-start hover:bg-soft"><b className="text-lg font-semibold">{s.name}</b>{s.due > 0 && <Money value={s.due} size={18} tone="owed" />}</button>
        ))}</Card>}
      </Loaded>
    </main>
  );
}

function ShopPage({ L, shop, menu, onLeave }: { L: Lang; shop: Shop; menu: React.ReactNode; onLeave?: () => void }) {
  const qc = useQueryClient(), me = useMe();
  const products = useQuery({ queryKey: ['shopItems', shop.id], queryFn: () => api<{ items: Item[] }>(`/portal/shops/${shop.id}/products`) });
  const orders = useQuery({ queryKey: ['myOrders', shop.id], queryFn: () => api<{ items: Order[] }>(`/portal/orders?shop=${shop.id}`) });
  const chats = useQuery({ queryKey: ['chats'], queryFn: () => api<{ items: Chat[] }>('/portal/chats') });
  const [basket, setBasket] = useState<Record<string, number>>({});
  const [q, setQ] = useState(''), [tab, setTab] = useState('all');
  const [note, setNote] = useState<string | null>(null), [toast, setToast] = useState<string | null>(null);
  useEffect(() => { if (!toast) return; const i = setTimeout(() => setToast(null), 2500); return () => clearTimeout(i); }, [toast]);
  const pay = useToggle(), chat = useToggle(), mine = useToggle(), account = useToggle();

  const items = products.data?.items ?? [];
  const put = (id: string, qty: number) => setBasket(({ [id]: _old, ...rest }) => (qty > 0 ? { ...rest, [id]: Math.round(qty * 1000) / 1000 } : rest));
  const fill = (lines: { productId: string; qty: number }[], unknown: string[]) => {
    const can = lines.filter((l) => items.some((i) => i._id === l.productId && !i.finished));
    setBasket((old) => ({ ...old, ...Object.fromEntries(can.map((l) => [l.productId, l.qty])) }));
    const missing = [...unknown, ...lines.filter((l) => !can.includes(l)).map((l) => items.find((i) => i._id === l.productId)?.name).filter(Boolean)];
    setNote(missing.length ? say(L, { code: 'BASKET_UNKNOWN', vars: { items: missing.join('، ') } }) : can.length ? null : say(L, { code: 'INVALID_INTENT' }));
  };
  // Order by voice: the basket is filled, and the customer sends it.
  const latest = useRef(fill);
  latest.current = fill;
  const [thinking, setThinking] = useState(false), [noMic, setNoMic] = useState(false);
  const spoken = useCallback(async (said: { audio?: Blob; text?: string }) => {
    setThinking(true); setNote(null);
    try {
      const form = new FormData();
      form.set('language', L);
      if (said.audio) form.set('audio', said.audio, 'order.wav');
      if (said.text) form.set('text', said.text);
      const r = await api<{ lines: { productId: string; qty: number }[]; unknown: string[] }>(`/portal/shops/${shop.id}/basket`, { method: 'POST', body: form });
      latest.current(r.lines, r.unknown);
    } catch (e) { setNote(say(L, errorOf(e))); } finally { setThinking(false); }
  }, [L, shop.id]);
  const rec = useRecorder(useCallback((audio: Blob) => void spoken({ audio }), [spoken]), useCallback(() => { setNoMic(true); setNote(say(L, { code: 'MIC_BLOCKED' })); }, [L]));

  const current = orders.data?.items.find(isOpen), last = orders.data?.items.find((o) => o.status !== 'refused');
  const talk = chats.data?.items.find((c) => c.id === shop.id) ?? { id: shop.id, name: shop.name, phone: null, due: shop.due, unread: 0, last: null };
  const paid = async (amount: number) => {
    pay.hide();
    try { await api(`/portal/chats/${shop.id}/paid`, { method: 'POST', json: { amount } }); setToast(t(L, 'claimOpen')); void qc.invalidateQueries(); } catch (e) { setNote(say(L, errorOf(e))); }
  };
  const wrong = async () => {
    try { await api(`/portal/chats/${shop.id}/messages`, { method: 'POST', json: { text: t(L, 'wrongAccount') } }); void qc.invalidateQueries(); chat.show(); } catch (e) { setNote(say(L, errorOf(e))); }
  };
  const tabs = [{ key: 'all', label: t(L, 'all') }, ...CATEGORIES.filter((c) => items.some((i) => i.category === c)).map((c) => ({ key: c as string, label: t(L, c) }))];
  const shown = items.filter((i) => (q.trim() ? contains(i.name, q) : tab === 'all' || i.category === tab));
  return (
    <div lang={L} className="flex min-h-dvh flex-col">
      <header dir="rtl" className="sticky top-0 z-20 flex min-h-19 flex-wrap items-center justify-between gap-x-6 gap-y-2.5 border-b border-line bg-white px-7 py-2.5">
        <button type="button" disabled={!onLeave} onClick={onLeave} className="flex min-h-11 items-center gap-3 !opacity-100">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt="" src="/products/cart.webp" width={38} height={38} /><span className="text-[19px] font-bold">{shop.name}</span>{onLeave && <ChevronsUpDown className="size-4.5 text-ink-2" aria-hidden />}
        </button>
        <SearchBox L={L} value={q} onChange={setQ} label="whatNeeded" look="soft" className="max-w-130 flex-[1_1_280px]" />
        <div className="flex items-center gap-2.5">
          <Button look="plain" onClick={mine.show}>{t(L, 'myOrders')}</Button>
          <Button look="soft" onClick={chat.show}>{t(L, 'talkToShop')}{talk.unread > 0 && <span className="num grid h-5 min-w-5 place-items-center rounded-full bg-ink px-1 text-xs text-white">{talk.unread}</span>}</Button>
          {menu}
        </div>
      </header>
      <div className="flex flex-1 flex-wrap gap-6 px-6 py-5">
        <main dir="rtl" className="flex min-h-[calc(100dvh-116px)] min-w-0 flex-[999_1_500px] flex-col gap-4">
          <div className="flex flex-wrap gap-5">
            <section className="on-dark flex min-w-0 flex-[1_1_340px] flex-col gap-4 rounded-[28px] bg-ink px-7 py-6 text-white">
              <p className="flex items-center justify-between gap-3 text-[15px]"><span className="text-pale">{t(L, shop.due < 0 ? 'shopHolds' : 'youOwe')}</span>{shop.due > 0 && shop.promiseDate && <span className="font-medium">{t(L, 'untilDay', { day: dayName(shop.promiseDate, L) })}</span>}</p>
              <span className="self-start [&_span]:!text-white"><Money value={Math.abs(shop.due)} size={56} /></span>
              <div className="flex flex-wrap gap-2.5">
                {shop.due > 0 && <Button className="!bg-white !text-ink" onClick={pay.show}>{t(L, 'iGave')}</Button>}
                <Button look="dark" onClick={() => void wrong()}>{t(L, 'wrongAccount')}</Button>
                <Button look="dark" onClick={account.show}>{t(L, 'fullAccount')}</Button>
              </div>
            </section>
            <Card className="flex flex-[1_1_340px] flex-col justify-between gap-4 !rounded-[28px] px-7 py-6">
              <div className="flex items-center gap-4.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img alt="" src="/products/scooter.webp" width={84} height={84} className={cx(!current && 'opacity-55')} />
                <span className="flex flex-1 flex-col" aria-live="polite"><b className="text-xl font-semibold">{t(L, current ? orderSays(current.status) : 'noOrderNow')}</b><span className="text-[15px] text-ink-2">{current?.status === 'new' ? t(L, 'claimOpen') : current && <><span className="num">{num(current.total)}</span> {t(L, 'rupees')}</>}</span></span>
              </div>
              {current && <OrderSteps L={L} order={current} me="customer" />}
            </Card>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1.5">
            <Tabs tabs={tabs} value={tab} onChange={(k) => { setTab(k); setQ(''); }} />
            {last && <Button size={44} look="white" onClick={() => fill(last.lines, [])}>{t(L, 'repeatOrder')}</Button>}
          </div>
          <Loaded L={L} query={products} empty={(d) => !d.items.length && t(L, 'nothingYet')}>
            {() => (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-3.5">
                {shown.map((p) => <ItemCard key={p._id} L={L} p={p} qty={basket[p._id] ?? 0} put={(n) => put(p._id, n)} />)}
                {!shown.length && <Empty className="col-span-full">{t(L, 'notFound')}</Empty>}
              </div>
            )}
          </Loaded>
          {(note || thinking) && <p role="status" className="text-center font-semibold">{thinking ? t(L, 'thinking') : note}</p>}
          <VoiceBar L={L} example="exampleCustomer" recording={rec.recording} typing={!!me.data?.typing || noMic} onType={(text) => void spoken({ text })} onMic={() => { stopSpeaking(); if (rec.recording) rec.stop(); else void rec.start(); }} />
        </main>
        <Basket L={L} shop={shop} items={items} basket={basket} put={put} onSent={() => { setBasket({}); setToast(t(L, 'os_new')); void qc.invalidateQueries(); }} />
      </div>
      {toast && <p role="status" dir="rtl" className="fixed bottom-28 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-ink px-6 py-3 font-semibold text-white shadow-dialog"><Check className="size-5" aria-hidden />{toast}</p>}
      <Popover middle open={pay.open} onClose={pay.hide} label={t(L, 'iGave')}><Amount L={L} title="iGave" all={shop.due} onDone={(n) => void paid(n)} /></Popover>
      <Popover open={chat.open} onClose={chat.hide} label={t(L, 'talkToShop')} className="!max-h-none w-105 !p-0"><Talk L={L} chat={talk} /></Popover>
      <Popover open={mine.open} onClose={mine.hide} label={t(L, 'myOrders')} className="w-115"><MyOrders L={L} query={orders} /></Popover>
      <Popover middle open={account.open} onClose={account.hide} label={t(L, 'fullAccount')} className="w-125"><FullAccount L={L} shop={shop.id} /></Popover>
    </div>
  );
}

function ItemCard({ L, p, qty, put }: { L: Lang; p: Item; qty: number; put: (n: number) => void }) {
  return (
    <article className="flex flex-col gap-1.5 rounded-[24px] bg-white px-4 pt-3.5 pb-2.5 shadow-card">
      <span className="self-center"><ProductImage image={p.image} name={p.name} size={78} faded={p.finished} /></span>
      <div>
        <h3 className="truncate text-[17px] font-semibold">{p.name}</h3>
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-1">
          <span className="flex items-baseline gap-1.25"><span className="num text-[15px] font-medium" dir="ltr">Rs {num(p.price)}</span>{!qty && <span className="text-[13px] text-ink-2">/ {unit(p.unit)}</span>}</span>
          {p.finished ? <span className="text-[15px] text-ink-2">{t(L, 'finished')}</span>
            : qty ? <Stepper L={L} name={p.name} value={num(qty)} onMore={() => put(qty + 1)} onLess={() => put(qty - 1)} />
              : <button type="button" aria-label={`${p.name}: ${t(L, 'add')}`} onClick={() => put(1)} className="grid size-11 place-items-center rounded-full bg-ink text-white"><Plus className="size-5" strokeWidth={1.6} aria-hidden /></button>}
        </div>
      </div>
    </article>
  );
}

/** The new order. The total here is only for the eye: the shop works out its own from its own prices. */
function Basket({ L, shop, items, basket, put, onSent }: { L: Lang; shop: Shop; items: Item[]; basket: Record<string, number>; put: (id: string, qty: number) => void; onSent: () => void }) {
  const [pay, setPay] = useState<'khata' | 'cash'>('khata'), [deliver, setDeliver] = useState<'home' | 'pickup'>('home');
  const [address, setAddress] = useState(shop.address ?? '');
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const key = useRef(newKey());
  const lines = Object.entries(basket).flatMap(([id, qty]) => { const p = items.find((i) => i._id === id); return p ? [{ p, qty, total: Math.round(qty * p.price) }] : []; });
  useEffect(() => { key.current = newKey(); setError(null); }, [basket, pay, deliver, address]);   // another order; the same one pressed twice keeps its key
  async function send() {
    setBusy(true); setError(null);
    try {
      await api(`/portal/shops/${shop.id}/orders`, { method: 'POST', json: { key: key.current, pay, deliver, ...(deliver === 'home' && address.trim() && { address: address.trim() }), lines: lines.map((l) => ({ productId: l.p._id, qty: l.qty })) } });
      onSent();
    } catch (e) { setError(say(L, errorOf(e))); } finally { setBusy(false); }
  }
  const pick = (label: Word, value: string, onClick: () => void) => (
    <p className="flex min-h-9 items-center justify-between gap-3 text-[15px]"><span className="text-ink-2">{t(L, label)}</span><button type="button" onClick={onClick} className="-my-1 flex min-h-11 items-center gap-1.5 font-semibold">{value}<ChevronsUpDown className="size-4 text-ink-2" aria-hidden /></button></p>
  );
  return (
    <aside dir="rtl" aria-label={t(L, 'newOrder')} className="flex min-w-0 grow-0 basis-80 flex-col rounded-card bg-white px-6 pt-6.5 pb-6 shadow-card max-lg:grow lg:sticky lg:top-24 lg:h-[calc(100dvh-116px)] lg:self-start">
      <h2 className="text-xl font-semibold">{t(L, 'newOrder')}</h2>
      {lines.length ? (
        <ul className="mt-4 flex min-h-34 flex-1 flex-col overflow-y-auto">
          {lines.map(({ p, qty, total }) => (
            <li key={p._id} className="flex min-h-17 shrink-0 items-center gap-3.5 border-b border-line last:border-0">
              <ProductImage image={p.image} name={p.name} size={52} /><span className="flex min-w-0 flex-1 flex-col"><b className="truncate font-semibold">{p.name}</b><button type="button" aria-label={`${p.name}: ${t(L, 'less')}`} onClick={() => put(p._id, qty - 1)} className="self-start text-[13px] text-ink-2"><span className="num">{num(qty)}</span> {unit(p.unit)}</button></span><b className="num font-semibold">{num(total)}</b>
            </li>
          ))}
        </ul>
      ) : <Empty>{t(L, 'emptyBill')}</Empty>}
      <div className="mt-3 flex flex-col border-t border-line pt-3">
        {pick('payment', t(L, pay === 'khata' ? 'toKhata' : 'cash'), () => setPay(pay === 'khata' ? 'cash' : 'khata'))}
        {pick('delivery', t(L, deliver === 'home' ? 'toHome' : 'iPickUp'), () => setDeliver(deliver === 'home' ? 'pickup' : 'home'))}
        {deliver === 'home' && <label className="flex items-center justify-between gap-3 text-[15px]"><span className="text-ink-2">{t(L, 'address')}</span><input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={200} dir="auto" className="h-11 min-w-0 flex-1 rounded-full bg-soft px-4 font-semibold" /></label>}
      </div>
      <span className="pt-3 text-[15px] text-ink-2">{t(L, 'total')}</span>
      <span className="self-start"><Money value={lines.reduce((a, l) => a + l.total, 0)} size={56} /></span>
      {(error || shop.closed) && <p role="alert" className="mt-2 font-semibold text-owed">{error ?? say(L, { code: 'ORDERS_CLOSED' })}</p>}
      <Button size={58} className="mt-4 min-h-15! w-full" disabled={busy || !lines.length || shop.closed} onClick={() => void send()}>{t(L, 'sendOrder')}</Button>
    </aside>
  );
}

function Talk({ L, chat }: { L: Lang; chat: Chat }) {
  const qc = useQueryClient();
  const [text, setText] = useState(''), [failed, setFailed] = useState(false);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setFailed(false);
    try { await api(`/portal/chats/${chat.id}/messages`, { method: 'POST', json: { text } }); setText(''); void qc.invalidateQueries({ queryKey: ['messages', chat.id] }); } catch { setFailed(true); }
  }
  return (
    <div dir="rtl" className="flex h-[calc(100dvh-7rem)] flex-col">
      <h2 className="px-6 pt-5 text-xl font-semibold">{chat.name}</h2>
      <Conversation base="/portal/chats" chat={chat} me="customer" L={L} />
      <div className="flex flex-col gap-2.5 p-4 pt-2">
        <VoiceMessage L={L} base="/portal/chats" chatId={chat.id} />
        <form onSubmit={(e) => void send(e)} className="flex gap-2">
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} dir="auto" autoComplete="off" aria-label={t(L, 'writeMessage')} placeholder={t(L, 'writeMessage')} className="h-12 min-w-0 flex-1 rounded-full bg-soft px-5" />
          <button aria-label={t(L, 'send')} className="grid size-12 shrink-0 place-items-center rounded-full bg-ink text-white"><Send className="size-5 -scale-x-100" aria-hidden /></button>
        </form>
        {failed && <p role="alert" className="text-sm">{say(L, { code: 'FAILED' })}</p>}
      </div>
    </div>
  );
}

function MyOrders({ L, query }: { L: Lang; query: { data?: { items: Order[] }; isError: boolean; refetch: () => unknown } }) {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const cancel = (id: string) => { setError(null); void api(`/portal/orders/${id}/cancel`, { method: 'POST', json: {} }).catch((e) => setError(say(L, errorOf(e)))).then(() => qc.invalidateQueries()); };
  return (
    <div dir="rtl" className="flex flex-col p-2">
      <h2 className="text-xl font-semibold">{t(L, 'myOrders')}</h2>
      {error && <p role="alert" className="font-semibold text-owed">{error}</p>}
      <Loaded L={L} query={query} empty={(d) => !d.items.length && t(L, 'noOrders')}>
        {(d) => d.items.map((o) => (
          <article key={o.id} className="flex flex-col gap-2 border-t border-line py-4 first-of-type:border-0">
            <div className="flex items-baseline justify-between gap-3"><b className="font-semibold">{t(L, orderSays(o.status))}</b><Money value={o.total} size={18} /></div>
            <p className="text-sm text-ink-2">{dayName(o.createdAt, L)}، <span className="num">{clock(o.createdAt)}</span></p>
            <p className="text-[15px]">{o.lines.map((l, i) => <span key={l.productId} className={cx(l.finished && 'line-through opacity-55')}>{i > 0 && '، '}{l.name} <span className="num">{num(l.qty)}</span> {unit(l.unit)}</span>)}</p>
            {o.reason && <p className="text-sm text-ink-2">{o.reason}</p>}
            {o.status === 'new' && <Button size={44} look="soft" className="self-start" onClick={() => cancel(o.id)}>{t(L, 'cancelOrder')}</Button>}
          </article>
        ))}
      </Loaded>
    </div>
  );
}

const KIND: Record<string, Word> = { payment: 'gaveMoney', opening: 'oldBalance' };
function FullAccount({ L, shop }: { L: Lang; shop: string }) {
  const [month, setMonth] = useState<string>();
  const book = useQuery({ queryKey: ['shopAccount', shop, month], queryFn: () => api<Omit<Ledger, 'customer'>>(`/portal/shops/${shop}/account${month ? `?month=${month}` : ''}`) });
  if (!book.data && !book.isError) return <Loading />;
  return (
    <div dir="rtl" className="flex flex-col p-2">
      <h2 className="text-xl font-semibold">{t(L, 'fullAccount')}</h2>
      <Loaded L={L} query={book}>
        {(b) => (
          <>
            {b.months.length > 1 && <Tabs tabs={b.months.map((m) => ({ key: m, label: <span className="num">{m}</span> }))} value={b.month} onChange={setMonth} />}
            {!b.entries.length && <Empty>{t(L, 'nothingYet')}</Empty>}
            <ul>
              {b.entries.map((e) => (
                <li key={e.id} className="flex min-h-16.5 items-center gap-3.5 border-t border-line first:border-0">
                  <span className="flex min-w-0 flex-1 flex-col"><b className={cx('truncate font-semibold', e.cancelled && 'line-through opacity-55')}>{e.kind === 'cancel' ? t(L, e.of === 'invoice' ? 'cancelledBill' : 'cancelledPayment') : KIND[e.kind] ? t(L, KIND[e.kind]) : e.items.map((i) => i.name).join('، ')}</b><span className="truncate text-[13px] text-ink-2">{[dayName(e.at, L), e.by, e.reason].filter(Boolean).join('، ')}</span></span>
                  <span dir="ltr" className={cx('num text-[17px] font-semibold', e.amount < 0 && 'text-got', e.cancelled && 'line-through opacity-55')}>{e.amount < 0 ? `– ${num(-e.amount)}` : num(e.amount)}</span>
                  <span dir="ltr" className="num w-16 text-start text-sm text-ink-2">{num(e.balance)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Loaded>
    </div>
  );
}
