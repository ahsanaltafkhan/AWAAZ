'use client';
// The bill on the right of the sale screen. It lives on the server, so voice and buttons change the same bill
// and closing the browser loses nothing.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pause, UserRound } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { num, say, t, unit, type Word } from '@/lib/i18n';
import { contains } from '@/lib/shop';
import type { Chat } from './chat';
import { Side, useShell } from './OwnerShell';
import { Avatar, Button, Loaded, Money, Popover, ProductImage, SearchBox, Stepper, cx, useToggle } from './ui';

export interface BillLine { id: string; productId: string | null; name: string; qty: number; unitPrice: number; total: number; unit: string | null; image: string | null; short: boolean; inStock: number | null }
export interface OpenBill { id: string | null; lines: BillLine[]; total: number; customer: { id: string; name: string } | null; given: number | null; change: number | null }
interface Bills { open: OpenBill; held: OpenBill[] }

/** The bill, and one way to change it. Changes run one after another, so many quick taps are all counted. */
export function useBill() {
  const qc = useQueryClient();
  const { L } = useShell();
  const query = useQuery({ queryKey: ['bills'], queryFn: () => api<Bills>('/bills') });
  const change = useMutation({
    scope: { id: 'bill' },
    mutationFn: ({ path, method = 'POST', json }: { path: string; method?: 'POST' | 'PATCH'; json?: object }) => api<Bills>(`/bills${path}`, { method, json: json ?? {} }),
    onSuccess: (b) => qc.setQueryData(['bills'], b),
    onError: () => void qc.invalidateQueries({ queryKey: ['bills'] }),
  });
  const e = change.error;
  return { query, bill: query.data?.open, held: query.data?.held ?? [], send: change.mutate, busy: change.isPending, error: e ? say(L, { code: e instanceof ApiError ? e.code : 'FAILED', vars: e instanceof ApiError ? (e.details as Record<string, unknown>) : undefined }) : null };
}
export type BillStore = ReturnType<typeof useBill>;

const NOTES = [1000, 2000, 5000];

