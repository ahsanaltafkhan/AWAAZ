'use client';
// Everything about one voice command: the sheet that listens, asks and confirms, and the way a
// finished command looks in the assistant chat.
import { useEffect, useState } from 'react';
import { Check, ChevronLeft, Loader2, Mic, Pencil, Plus, RotateCcw, Square, X } from 'lucide-react';
import { actionAsk, comma, dayName, fullStop, num, quoted, say, t, unit, type Lang, type Word } from '@/lib/i18n';
import { orderSays } from '@/lib/orders';
import { bubble } from './chat';
import { Button, IconButton, Money, ProductImage, cx, useDialog } from './ui';
import { textOf, useSpeaking } from '@/lib/speak';

interface Said { code: string; vars?: Record<string, unknown> }
export interface Command {
  id: string; status: string; input: string; transcript: string | null; english: string | null; actions: any[] | null; notes: Said[]; answer: { type: string; data: any }[] | null;
  results: { type: string; ok: boolean; ref?: any; error?: { code: string } }[] | null; clarification: { question: Said; missing?: string[]; options?: string[] } | null;
  choice: { options: { id: string; label: string; detail?: string }[]; allowNew: boolean; question: Said } | null;
  message: Said | null; expiresAt: string | null; createdAt: string; updatedAt: string; models: Record<string, string> | null; timingsMs: Record<string, number> | null;
}
/** Minutes and seconds left until a time. */
function Countdown({ until }: { until: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  const s = Math.max(0, Math.round((new Date(until).getTime() - now) / 1000));
  return <span className="num text-sm text-ink-2">{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span>;
}
export const isBusy = (c: Command | null) => !!c && ['received', 'processing', 'executing'].includes(c.status);

interface Row { label: string; value: React.ReactNode; part?: string }   // `part` is what the owner can say again
/** What an action will do, one row per part. */
function actionRows(a: any, L: Lang): Row[] {
  const p = a.params ?? {}, rows: Row[] = [];
  const add = (w: Word, value: React.ReactNode, part?: string) => { if (value != null && value !== '') rows.push({ label: t(L, w), value, part: part && `${a.index}:${part}` }); };
  add('customer', a.customer?.name, a.entry ? undefined : p.customerName ? 'customerName' : 'name');   // the customer of a written entry cannot be changed
  add('name', p.newName, 'newName');
  add('phone', p.phone && <span className="num">{p.phone.replace(/^\+92/, '0')}</span>, 'phone');
  for (const [k, it] of (a.items ?? []).entries()) rows.push({ label: it.name, value: it.finished ? t(L, 'isFinished') : <><span className="num">{num(it.qty)}</span> {unit(L, it.unit)}</>, part: a.bill || p.items ? `${a.index}:${a.bill ? 'bill' : 'items'}[${k}]` : undefined });
  add('item', a.product?.name, p.productName ? 'productName' : 'name');
  if (a.order && a.items) { add('payment', t(L, a.order.pay === 'khata' ? 'toKhata' : 'cash')); add('delivery', a.order.deliver === 'home' ? a.order.address : t(L, 'pickup')); }
  if (p.qty != null) add('qty', <><span className="num">{num(p.qty)}</span> {unit(L, a.product?.unit)}</>, 'qty');
  if (a.type === 'payment.record' || a.type === 'invoice.discount' || a.type === 'khata.opening' || a.type.startsWith('cash.') && p.amount != null || a.type === 'day.close') add('amount', <span className="num">{num(p.amount)} Rs</span>, 'amount');
  if (a.drawer) { add('shouldBe', <span className="num">{num(a.drawer.expected)} Rs</span>); add(drawerWord(a.drawer.difference), <span className="num">{num(Math.abs(a.drawer.difference))} Rs</span>); }
  add('promiseDay', p.promiseDate && dayName(p.promiseDate, L), 'promiseDate');
  add('address', p.address, 'address');
  add('name', p.familyName, 'familyName');
  add('takenBy', p.takenBy, 'takenBy');
  add('reason', p.reason, 'reason');
  if (p.price != null) add('price', <span className="num">{num(p.price)} Rs</span>, 'price');
  if (p.unitPrice != null) add('price', <span className="num">{num(p.unitPrice)} Rs</span>, 'unitPrice');
  add('category', p.category && t(L, p.category as Word), 'category');
  add('expiry', p.expiry && dayName(p.expiry, L), 'expiry');
  add('message', p.text, 'text');
  return rows;
}
export const drawerWord = (difference: number): Word => (difference < 0 ? 'tooFew' : difference > 0 ? 'tooMuch' : 'allThere');
const amountOf = (a: any): number | null => a.total ?? a.params?.amount ?? null;
const askOf = (a: any, L: Lang) => actionAsk(a.type, L, { customer: a.customer?.name });

/** Everything on the window that the owner needs to hear, in one text. */
export function spoken(c: Command, L: Lang): string | null {
  const parts: string[] = [];
  if (c.status === 'needs_clarification') parts.push(say(L, c.clarification!.question));
  else if (c.status === 'needs_choice') parts.push(say(L, c.choice!.question), ...c.choice!.options.map((o) => o.label));
  else if (c.status === 'awaiting_confirmation') {
    for (const a of c.actions!.filter((x) => x.kind === 'change')) {
      const items = (a.items ?? []).filter((it: any) => !it.finished).map((it: any) => `${num(it.qty)} ${unit(L, it.unit)} ${it.name}`);
      const amount = amountOf(a);
      parts.push([...items, amount != null && `${num(amount)} ${t(L, 'rupees')}`, a.drawer && `${t(L, drawerWord(a.drawer.difference))}${a.drawer.difference ? ` ${num(Math.abs(a.drawer.difference))} ${t(L, 'rupees')}` : ''}`, a.product?.name, !a.items && !a.product && !amount && a.params.text].filter(Boolean).join(comma(L)), askOf(a, L));
    }
    parts.push(...c.notes.map((n) => say(L, n)));
  } else if (c.status === 'answered') {
    for (const a of c.answer ?? []) { const rows = answerRows(a.type, a.data, L); parts.push(...(rows.length ? rows.map(([k, v]) => `${textOf(k)}: ${textOf(v)}`) : [t(L, 'nothingYet')])); }
  } else if (['rejected', 'failed', 'needs_repeat'].includes(c.status) && c.message) parts.push(say(L, c.message));
  return parts.filter(Boolean).join(fullStop(L)).slice(0, 600) || null;
}

/** One confirmation for every money or stock change: pictures, question, amount, and one row per part. */
function Confirm({ L, cmd, acting, answering, recording, typing, again, onAct, onSay, onType, onAgain, onClose }: {
  L: Lang; cmd: Command; acting: boolean; answering: string | null; recording: boolean; typing: boolean; again: Said | null;
  onAct: (op: 'confirm') => void; onSay: (part: string) => void; onType: (text: string) => void; onAgain: () => void; onClose: () => void;
}) {
  const speaking = useSpeaking();
  const [text, setText] = useState('');
  const changes = cmd.actions!.filter((a) => a.kind === 'change');
  const items = changes.flatMap((a) => a.items ?? []).filter((it: any) => !it.finished);
  return (
    <>
      {items.length > 0 && <div className="flex flex-wrap justify-center gap-4">{items.slice(0, 5).map((it: any, i: number) => <ProductImage key={i} image={it.image} name={it.name} size={76} />)}</div>}
      {changes.map((a) => (
        <div key={a.index} className="flex flex-col gap-3">
          <h3 className="text-center text-2xl font-semibold">{askOf(a, L)}</h3>
          {amountOf(a) != null && <div className="text-center"><Money value={amountOf(a)} size={changes.length > 1 ? 44 : 76} /></div>}
          <ul className="flex flex-col gap-2">
            {actionRows(a, L).map((r, i) => {
              const now = answering !== null && answering === r.part;
              return (
                <li key={i}>
                  <button type="button" disabled={acting || !r.part} onClick={() => onSay(r.part!)} className={cx('flex min-h-14.5 w-full items-center gap-3.5 rounded-row px-5 text-start', now ? 'bg-ink text-white' : 'bg-soft')}>
                    <span className={cx('w-20 shrink-0 truncate text-sm', now ? 'text-white/75' : 'text-ink-2')}>{r.label}</span><span className="flex-1 text-[17px] font-semibold">{r.value}</span>
                    {now ? <><span className="text-sm">{t(L, 'sayAgain')}</span><Mic className={cx('size-4.5', recording && 'animate-pulse')} strokeWidth={1.6} aria-hidden /></> : r.part && <Pencil className="size-4" strokeWidth={1.6} aria-label={t(L, 'sayAgain')} />}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {typing && answering !== null && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) onType(text.trim()); setText(''); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} dir="auto" autoFocus autoComplete="off" aria-label={t(L, 'sayAgain')} data-testid="typed-part" className="h-12 min-w-0 flex-1 rounded-full bg-soft px-5" />
          <Button type="submit" look="soft">{t(L, 'send')}</Button>
        </form>
      )}
      {cmd.notes.map((n, i) => <p key={i} className="text-center font-semibold">{say(L, n)}</p>)}
      <p aria-live="polite" className="flex min-h-6 items-center justify-center gap-3 text-[15px] text-ink-2">
        {again ? <span className="font-semibold text-owed">{say(L, again)}</span> : speaking ? <><Wave small />{t(L, 'readingAloud')}</> : recording ? <><Wave small />{t(L, 'listening')}</> : cmd.expiresAt && <Countdown until={cmd.expiresAt} />}
      </p>
      <div className="flex gap-2.5">
        <Button size={62} className="flex-[2]" disabled={acting} onClick={() => onAct('confirm')}>{t(L, 'yes')}</Button>
        <Button size={62} look="soft" className="flex-1" disabled={acting} onClick={onClose}>{t(L, 'no')}</Button>
      </div>
      <div className="-mt-1 flex items-center justify-center gap-1 text-sm text-ink-2">
        <span>{t(L, 'confirmHint')}</span>
        {!typing && <IconButton look="plain" icon={Mic} label={t(L, 'sayYesOrNo')} disabled={acting} onClick={() => onSay('')} />}
        {cmd.input !== 'button' && <IconButton look="plain" icon={RotateCcw} label={t(L, 'again')} disabled={acting} onClick={onAgain} />}
      </div>
    </>
  );
}
const Wave = ({ small }: { small?: boolean }) => (
  <span aria-hidden className={cx('flex items-center justify-center', small ? 'h-6 gap-1' : 'h-22 gap-1.5')}>
    {Array.from({ length: small ? 16 : 25 }, (_, i) => <span key={i} className={cx('bar rounded-full bg-ink', small ? 'w-0.75' : 'w-1')} style={{ height: `${(20 + 60 * Math.abs(Math.sin(i * 1.7))) * (small ? 0.3 : 1)}px`, animationDelay: `${(i % 7) * 0.13}s` }} />)}
  </span>
);

export function VoiceSheet({ L, recording, sending, cmd, error, acting, answering, typing, again, onStop, onAgain, onAnswer, onType, onClose, onAct, onSay, onTypePart }: {
  L: Lang; recording: boolean; sending: boolean; cmd: Command | null; error: Said | null; acting: boolean;
  answering: string | null; typing: boolean; again: Said | null; onSay: (part: string) => void; onTypePart: (text: string) => void;
  onStop: () => void; onAgain: () => void; onAnswer: () => void; onType: (text: string) => void; onClose: () => void; onAct: (op: 'confirm' | 'cancel' | 'choose', optionId?: string) => void;
}) {
  const s = cmd?.status;
  const box = useDialog(true, onClose);
  const [digits, setDigits] = useState('');   // the typed answer
  const field = cmd?.clarification?.missing?.[0] ?? '';
  const numeric = field === 'phone' || field === 'price';   // these answers are English digits only
  const typable = ['phone', 'price', 'name', 'unit'].includes(field);
  const valid = field === 'phone' ? /^\+?\d{10,14}$/.test(digits) : field === 'price' ? /^\d{1,7}$/.test(digits) : digits.trim().length > 0;
  const closeButton = <button type="button" onClick={onClose} className="min-h-11 self-center px-6 text-ink-2">{t(L, 'close')}</button>;
  let body: React.ReactNode;
  if (recording && answering === null) {
    body = (
      <>
        <h3 className="text-center text-lg font-semibold text-ink-2">{t(L, 'listening')}</h3>
        <Wave />
        <button type="button" aria-label={t(L, 'finish')} onClick={onStop} className="grid size-20 place-items-center self-center rounded-full bg-ink text-white"><Square className="size-7 fill-current" aria-hidden /></button>
        {closeButton}
      </>
    );
  } else if (error || s === 'rejected' || s === 'failed' || s === 'needs_repeat' || s === 'expired') {
    body = (
      <>
        <h3 role="alert" className="text-center text-2xl font-bold">{say(L, error ?? cmd?.message ?? { code: 'CONFIRMATION_EXPIRED' })}</h3>
        {cmd?.transcript && !error && <p dir="auto" className="text-center text-ink-2">{quoted(L, cmd.transcript ?? '')}</p>}
        <div className="self-center"><IconButton look="main" size={64} icon={Mic} label={t(L, 'again')} onClick={onAgain} /></div>
        {closeButton}
      </>
    );
  } else if (sending || isBusy(cmd) || !cmd) {
    body = (
      <>
        <h3 aria-live="polite" className="text-center text-lg font-semibold text-ink-2">{t(L, 'thinking')}</h3>
        {cmd?.transcript && <p dir="auto" className="text-center text-2xl font-semibold">{cmd.transcript}</p>}
        <Loader2 className="size-12 animate-spin self-center" aria-hidden />
      </>
    );
  } else if (s === 'needs_clarification') {
    body = (
      <>
        <h3 className="text-center text-3xl font-bold">{say(L, cmd.clarification!.question)}</h3>
        <p dir="auto" className="text-center text-ink-2">{quoted(L, cmd.transcript ?? '')}</p>
        <div className="self-center"><IconButton look="main" size={64} icon={Mic} label={t(L, 'press')} onClick={onAnswer} /></div>
        {typable && (
          <form className="flex w-full gap-2" onSubmit={(e) => {
            e.preventDefault();
            if (valid) { onType(digits.trim()); setDigits(''); }
          }}>
            <input value={digits} onChange={(e) => setDigits(numeric ? e.target.value.replace(/[^0-9+]/g, '') : e.target.value)} inputMode={numeric ? 'tel' : 'text'} dir={numeric ? 'ltr' : 'auto'} autoComplete="off" placeholder={field === 'phone' ? '03001234567' : field === 'price' ? '1500' : field === 'unit' ? 'kg' : ''} aria-label={field} data-testid="typed-answer" className={cx('h-12 min-w-0 flex-1 rounded-full bg-soft px-5', numeric && 'num text-center')} />
            <button type="submit" disabled={acting || !valid} className="rounded-full bg-soft px-5 disabled:opacity-40">{t(L, 'send')}</button>
          </form>
        )}
        {cmd.clarification!.missing?.[0] === 'phone' && <Button look="soft" disabled={acting} onClick={() => onAct('choose', 'skip')}>{t(L, 'noNumber')}</Button>}
        {!!cmd.clarification?.options?.length && (
          <div className="flex max-h-40 w-full flex-wrap justify-center gap-2 overflow-y-auto">
            {cmd.clarification.options.map((name) => (
              <Button key={name} look="soft" disabled={acting} onClick={() => onType(name)}>{name}</Button>
            ))}
          </div>
        )}
        {field === 'paid' && (
          <div className="flex w-full gap-2">
            <Button look="soft" disabled={acting} onClick={() => onType(t(L, 'paidNow'))}>{t(L, 'paidNow')}</Button>
            <Button look="soft" disabled={acting} onClick={() => onType(t(L, 'toBePaid'))}>{t(L, 'toBePaid')}</Button>
          </div>
        )}
        {closeButton}
      </>
    );
  } else if (s === 'needs_choice') {
    body = (
      <>
        <h3 className="text-center text-2xl font-bold">{say(L, cmd.choice!.question)}</h3>
        <div className="overflow-hidden rounded-2xl bg-soft">
          {cmd.choice!.options.map((o) => (
            <button key={o.id} type="button" disabled={acting} onClick={() => onAct('choose', o.id)} className="flex min-h-20 w-full items-center gap-4 border-b border-line px-5 text-start">
              <span className="grid size-12 shrink-0 place-items-center rounded-full bg-white text-xl leading-none font-semibold">{o.label[0]}</span>
              <span className="flex flex-1 flex-col"><span className="text-lg font-semibold">{o.label}</span><span className="num self-start text-sm text-ink-2">{o.detail?.replace('owes ', '')}</span></span><ChevronLeft className="ltr:-scale-x-100" aria-hidden />
            </button>
          ))}
          {cmd.choice!.allowNew && <button type="button" disabled={acting} onClick={() => onAct('choose', 'new')} className="flex min-h-18 w-full items-center gap-4 px-5 text-lg font-medium"><span className="grid w-12 place-items-center"><Plus aria-hidden /></span>{t(L, 'addNew')}</button>}
        </div>
        {closeButton}
      </>
    );
  } else if (s === 'answered') {
    body = <><p dir="auto" className="text-center text-ink-2">{quoted(L, cmd.transcript ?? '')}</p><Answers c={cmd} L={L} /><Button look="soft" size={52} onClick={onClose}>{t(L, 'close')}</Button></>;
  } else body = <Confirm {...{ L, cmd, acting, answering, recording, typing, again, onAgain, onClose, onSay }} onAct={onAct} onType={onTypePart} />;   // awaiting_confirmation
  return (
    <div className="fixed inset-0 z-40 grid place-items-center bg-page/72 p-5 backdrop-blur-lg">
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t(L, 'press')} className="flex max-h-[calc(100dvh-2.5rem)] w-full max-w-130 flex-col gap-4 overflow-y-auto rounded-[36px] bg-white px-8 pt-9 pb-7 shadow-dialog outline-none">{body}</div>
    </div>
  );
}

/** An answer to a question, as rows. The numbers come from MongoDB, never from the AI. */
function answerRows(type: string, d: any, L: Lang): [string, React.ReactNode][] {
  const money = (n: number) => <span className="num">{num(n)}</span>;
  const list = Array.isArray(d) ? d : [];
  switch (type) {
    case 'customer.account': return [[t(L, d.due < 0 ? 'advance' : 'owes', { name: d.customer.name }), money(Math.abs(d.due))], [t(L, 'took'), money(d.took)], [t(L, 'gave'), money(d.gave)], ...(d.customer.promiseDate ? [[t(L, 'promiseDay'), dayName(d.customer.promiseDate, L)] as [string, string]] : [])];
    case 'report.pending_dues': return [...d.customers.map((c: any) => [c.customerName, money(c.due)]), [t(L, 'total'), money(d.totalDue)]];
    case 'report.best_customer': return d.customers.map((c: any) => [c.customerName, money(c.spent)]);
    case 'report.daily_sales': return [[t(L, 'salesToday'), money(d.salesTotal)], [t(L, 'bills'), money(d.invoiceCount)], [t(L, 'received'), money(d.paymentsReceived)]];
    case 'report.daily_summary': return [[t(L, 'salesToday'), money(d.salesTotal)], [t(L, 'received'), money(d.paymentsReceived)], [t(L, 'dues'), money(d.pendingDuesTotal)], [t(L, 'newCustomers'), money(d.newCustomers)], [t(L, 'lowStock'), d.lowStockItems.join(comma(L)) || money(0)]];
    case 'report.inventory': return d.items.map((p: any) => [p.name, <>{money(p.stockQty)} {unit(L, p.unit)}</>]);
    case 'report.collect': return list.map((c) => [c.name, money(c.due)]);
    case 'report.orders': return list.map((o) => [o.customerName, <>{money(o.total)} · {t(L, orderSays(o.status))}</>]);
    case 'report.shopping': return list.map((x) => [x.name, <>{money(x.qty)} {unit(L, x.unit)}</>]);
    case 'product.search': return list.map((p) => [p.name, <>{money(p.stockQty)} {unit(L, p.unit)}</>]);
    case 'customer.search': return list.map((c) => [c.name, <span key="p" className="num">{c.phone?.replace(/^\+92/, '0')}</span>]);
    case 'invoice.search': return list.map((i) => [i.customer?.name ?? i.customerName, <>{money(i.total)} · {t(L, i.status)}</>]);
    case 'invoice.get': return d ? [[d.customerName, <span key="n" className="num">{d.invoiceNumber}</span>], [t(L, 'total'), money(d.total)], [t(L, 'paidSoFar'), money(d.paid)], [t(L, 'left'), money(d.balance)]] : [];
    default: return [];
  }
}

/** The answer to a question. */
const Answers = ({ c, L }: { c: Command; L: Lang }) => (
  <>
    {c.answer?.map((a, i) => {
      const rows = answerRows(a.type, a.data, L);
      return rows.length ? <dl key={i} className="w-full">{rows.map(([k, v], j) => <div key={j} className="flex min-h-12 items-center justify-between gap-6 border-t border-line first:border-0"><dt>{k}</dt><dd className="font-semibold">{v}</dd></div>)}</dl> : <p key={i} className="text-center">{t(L, 'nothingYet')}</p>;
    })}
  </>
);

/** One command in the history: what the owner said, then what happened. */
export function CommandMessages({ c, L }: { c: Command; L: Lang }) {
  const good = c.status === 'executed' || c.status === 'partly_executed';
  const status = c.message && c.status !== 'partly_executed' ? say(L, c.message) : t(L, (['executed', 'partly_executed', 'expired', 'failed'].includes(c.status) ? c.status : 'cancelled') as Word);
  return (
    <>
      {c.transcript && <p dir="auto" className={bubble(true)}>{c.transcript}</p>}
      <div className={cx(bubble(false, true), 'w-full')}>
        <Answers c={c} L={L} />
        {c.status !== 'answered' && !isBusy(c) && (
          <p className="flex items-center gap-3 font-semibold"><span className={cx('grid size-6 shrink-0 place-items-center rounded-full ring-1 ring-ink', good ? 'bg-ink text-white' : 'bg-white')}>{good ? <Check className="size-3.5" strokeWidth={3} aria-hidden /> : <X className="size-3.5" strokeWidth={3} aria-hidden />}</span>{status}</p>
        )}
        {c.models && (
          <details className="text-xs text-ink-2">
            <summary>{t(L, 'details')}</summary>
            {/* The stages of the pipeline, to check or demonstrate how the command was understood. */}
            <div dir="ltr" className="num py-1 text-left leading-relaxed">
              English: {c.english}<br />Actions: {c.actions?.map((a) => a.type).join(', ') || 'none'}<br />
              {Object.entries(c.models).map(([stage, model]) => <span key={stage}>{stage}: {model}, {c.timingsMs?.[stage]} ms<br /></span>)}
            </div>
          </details>
        )}
      </div>
    </>
  );
}
