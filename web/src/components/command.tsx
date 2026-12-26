'use client';
// Everything about one voice command: the sheet that listens, asks and confirms, and the way a
// finished command looks in the assistant chat.
import { useEffect, useState } from 'react';
import { Check, ChevronLeft, Loader2, Mic, Plus, Square, X } from 'lucide-react';
import { actionAsk, num, say, t, unit, type Lang, type Word } from '@/lib/i18n';
import { bubble } from './chat';
import { Button, IconButton, Money, cx, useDialog } from './ui';

interface Said { code: string; vars?: Record<string, unknown> }
export interface Command {
  id: string; status: string; transcript: string | null; english: string | null; actions: any[] | null; notes: Said[]; answer: { type: string; data: any }[] | null;
  results: { type: string; ok: boolean; ref?: any; error?: { code: string } }[] | null; clarification: { question: Said; missing?: string[]; options?: string[] } | null;
  choice: { options: { id: string; label: string; detail?: string }[]; allowNew: boolean; question: Said } | null;
  message: Said | null; expiresAt: string | null; createdAt: string; updatedAt: string; models: Record<string, string> | null; timingsMs: Record<string, number> | null;
}
/** Grey rows of "label ... value". */
const Rows = ({ rows }: { rows: [label: React.ReactNode, value: React.ReactNode][] }) => (
  <dl className="flex w-full flex-col gap-2">
    {rows.map(([label, value], i) => <div key={i} className="flex min-h-14.5 items-center gap-3.5 rounded-row bg-soft px-5"><dt className="w-14 shrink-0 text-sm text-ink-2">{label}</dt><dd className="flex-1 text-[17px] font-semibold">{value}</dd></div>)}
  </dl>
);
/** Minutes and seconds left until a time. */
function Countdown({ until }: { until: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  const s = Math.max(0, Math.round((new Date(until).getTime() - now) / 1000));
  return <span className="num text-sm text-ink-2">{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span>;
}
export const isBusy = (c: Command | null) => !!c && ['received', 'processing', 'executing'].includes(c.status);

/** What an action will do, as rows of label and value. */
function actionRows(a: any, L: Lang): [string, React.ReactNode][] {
  const p = a.params ?? {}, rows: [string, React.ReactNode][] = [];
  const add = (w: Word, v: React.ReactNode) => { if (v !== null && v !== undefined && v !== '') rows.push([t(L, w), v]); };
  add('customer', a.customer?.name);
  if (p.newName) add('name', p.newName);
  add('phone', p.phone && <span className="num">{p.phone.replace(/^\+92/, '0')}</span>);
  for (const it of a.items ?? []) add('item', <>{it.name} <span className="num">× {num(it.qty)}</span></>);
  add('item', a.product?.name);
  if (p.qty != null) add('qty', <><span className="num">{num(p.qty)}</span> {unit(a.product?.unit)}</>);
  if (a.type !== 'invoice.create') add('price', (p.price ?? p.unitPrice) != null && <span className="num">{num(p.price ?? p.unitPrice)} Rs</span>);
  add('message', p.text);
  return rows.filter(([, v]) => v !== false);
}

export function VoiceSheet({ L, recording, sending, cmd, error, acting, onStop, onAgain, onAnswer, onType, onClose, onAct }: {
  L: Lang; recording: boolean; sending: boolean; cmd: Command | null; error: Said | null; acting: boolean;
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
  if (recording) {
    body = (
      <>
        <h3 className="text-center text-lg font-semibold text-ink-2">{t(L, 'listening')}</h3>
        <div aria-hidden className="flex h-22 items-center justify-center gap-1.5">{Array.from({ length: 25 }, (_, i) => <span key={i} className="bar w-1 rounded-full bg-ink" style={{ height: `${20 + 60 * Math.abs(Math.sin(i * 1.7))}px`, animationDelay: `${(i % 7) * 0.13}s` }} />)}</div>
        <button type="button" aria-label={t(L, 'finish')} onClick={onStop} className="grid size-20 place-items-center self-center rounded-full bg-ink text-white"><Square className="size-7 fill-current" aria-hidden /></button>
        {closeButton}
      </>
    );
  } else if (error || s === 'rejected' || s === 'failed' || s === 'needs_repeat' || s === 'expired') {
    body = (
      <>
        <h3 role="alert" className="text-center text-2xl font-bold">{say(L, error ?? cmd?.message ?? { code: 'CONFIRMATION_EXPIRED' })}</h3>
        {cmd?.transcript && !error && <p dir="auto" className="text-center text-ink-2">”{cmd.transcript}“</p>}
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
        <p dir="auto" className="text-center text-ink-2">”{cmd.transcript}“</p>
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
              <span className="flex flex-1 flex-col"><span className="text-lg font-semibold">{o.label}</span><span className="num self-start text-sm text-ink-2">{o.detail?.replace('owes ', '')}</span></span><ChevronLeft aria-hidden />
            </button>
          ))}
          {cmd.choice!.allowNew && <button type="button" disabled={acting} onClick={() => onAct('choose', 'new')} className="flex min-h-18 w-full items-center gap-4 px-5 text-lg font-medium"><span className="grid w-12 place-items-center"><Plus aria-hidden /></span>{t(L, 'addNew')}</button>}
        </div>
        {closeButton}
      </>
    );
  } else if (s === 'answered') {
    body = <><p dir="auto" className="text-center text-ink-2">”{cmd.transcript}“</p><Answers c={cmd} L={L} /><Button look="soft" size={52} onClick={onClose}>{t(L, 'close')}</Button></>;
  } else {   // awaiting_confirmation
    const changes = cmd.actions!.filter((a) => a.kind === 'change');
    body = (
      <>
        {changes.map((a, i) => (
          <div key={i} className="flex flex-col gap-3">
            <div className="flex items-center justify-between"><h3 className="text-xl font-bold">{actionAsk(a.type, L)}</h3>{i === 0 && cmd.expiresAt && <Countdown until={cmd.expiresAt} />}</div>
            {(a.total ?? a.params.amount) != null && <div className="text-center"><Money value={a.total ?? a.params.amount} size={changes.length > 1 ? 40 : 76} /></div>}
            <Rows rows={actionRows(a, L)} />
          </div>
        ))}
        {cmd.notes.map((n) => <p key={n.code} className="text-center text-sm text-ink-2">{say(L, n)}</p>)}
        {cmd.transcript && <p dir="auto" className="text-center text-sm text-ink-2">”{cmd.transcript}“</p>}
        <Button size={62} disabled={acting} onClick={() => onAct('confirm')}><Check className="size-6" aria-hidden />{t(L, 'yes')}</Button>
        <div className="grid grid-cols-2 gap-3"><Button look="soft" disabled={acting} onClick={onAgain}>{t(L, 'again')}</Button><Button look="soft" disabled={acting} onClick={onClose}>{t(L, 'no')}</Button></div>
      </>
    );
  }
  return (
    <div dir="rtl" className="fixed inset-0 z-40 grid place-items-center bg-page/72 p-5 backdrop-blur-lg">
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t(L, 'press')} className="flex max-h-[calc(100dvh-2.5rem)] w-full max-w-130 flex-col gap-4 overflow-y-auto rounded-[36px] bg-white px-8 pt-9 pb-7 shadow-dialog outline-none">{body}</div>
    </div>
  );
}