export function BillPanel({ store }: { store: BillStore }) {
  const { L, ask, done } = useShell();
  const qc = useQueryClient();
  const { query, bill, held, send, busy, error } = store;
  const [line, setLine] = useState<BillLine | null>(null);
  const [then, setThen] = useState<'khata' | null>(null);   // "to khata" without a customer: choose one, then go on
  const people = useToggle(), waiting = useToggle();
  const cash = useMutation({
    mutationFn: (b: OpenBill) => api<{ total: number; change: number | null }>(`/bills/${b.id}/cash`, { method: 'POST', json: { total: b.total } }),
    onSuccess: (r) => done(r.change ? `${t(L, 'giveBack')} ${num(r.change)}` : undefined),
    onSettled: () => qc.invalidateQueries(),
  });
  const khata = (customerId: string) => ask('bill.khata', {}, { customerId });
  const failed = cash.error ? say(L, { code: cash.error instanceof ApiError ? cash.error.code : 'FAILED', vars: cash.error instanceof ApiError ? (cash.error.details as Record<string, unknown>) : undefined }) : error;
  const locked = busy || cash.isPending;

  return (
    <Side basis={350} label={t(L, 'bill')} className="p-6">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">{t(L, 'bill')}</h2>
        <span className="flex gap-2">
          {held.length > 0 && <Button look="soft" size={44} onClick={waiting.show}><Pause className="size-4.5" strokeWidth={1.6} aria-hidden /><span className="num">{held.length}</span><span className="sr-only">{t(L, 'heldBills')}</span></Button>}
          <Button look="soft" size={44} onClick={() => { setThen(null); people.show(); }}><UserRound className="size-4.5" strokeWidth={1.6} aria-hidden />{bill?.customer?.name ?? t(L, 'chooseCustomer')}</Button>
        </span>
      </div>
      <Loaded L={L} query={query} empty={(d) => !d.open.lines.length && t(L, 'emptyBill')}>
        {({ open }) => (
          <>
            <ul className="mt-1.5 flex min-h-34 flex-1 flex-col overflow-y-auto">
              {open.lines.map((l) => (
                <li key={l.id} className="flex min-h-17 shrink-0 items-center gap-3 border-b border-line last:border-0">
                  <ProductImage image={l.image} name={l.name} size={44} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <b className="truncate font-semibold">{l.name}</b>
                    <span className="num self-start text-[13px] text-ink-2" dir="ltr">{num(l.qty)} × {num(l.unitPrice)}</span>
                    {l.short && <span className="text-[13px] font-semibold">{say(L, { code: 'LOW_STOCK', vars: { product: '', available: num(l.inStock) } }).trim()}</span>}
                  </span>
                  <Stepper L={L} name={l.name} value={<button type="button" aria-label={`${l.name}: ${t(L, 'howMany')}`} onClick={() => setLine(l)} className="min-h-11 min-w-6">{num(l.qty)}</button>}
                    onMore={() => send({ path: `/lines/${l.id}`, method: 'PATCH', json: { qty: l.qty + 1 } })}
                    onLess={() => send({ path: `/lines/${l.id}`, method: 'PATCH', json: { qty: Math.max(0, l.qty - 1) } })} />
                  <span className="num w-14 text-end font-semibold">{num(l.total)}</span>
                </li>
              ))}
            </ul>
            <span className="pt-3 text-[15px] text-ink-2">{t(L, 'total')}</span>
            <span className="self-start"><Money value={open.total} size={60} /></span>
            <span className="mt-3 text-sm text-ink-2">{t(L, 'customerGave')}</span>
            <div className="mt-2 flex gap-2" role="group" aria-label={t(L, 'customerGave')}>
              {[open.total, ...NOTES].map((amount, i) => (
                <button key={i} type="button" aria-pressed={open.given === amount} onClick={() => send({ path: '/open', method: 'PATCH', json: { given: open.given === amount ? null : amount } })}
                  className={cx('min-h-11 flex-1 rounded-full text-[15px] font-semibold', open.given === amount ? 'bg-ink text-white' : 'bg-soft')}>{i ? <span className="num">{num(amount)}</span> : t(L, 'exact')}</button>
              ))}
            </div>
            {open.change !== null && <p className="mt-4 flex items-center justify-between border-t border-line pt-3"><span className="text-[17px] font-semibold">{t(L, 'giveBack')}</span><Money value={open.change} size={30} /></p>}
            {open.change === null && open.given !== null && <p className="mt-4 border-t border-line pt-3 font-semibold text-owed">{say(L, { code: 'GIVEN_TOO_SMALL', vars: { given: num(open.given) } })}</p>}
            {failed && <p role="alert" className="mt-2 font-semibold text-owed">{failed}</p>}
            <div className="mt-4 flex gap-2.5">
              <Button size={58} className="flex-1" disabled={locked} onClick={() => cash.mutate(open)}>{t(L, 'cashGot')}</Button>
              <Button size={58} look="soft" className="flex-1" disabled={locked} onClick={() => { if (open.customer) khata(open.customer.id); else { setThen('khata'); people.show(); } }}>{t(L, 'toKhata')}</Button>
            </div>
            <Button look="plain" size={44} className="mt-1 -mb-2 text-ink-2" disabled={locked} onClick={() => send({ path: '/hold' })}><Pause className="size-4.5" strokeWidth={1.6} aria-hidden />{t(L, 'holdBill')}</Button>
          </>
        )}
      </Loaded>

      <PickCustomer open={people.open} chosen={bill?.customer?.id} onClose={people.hide} onPick={(id) => {
        people.hide();
        send({ path: '/open', method: 'PATCH', json: { customerId: id } }, { onSuccess: () => { if (id && then) khata(id); } });
      }} />
      <Popover open={waiting.open} onClose={waiting.hide} label={t(L, 'heldBills')} className="!left-auto right-6">
        <div dir="rtl" className="flex flex-col gap-1">
          <h2 className="pb-2 text-xl font-semibold">{t(L, 'heldBills')}</h2>
          {held.map((b) => (
            <button key={b.id} type="button" onClick={() => { waiting.hide(); send({ path: `/${b.id}/reopen` }); }} className="flex min-h-18 items-center gap-3 rounded-row px-3 text-start hover:bg-soft">
              <span className="flex min-w-0 flex-1 flex-col"><b className="truncate font-semibold">{b.customer?.name ?? b.lines.map((l) => l.name).join('، ')}</b><span className="truncate text-[13px] text-ink-2">{b.lines.map((l) => l.name).join('، ')}</span></span>
              <Money value={b.total} size={18} />
            </button>
          ))}
        </div>
      </Popover>
      <Quantity key={line?.id} line={line} onClose={() => setLine(null)} onSet={(qty) => { send({ path: `/lines/${line!.id}`, method: 'PATCH', json: { qty } }); setLine(null); }} />
    </Side>
  );
}

