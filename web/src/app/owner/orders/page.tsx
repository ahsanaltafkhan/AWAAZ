'use client';
// Orders that customers sent: the list on the left, the open order in the middle, its total and next step on the right.
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Volume2 } from 'lucide-react';
import { OrderSteps } from '@/components/OrderSteps';
import { Main, Side, useShell } from '@/components/OwnerShell';
import { Avatar, Button, Card, Empty, IconButton, Loaded, Money, Popover, ProductImage, Stepper, cx, useToggle } from '@/components/ui';
import { api } from '@/lib/api';
import { comma, num, t, unit, type Lang, type Word } from '@/lib/i18n';
import { clock, type Order, type OrderStatus } from '@/lib/orders';
import { speak, stopSpeaking, useSpeaking } from '@/lib/speak';

const GROUPS: { title: Word; of: OrderStatus[] }[] = [
  { title: 'newOrders', of: ['new'] }, { title: 'preparing', of: ['accepted', 'ready'] }, { title: 'onTheWay', of: ['onway'] }, { title: 'deliveredToday', of: ['delivered'] },
];
export default function OrdersPage() { return <Suspense><Orders /></Suspense>; }

function Orders() {
  const { L, ask, setCustomer } = useShell();
  const router = useRouter(), wanted = useSearchParams().get('order');
  const orders = useQuery({ queryKey: ['orders'], queryFn: () => api<{ closed: boolean; items: Order[] }>('/orders') });
  const items = orders.data?.items ?? [];
  const groups = GROUPS.map((g) => ({ ...g, items: items.filter((o) => g.of.includes(o.status)) })).filter((g) => g.items.length);
  const order = items.find((o) => o.id === wanted) ?? groups[0]?.items[0];
  // What is said on this page is about the open order's customer.
  useEffect(() => { setCustomer(order?.customerId ?? null); return () => setCustomer(null); }, [order?.customerId, setCustomer]);
  const closed = orders.data?.closed;
  return (
    <>
      <Side basis={310} label={t(L, 'orders')} className="grow-0 p-3">
        <h1 className="px-3 pt-2 text-xl font-semibold">{t(L, 'orders')}</h1>
        <Loaded L={L} query={orders} empty={(d) => !d.items.length && t(L, 'noOrders')}>
          {() => (
            <nav aria-label={t(L, 'orders')} className="flex min-h-0 flex-1 flex-col overflow-y-auto">
              {groups.map((g) => (
                <section key={g.title} className="flex flex-col gap-0.5 pb-3">
                  <h2 className="px-3 pt-2.5 pb-1 text-sm font-semibold">{t(L, g.title)} <span className="num ps-2 text-[13px] text-ink-2">{g.items.length}</span></h2>
                  {g.items.map((o) => {
                    const open = o.id === order?.id;
                    return (
                      <button key={o.id} type="button" aria-current={open} onClick={() => router.replace(`/owner/orders?order=${o.id}`)} className={cx('flex min-h-17.5 items-center gap-3 rounded-row px-3 text-start', open && 'bg-soft')}>
                        <Avatar name={o.customerName} dark={open} />
                        <span className="flex min-w-0 flex-1 flex-col"><b className="truncate font-semibold">{o.customerName}</b><span className="truncate text-[13px] text-ink-2">{o.deliver === 'pickup' ? t(L, 'pickup') : t(L, 'things', { n: o.lines.length })}</span></span>
                        <span className="flex flex-col items-end"><b className="num text-[15px] font-semibold">{num(o.total)}</b><span className="num text-[13px] text-ink-2">{clock(o.createdAt)}</span></span>
                      </button>
                    );
                  })}
                </section>
              ))}
            </nav>
          )}
        </Loaded>
        {orders.data && (
          <div className="flex flex-col gap-1.5 pt-2">
            {closed && <p className="text-center text-sm font-semibold">{t(L, 'ordersAreClosed')}</p>}
            <Button size={44} look={closed ? 'main' : 'soft'} onClick={() => ask(closed ? 'orders.open' : 'orders.close', {})}>{t(L, closed ? 'openOrders' : 'closeOrders')}</Button>
          </div>
        )}
      </Side>
      <Main example="exampleOrders">{order ? <Open L={L} o={order} /> : orders.data && <Empty>{t(L, 'noOrders')}</Empty>}</Main>
      {order && <Total key={order.id} L={L} o={order} />}
    </>
  );
}