/** An answer to a question, as rows. The numbers come from MongoDB, never from the AI. */
function answerRows(type: string, d: any, L: Lang): [string, React.ReactNode][] {
  const money = (n: number) => <span className="num">{num(n)}</span>;
  const list = Array.isArray(d) ? d : [];
  switch (type) {
    case 'report.pending_dues': return [...d.customers.map((c: any) => [c.customerName, money(c.due)]), [t(L, 'total'), money(d.totalDue)]];
    case 'report.best_customer': return d.customers.map((c: any) => [c.customerName, money(c.spent)]);
    case 'report.daily_sales': return [[t(L, 'salesToday'), money(d.salesTotal)], [t(L, 'bills'), money(d.invoiceCount)], [t(L, 'received'), money(d.paymentsReceived)]];
    case 'report.daily_summary': return [[t(L, 'salesToday'), money(d.salesTotal)], [t(L, 'received'), money(d.paymentsReceived)], [t(L, 'dues'), money(d.pendingDuesTotal)], [t(L, 'newCustomers'), money(d.newCustomers)], [t(L, 'lowStock'), d.lowStockItems.join('، ') || money(0)]];
    case 'report.inventory': return d.items.map((p: any) => [p.name, <>{money(p.stockQty)} {unit(p.unit)}</>]);
    case 'product.search': return list.map((p) => [p.name, <>{money(p.stockQty)} {unit(p.unit)}</>]);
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