function PickCustomer({ open, chosen, onClose, onPick }: { open: boolean; chosen?: string; onClose: () => void; onPick: (id: string | null) => void }) {
  const { L } = useShell();
  const [q, setQ] = useState('');
  const list = useQuery({ queryKey: ['chats'], queryFn: () => api<{ items: Chat[] }>('/chats'), enabled: open });
  return (
    <Popover open={open} onClose={onClose} label={t(L, 'chooseCustomer')} className="!left-auto right-6">
      <div dir="rtl" className="flex flex-col gap-1">
        <SearchBox L={L} value={q} onChange={setQ} label="searchCustomer" look="soft" autoFocus />
        <Loaded L={L} query={list} empty={(d) => !d.items.length && t(L, 'noCustomers')}>
          {(d) => d.items.filter((c) => !q.trim() || contains(c.name, q)).map((c) => (
            <button key={c.id} type="button" aria-pressed={c.id === chosen} onClick={() => onPick(c.id)} className={cx('flex min-h-16 items-center gap-3 rounded-row px-3 text-start hover:bg-soft', c.id === chosen && 'bg-soft')}>
              <Avatar name={c.name} /><b className="flex-1 truncate font-semibold">{c.name}</b>{c.due ? <span className="num text-[15px] font-semibold text-owed">{num(c.due)}</span> : null}
            </button>
          ))}
        </Loaded>
        {chosen && <Button look="soft" onClick={() => onPick(null)}>{t(L, 'noCustomer')}</Button>}
      </div>
    </Popover>
  );
}

const PARTS: [qty: number, word: Word][] = [[0.25, 'quarter'], [0.5, 'half'], [0.75, 'threeQuarters'], [1.5, 'oneAndHalf'], [2.5, 'twoAndHalf']];
/** How many or how much: parts of a kilo or litre with one tap, or any number. */
function Quantity({ line, onClose, onSet }: { line: BillLine | null; onClose: () => void; onSet: (qty: number) => void }) {
  const { L } = useShell();
  const [text, setText] = useState('');
  const small = line?.unit === 'kg' ? 'gram' : null;
  const qty = Number(text);
  return (
    <Popover open={!!line} onClose={onClose} label={t(L, 'howMany')} className="!left-auto right-6">
      {line && (
        <div dir="rtl" className="flex flex-col gap-3">
          <h2 className="flex items-center gap-3 text-xl font-semibold"><ProductImage image={line.image} name={line.name} size={44} />{line.name}</h2>
          {(line.unit === 'kg' || line.unit === 'litre') && <div className="flex flex-wrap gap-2">{PARTS.map(([n, w]) => <Button key={n} look={line.qty === n ? 'main' : 'soft'} size={44} onClick={() => onSet(n)}>{t(L, w)} {unit(line.unit!)}</Button>)}</div>}
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (qty > 0) onSet(qty); }}>
            <input value={text} onChange={(e) => setText(e.target.value.replace(/[^0-9.]/g, ''))} inputMode="decimal" autoFocus autoComplete="off" placeholder={String(line.qty)} aria-label={t(L, 'howMany')} className="num h-12 min-w-0 flex-1 rounded-full bg-soft px-5 text-center" />
            <Button type="submit" disabled={!(qty > 0)}>{unit(line.unit ?? 'piece')}</Button>
            {small && <Button look="soft" disabled={!(qty > 0)} onClick={() => onSet(qty / 1000)}>{unit(small)}</Button>}
          </form>
        </div>
      )}
    </Popover>
  );
}