function Open({ L, o }: { L: Lang; o: Order }) {
  const speaking = useSpeaking();
  const words = [t(L, 'orderOf', { name: o.customerName }), ...o.lines.filter((l) => !l.finished).map((l) => `${num(l.qty)} ${unit(L, l.unit)} ${l.name}`), `${t(L, 'total')} ${num(o.total)} ${t(L, 'rupees')}`].join(comma(L));
  return (
    <>
      <Card className="flex flex-col gap-6 px-8 pt-7.5 pb-7">
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={o.customerName} size={60} />
          <span className="flex min-w-0 flex-1 flex-col"><h2 className="truncate text-[26px] leading-tight font-semibold">{o.customerName}</h2><span className="text-[15px] text-ink-2">{o.deliver === 'pickup' ? t(L, 'pickup') : o.address}</span></span>
          <Link href={`/owner/khata?customer=${o.customerId}`} className="flex min-h-12 items-center rounded-full bg-soft px-5 text-[15px] font-semibold">{t(L, 'talk')}</Link>
          <IconButton size={48} icon={Volume2} label={t(L, 'hearOrder')} aria-pressed={speaking === words} onClick={() => (speaking ? stopSpeaking() : void speak(words))} />
        </div>
        <OrderSteps L={L} order={o} me="owner" />
      </Card>
      <Card className="px-8 py-2.5">
        <ul>
          {o.lines.map((l) => (
            <li key={l.productId} className="flex min-h-17 items-center gap-3.5 border-t border-line first:border-0">
              <ProductImage image={l.image} name={l.name} size={56} faded={l.finished} />
              <span className="flex min-w-0 flex-1 flex-col"><b className={cx('truncate text-base font-semibold', l.finished && 'line-through opacity-55')}>{l.name}</b><span className="text-[13px] text-ink-2"><span className="num">{num(l.qty)}</span> {unit(L, l.unit)}</span></span>
              {l.finished ? <span className="font-medium text-ink-2">{t(L, 'isFinished')}</span> : <b className="num text-lg font-semibold">{num(l.total)}</b>}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

const NEXT: Partial<Record<OrderStatus, [type: string, word: Word]>> = { new: ['order.accept', 'acceptOrder'], accepted: ['order.ready', 'itIsReady'], ready: ['order.onway', 'itLeft'], onway: ['order.delivered', 'st_delivered'] };
function Total({ L, o }: { L: Lang; o: Order }) {
  const { ask } = useShell();
  const change = useToggle();
  const next = o.status === 'ready' && o.deliver === 'pickup' ? NEXT.onway : NEXT[o.status];
  const gone = o.lines.find((l) => l.finished), ids = { customerId: o.customerId, entryId: o.id };
  const row = (label: Word, value: React.ReactNode, tone?: string) => <p className="flex items-center justify-between gap-3 text-[15px]"><span className="text-ink-2">{t(L, label)}</span><span className={cx('font-semibold', tone)}>{value}</span></p>;
  return (
    <Side basis={290} label={t(L, 'total')} className="grow-0 px-6 pt-7 pb-6">
      <span className="text-[15px] text-ink-2">{t(L, 'total')}</span>
      <span className="self-start"><Money value={o.total} size={56} /></span>
      <div className="mt-5 flex flex-col gap-3 border-t border-line pt-4.5">
        {row('payment', t(L, o.pay === 'khata' ? 'toKhata' : 'cash'))}
        {row('delivery', t(L, o.deliver === 'home' ? 'toHome' : 'pickup'))}
        {o.due ? row(o.due > 0 ? 'oldDue' : 'shopHolds', <span className="num">{num(Math.abs(o.due))}</span>, o.due > 0 ? 'text-owed' : 'text-got') : row('oldDue', t(L, 'nothing'), 'text-got')}
      </div>
      {gone && <div className="mt-5 flex items-center gap-3 rounded-row bg-soft p-4 text-sm font-medium"><ProductImage image={gone.image} name={gone.name} size={40} faded />{t(L, 'itemGone', { item: gone.name, name: o.customerName })}</div>}
      {next && (
        <div className="mt-auto flex flex-col gap-2.5 pt-6">
          <Button size={58} className="min-h-15!" onClick={() => ask(next[0], {}, ids)}>{t(L, next[1])}</Button>
          {o.status !== 'onway' && <Button size={52} look="soft" onClick={change.show}>{t(L, 'changeItems')}</Button>}
          <Button size={44} look="plain" onClick={() => ask('order.refuse', {}, ids)}>{t(L, o.status === 'new' ? 'cannotDo' : 'cancelOrder')}</Button>
        </div>
      )}
      <Popover middle open={change.open} onClose={change.hide} label={t(L, 'changeItems')} className="w-125">
        <div className="p-2">
          <h2 className="text-xl font-semibold">{t(L, 'changeItems')}</h2>
          {o.lines.map((l) => <Line key={l.productId} L={L} l={l} onSet={(qty) => { change.hide(); ask(qty ? 'order.change' : 'order.finished', qty ? { qty } : {}, { ...ids, productId: l.productId }); }} />)}
        </div>
      </Popover>
    </Side>
  );
}
/** One item: another amount, or "finished". Each change is confirmed like every change of stock. */
function Line({ L, l, onSet }: { L: Lang; l: Order['lines'][number]; onSet: (qty: number) => void }) {
  const [qty, setQty] = useState(l.qty);
  const other = qty !== l.qty || l.finished;
  return (
    <div className="flex min-h-18 items-center gap-3 border-t border-line first-of-type:border-0">
      <ProductImage image={l.image} name={l.name} size={44} faded={l.finished} />
      <span className="flex min-w-0 flex-1 flex-col"><b className="truncate font-semibold">{l.name}</b><span className="text-[13px] text-ink-2">{l.finished ? t(L, 'isFinished') : unit(L, l.unit)}</span></span>
      <Stepper L={L} name={l.name} value={num(qty)} onMore={() => setQty(qty + 1)} onLess={() => setQty(Math.max(1, qty - 1))} />
      {other ? <Button size={44} onClick={() => onSet(qty)}>{t(L, 'edit')}</Button> : <Button size={44} look="soft" onClick={() => onSet(0)}>{t(L, 'isFinished')}</Button>}
    </div>
  );
}
