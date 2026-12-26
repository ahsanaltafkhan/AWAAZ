'use client';
// One customer's account: the balance, and the entries of a month with the running balance.
import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Check, ChevronLeft, ChevronRight, Eye, EyeOff, Pencil, ReceiptText, Undo2, Volume2, X } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { comma, dayName, fullStop, monthName, num, say, t, today, type Lang, type Word } from '@/lib/i18n';
import type { Entry, Ledger } from '@/lib/shop';
import { speak, stopSpeaking, useSpeaking } from '@/lib/speak';
import { useShell } from './OwnerShell';
import { Button, Card, IconButton, Loaded, Money, Popover, ProductImage, cx, useToggle } from './ui';

const field = 'h-12 w-full min-w-0 rounded-full bg-soft px-5';

export function Account({ L, id, hidden, onHide }: { L: Lang; id: string; hidden: boolean; onHide: () => void }) {
  const { ask } = useShell();
  const [month, setMonth] = useState<string>();
  const book = useQuery({ queryKey: ['account', id, month], queryFn: () => api<Ledger>(`/customers/${id}/ledger${month ? `?month=${month}` : ''}`), placeholderData: keepPreviousData });
  const pay = useToggle(), details = useToggle(), speaking = useSpeaking();
  return (
    <Loaded L={L} query={book}>
      {({ customer: c, due, months, entries, took, gave, month: shown }) => {
        const at = months.indexOf(shown);
        const words = due < 0 ? `${t(L, 'advance', { name: c.name })}${comma(L)}${num(-due)} ${t(L, 'rupees')}` : due ? [t(L, 'accountSaid', { name: c.name, amount: num(due) }), c.promiseDate && promise(c.promiseDate, L)].filter(Boolean).join(fullStop(L)) : `${c.name}: ${t(L, 'clear')}`;
        return (
          <>
            <Card className="flex flex-wrap items-end justify-between gap-4 px-7 py-6.5">
              <div className="flex flex-col items-start gap-1">
                <h1 className="text-base text-ink-2">{t(L, due < 0 ? 'advance' : 'owes', { name: c.name })}</h1>
                <Money value={Math.abs(due)} size={68} tone={due > 0 ? 'owed' : 'got'} />
                <p className="min-h-6 text-[15px] font-medium">{due > 0 && c.promiseDate && promise(c.promiseDate, L)}</p>
              </div>
              <div className="flex flex-wrap gap-2.5">
                {due > 0 && <Button size={52} className="!px-7" onClick={pay.show}>{t(L, 'moneyCame')}</Button>}
                {due > 0 && <Button size={52} look="soft" onClick={() => ask('reminder.send', {}, { customerId: id })}>{t(L, 'remind')}</Button>}
                <IconButton size={52} icon={Volume2} label={t(L, 'hearAccount')} aria-pressed={speaking === words} onClick={() => (speaking ? stopSpeaking() : void speak(words))} />
                <IconButton size={52} icon={hidden ? EyeOff : Eye} label={t(L, hidden ? 'showAmounts' : 'hideAmounts')} aria-pressed={hidden} onClick={onHide} />
                <IconButton size={52} icon={Pencil} label={t(L, 'details2')} onClick={details.show} />
              </div>
            </Card>
            <Card className="px-7 py-5">
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-1">
                  <h2 className="text-lg font-semibold">{monthName(shown, L)}</h2>
                  {months.length > 1 && <>
                    <IconButton look="plain" icon={ChevronRight} label={t(L, 'olderMonth')} disabled={at >= months.length - 1} className="disabled:opacity-30 ltr:-scale-x-100" onClick={() => setMonth(months[at + 1])} />
                    <IconButton look="plain" icon={ChevronLeft} label={t(L, 'newerMonth')} disabled={at <= 0} className="disabled:opacity-30 ltr:-scale-x-100" onClick={() => setMonth(months[at - 1])} />
                  </>}
                </span>
                <span className="flex gap-4.5 text-sm text-ink-2"><span>{t(L, 'took')} <b className="num font-semibold text-ink">{num(took)}</b></span><span>{t(L, 'gave')} <b className="num font-semibold text-got">{num(gave)}</b></span></span>
              </div>
              {entries.length ? <ul>{entries.map((e) => <Row key={e.id} L={L} e={e} customer={c} />)}</ul> : <p className="py-8 text-center text-ink-2">{t(L, 'nothingYet')}</p>}
            </Card>
            <Popover middle open={pay.open} onClose={pay.hide} label={t(L, 'moneyCame')}><Amount L={L} title="moneyCame" all={due} onDone={(amount) => { pay.hide(); ask('payment.record', { amount }, { customerId: id }); }} /></Popover>
            <Popover middle open={details.open} onClose={details.hide} label={t(L, 'details2')} className="w-115"><Details L={L} c={c} onClose={details.hide} /></Popover>
          </>
        );
      }}
    </Loaded>
  );
}
const promise = (d: string, L: Lang) => (d === today() ? t(L, 'promiseToday') : t(L, 'promised', { day: dayName(d, L) }));

/** One entry. Pressing it shows what was bought, who took it, and lets the owner cancel it. */
function Row({ L, e, customer }: { L: Lang; e: Entry; customer: Ledger['customer'] }) {
  const { ask } = useShell();
  const qc = useQueryClient();
  const more = useToggle(), why = useToggle();
  const word: Word | null = e.kind === 'payment' ? 'gaveMoney' : e.kind === 'opening' ? 'oldBalance' : e.kind === 'cancel' ? (e.of === 'invoice' ? 'cancelledBill' : 'cancelledPayment') : null;
  const people = [...new Set([customer.name, ...customer.family])];
  const took = (name: string) => void api(`/invoices/${e.id}/taken-by`, { method: 'PATCH', json: { takenBy: name === e.by ? '' : name } }).then(() => qc.invalidateQueries({ queryKey: ['account'] }));
  const icon = e.kind === 'payment' ? <Round got><Check className="size-5" strokeWidth={2} /></Round> : e.kind === 'cancel' ? <Round><Undo2 className="size-5" strokeWidth={1.6} /></Round> : e.kind === 'opening' ? <Round><BookOpen className="size-5" strokeWidth={1.6} /></Round>
    : e.items[0]?.image ? <ProductImage image={e.items[0].image} name={e.items[0].name} size={40} faded={e.cancelled} /> : <Round><ReceiptText className="size-5" strokeWidth={1.6} /></Round>;
  const can = e.kind !== 'cancel';
  return (
    <li className="border-t border-line first:border-0">
      <button type="button" disabled={!can} aria-expanded={can ? more.open : undefined} onClick={() => (more.open ? more.hide() : more.show())} className="flex min-h-16.5 w-full items-center gap-3.5 text-start">
        {icon}
        <span className="flex min-w-0 flex-1 flex-col"><b className={cx('truncate text-base font-semibold', e.cancelled && 'line-through opacity-55')}>{word ? t(L, word) : e.items.map((i) => i.name).join(comma(L))}</b><span className="truncate text-[13px] text-ink-2">{[dayName(e.at, L), e.by, e.reason].filter(Boolean).join(comma(L))}</span></span>
        <span className={cx('num text-start text-[17px] font-semibold', e.amount < 0 && 'text-got', e.cancelled && 'line-through opacity-55')} dir="ltr">{e.amount < 0 ? `– ${num(-e.amount)}` : num(e.amount)}</span>
        <span className={cx('num w-16 text-sm text-ink-2', L === 'en' ? 'text-right' : 'text-left')} dir="ltr">{num(e.balance)}</span>
      </button>
      {more.open && (
        <div className="mb-4 flex flex-col gap-3 rounded-row bg-soft px-5 py-4">
          {e.number && <span className="num self-start text-sm text-ink-2">{e.number}</span>}
          {e.items.map((i, k) => <div key={k} className="flex items-center gap-3 text-[15px]"><ProductImage image={i.image} name={i.name} size={28} /><span className="flex-1">{i.name}</span><span className="num" dir="ltr">{num(i.qty)} × {num(i.unitPrice)}</span><b className="num w-16 text-end font-semibold">{num(i.lineTotal)}</b></div>)}
          {e.kind === 'bill' && !e.cancelled && <Choices label={t(L, 'whoTook')}>{people.map((n) => <Button key={n} size={44} look={n === e.by ? 'main' : 'white'} aria-pressed={n === e.by} onClick={() => took(n)}>{n}</Button>)}</Choices>}
          {!e.cancelled && (why.open
            ? <Choices label={t(L, 'reason')}>{(['byMistake', ...(e.items.length ? ['cameBack'] : [])] as Word[]).map((r) => <Button key={r} size={44} look="white" onClick={() => { why.hide(); ask(e.kind === 'payment' ? 'payment.cancel' : 'invoice.cancel', { reason: t(L, r) }, { entryId: e.id }); }}>{t(L, r)}</Button>)}</Choices>
            : <Button size={44} look="white" className="self-start" onClick={why.show}>{t(L, 'cancelEntry')}</Button>)}
        </div>
      )}
    </li>
  );
}
const Round = ({ got, children }: { got?: boolean; children: React.ReactNode }) => <span aria-hidden className={cx('grid size-10 shrink-0 place-items-center rounded-full', got ? 'bg-got-soft text-got' : 'bg-soft')}>{children}</span>;
const Choices = ({ label, children }: { label: string; children: React.ReactNode }) => <div role="group" aria-label={label} className="flex flex-wrap items-center gap-2"><span className="text-sm text-ink-2">{label}</span>{children}</div>;

/** Asks for an amount with big digits. `all` puts the whole amount with one press. */
export function Amount({ L, title, all, zero, note, onDone }: { L: Lang; title: Word; all?: number; zero?: boolean; note?: Word; onDone: (amount: number, note: string) => void }) {
  const [amount, setAmount] = useState(''), [why, setWhy] = useState('');
  const ready = zero ? amount !== '' : Number(amount) > 0;
  return (
    <form className="flex flex-col gap-3 p-2" onSubmit={(e) => { e.preventDefault(); if (ready) onDone(Number(amount), why.trim()); }}>
      <h2 className="text-xl font-semibold">{t(L, title)}</h2>
      <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 9))} autoFocus inputMode="numeric" dir="ltr" aria-label={t(L, 'amount')} className="num h-19 w-full rounded-row bg-soft text-center text-[40px] font-semibold" />
      {note && <input value={why} onChange={(e) => setWhy(e.target.value)} maxLength={80} dir="auto" aria-label={t(L, note)} placeholder={t(L, note)} className={field} />}
      <div className="flex gap-2.5">
        <Button type="submit" size={52} className="flex-1" disabled={!ready}>{t(L, 'next')}</Button>
        {!!all && <Button size={52} look="soft" onClick={() => setAmount(String(all))}>{t(L, 'exact')} {num(all)}</Button>}
      </div>
    </form>
  );
}

function Details({ L, c, onClose }: { L: Lang; c: Ledger['customer']; onClose: () => void }) {
  const { ask, done } = useShell();
  const qc = useQueryClient();
  const [form, setForm] = useState({ phone: c.phone?.replace(/^\+92/, '0') ?? '', promiseDate: c.promiseDate ?? '', address: c.address ?? '', family: c.family });
  const [name, setName] = useState(''), [old, setOld] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setError(null), [form]);
  const addName = () => { const n = name.trim(); if (n && !form.family.includes(n)) setForm({ ...form, family: [...form.family, n] }); setName(''); };
  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      const family = name.trim() && !form.family.includes(name.trim()) ? [...form.family, name.trim()] : form.family;
      await api(`/customers/${c.id}`, { method: 'PATCH', json: { promiseDate: form.promiseDate || null, address: form.address, family, ...(form.phone && { phone: form.phone }) } });
      void qc.invalidateQueries(); done(); onClose();
      if (Number(old)) ask('khata.opening', { amount: Number(old) }, { customerId: c.id });
    } catch (err) { setError(err instanceof ApiError ? err.code : 'FAILED'); }
  }
  const row = (label: Word, input: React.ReactNode) => <label className="flex flex-col gap-1"><span className="px-2 text-sm text-ink-2">{t(L, label)}</span>{input}</label>;
  return (
    <form lang={L} onSubmit={(e) => void save(e)} className="flex flex-col gap-3.5 p-2">
      <h2 className="text-xl font-semibold">{c.name}</h2>
      {row('promiseDay', <input type="date" min={today()} value={form.promiseDate} onChange={(e) => setForm({ ...form, promiseDate: e.target.value })} className={cx(field, 'num')} />)}
      {row('phone', <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} inputMode="tel" dir="ltr" className={cx(field, 'num')} />)}
      {row('address', <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} maxLength={200} dir="auto" className={field} />)}
      <div className="flex flex-col gap-2">
        {row('family', <span className="flex gap-2"><input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addName(); } }} maxLength={80} dir="auto" className={field} /><Button look="soft" onClick={addName}>{t(L, 'add')}</Button></span>)}
        {form.family.length > 0 && <span className="flex flex-wrap gap-2">{form.family.map((n) => <Button key={n} look="soft" size={44} aria-label={`${n}: ${t(L, 'cancelEntry')}`} onClick={() => setForm({ ...form, family: form.family.filter((x) => x !== n) })}>{n}<X className="size-4" aria-hidden /></Button>)}</span>}
      </div>
      {!c.hasOpening && row('oldBalance', <input value={old} onChange={(e) => setOld(e.target.value.replace(/\D/g, '').slice(0, 9))} inputMode="numeric" dir="ltr" className={cx(field, 'num')} />)}
      {error && <p role="alert" className="text-sm text-owed">{say(L, { code: error === 'CONFLICT' ? 'DUPLICATE_PHONE' : error })}</p>}
      <div className="flex gap-2.5"><Button type="submit" size={52} className="flex-1">{t(L, 'save')}</Button><Button size={52} look="soft" onClick={onClose}>{t(L, 'close')}</Button></div>
    </form>
  );
}
