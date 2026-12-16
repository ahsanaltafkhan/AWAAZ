'use client';
// What the owner sees after speaking: transcript, a short summary of each action with icons and
// numbers, and Confirm / Cancel. Nothing changes in the books until Confirm is pressed.
import { useEffect, useState } from 'react';
import { AlertTriangle, Banknote, Check, CheckCircle2, CircleHelp, Clock, Package, Receipt, UserRound, X, XCircle } from 'lucide-react';
import { actionName, rs, t, type UiLang } from '@/lib/i18n';
import { Button, Card, Pill, cx } from './ui';

export interface Command {
  id: string; status: string; language: string; transcript: string | null; transcriptDisplay: string | null; english: string | null;
  sttConfidence: number | null; actions: any[] | null; notes: { code: string; text: string }[]; answer: any[] | null; results: any[] | null;
  clarification: { question: { text: string }; missing: string[] } | null;
  choice: { query: string; entity: string; options: { id: string; label: string; detail?: string }[]; allowNew: boolean; question: { text: string } } | null;
  message: { code: string; text: string } | null; expiresAt: string | null; createdAt: string;
}

const PROGRESS = ['received', 'transcribing', 'interpreting', 'queued', 'processing'];
export const isBusy = (s: string) => PROGRESS.includes(s);

export function statusPill(status: string, L: UiLang) {
  switch (status) {
    case 'executed': return <Pill tone="success"><CheckCircle2 className="size-4" aria-hidden />{t(L, 'done')}</Pill>;
    case 'partly_executed': return <Pill tone="warning">{t(L, 'partly')}</Pill>;
    case 'answered': return <Pill tone="ink">{t(L, 'answered')}</Pill>;
    case 'awaiting_confirmation': return <Pill tone="accent"><Clock className="size-4" aria-hidden />{t(L, 'awaiting')}</Pill>;
    case 'needs_clarification': case 'needs_choice': return <Pill tone="accent"><CircleHelp className="size-4" aria-hidden />{t(L, 'question')}</Pill>;
    case 'cancelled': return <Pill>{t(L, 'cancelled')}</Pill>;
    case 'expired': return <Pill>{t(L, 'expired')}</Pill>;
    case 'needs_repeat': return <Pill tone="warning"><AlertTriangle className="size-4" aria-hidden />{t(L, 'tryAgain')}</Pill>;
    case 'rejected': return <Pill tone="danger">{t(L, 'rejected')}</Pill>;
    case 'failed': return <Pill tone="danger"><XCircle className="size-4" aria-hidden />{t(L, 'failed')}</Pill>;
    default: return <Pill tone="accent">{t(L, 'understanding')}</Pill>;
  }
}

function iconFor(type: string) {
  if (type.startsWith('invoice')) return Receipt;
  if (type.startsWith('payment')) return Banknote;
  if (type.startsWith('customer') || type.startsWith('supplier') || type.startsWith('reminder')) return UserRound;
  return Package;
}

/** One action, as rows of icon + number. */
function ActionRow({ a, L }: { a: any; L: UiLang }) {
  const Icon = iconFor(a.type);
  const p = a.params ?? {};
  const who = a.customer?.name ?? a.supplier?.name ?? p.customerName ?? p.supplierName ?? p.name;
  const amount = a.total ?? p.amount ?? p.price ?? p.newPrice ?? null;
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-muted p-4">
      <div className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-full bg-ink text-white"><Icon className="size-5" aria-hidden /></span>
        <span className="text-xl font-semibold">{actionName(a.type, L)}</span>
        {amount != null && <span className="num ms-auto text-2xl font-light">{rs(amount)}</span>}
      </div>
      {who && (
        <div className="flex items-center gap-2 text-lg">
          <UserRound className="size-4 text-ink-3" aria-hidden />{who}
          {a.customer?.isNew && <Pill tone="accent">{t(L, 'addNew')}</Pill>}
          {a.customer?.due ? <span className="num ms-auto text-sm text-ink-3">{t(L, 'dues')} {rs(a.customer.due)}</span> : null}
        </div>
      )}
      {a.product && !a.items && (
        <div className="flex items-center gap-2 text-lg">
          <Package className="size-4 text-ink-3" aria-hidden />{a.product.name}
          {p.qty != null && <span className="num ms-auto">× {p.qty} {a.product.unit ?? ''}</span>}
        </div>
      )}
      {Array.isArray(a.items) && a.items.length > 0 && (
        <ul className="flex flex-col divide-y divide-line">
          {a.items.map((it: any, i: number) => (
            <li key={i} className="flex items-center gap-2 py-2">
              <Package className="size-4 text-ink-3" aria-hidden /><span>{it.name}</span>
              <span className="num ms-auto text-ink-2">{it.qty} × {rs(it.unitPrice ?? it.unitCost)}</span>
              <span className="num w-24 text-end font-medium">{rs(it.lineTotal)}</span>
            </li>
          ))}
        </ul>
      )}
      {a.invoice && <div className="num text-sm text-ink-3">#{a.invoice.number} · {t(L, 'balance')} {rs(a.invoice.balance)}</div>}
    </div>
  );
}

/** Read-only answers (questions about the business), shown as numbers and short lists. */
function Answer({ ans, L }: { ans: any; L: UiLang }) {
  const d = ans.data;
  const rows: [string, number][] = [];
  const list: { label: string; value?: number | string }[] = [];
  if (d && typeof d === 'object' && !Array.isArray(d)) {
    for (const [k, v] of Object.entries(d)) if (typeof v === 'number') rows.push([k, v]);
    const arr = (d.customers ?? d.items ?? d.lines) as any[] | undefined;
    arr?.slice(0, 6).forEach((x) => list.push({ label: x.customerName ?? x.name ?? x.number, value: x.due ?? x.spent ?? x.stockQty ?? x.total }));
  } else if (Array.isArray(d)) {
    d.slice(0, 6).forEach((x: any) => list.push({ label: x.number ? `#${x.number} ${x.customerName ?? x.customer?.name ?? ''}` : (x.name ?? x.customerName), value: x.balance ?? x.total ?? x.stockQty ?? x.due }));
  }
  const money = (k: string) => /total|due|received|sales|value|spent|amount|expense|purchase|profit/i.test(k);
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-muted p-4">
      <div className="flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-full bg-accent"><CircleHelp className="size-5" aria-hidden /></span>
        <span className="text-xl font-semibold">{actionName(ans.type, L)}</span>
      </div>
      {rows.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {rows.slice(0, 6).map(([k, v]) => (
            <div key={k} className="rounded-xl bg-surface p-3">
              <div className="num text-2xl font-light">{money(k) ? rs(v) : v}</div>
              <div className="num text-xs text-ink-3">{k.replace(/([A-Z])/g, ' $1').toLowerCase()}</div>
            </div>
          ))}
        </div>
      )}
      {list.length > 0 && (
        <ul className="flex flex-col divide-y divide-line">
          {list.map((x, i) => <li key={i} className="flex justify-between py-2"><span>{x.label}</span><span className="num">{typeof x.value === 'number' ? rs(x.value) : x.value}</span></li>)}
        </ul>
      )}
      {d == null || (Array.isArray(d) && d.length === 0) ? <p className="text-ink-3">{t(L, 'nothingYet')}</p> : null}
    </div>
  );
}

function Countdown({ until, L }: { until: string; L: UiLang }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  const s = Math.max(0, Math.round((new Date(until).getTime() - now) / 1000));
  return <span className="num text-sm text-ink-3">{t(L, 'expiresIn')} {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span>;
}

export function CommandCard({ cmd, L, onConfirm, onCancel, onChoose, onAgain, busy }: {
  cmd: Command; L: UiLang; busy?: boolean;
  onConfirm: () => void; onCancel: () => void; onChoose: (id: string) => void; onAgain: () => void;
}) {
  const s = cmd.status;
  return (
    <Card className={cx('flex flex-col gap-4 p-6', s === 'awaiting_confirmation' && 'ring-2 ring-accent')} >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-ink-3">{t(L, 'youSaid')}</span>
        {statusPill(s, L)}
      </div>
      <p dir="auto" className="heading-script text-2xl leading-relaxed"><bdi>{cmd.transcriptDisplay ?? cmd.transcript ?? '…'}</bdi></p>
      {cmd.english && cmd.english !== cmd.transcript && <p dir="ltr" className="num text-sm text-ink-3">EN: {cmd.english}</p>}
      {cmd.sttConfidence != null && cmd.sttConfidence < 0.6 && (
        <div className="flex items-center gap-2 rounded-xl bg-warning-soft px-3 py-2 text-warning"><AlertTriangle className="size-4" aria-hidden />{t(L, 'tryAgain')}?</div>
      )}

      {isBusy(s) && <div className="flex flex-col gap-2" aria-live="polite"><div className="hatch h-16 rounded-2xl" /><span className="text-ink-3">{t(L, 'understanding')}</span></div>}

      {cmd.actions?.filter((a) => a.kind === 'change').map((a, i) => <ActionRow key={i} a={a} L={L} />)}
      {cmd.answer?.map((a, i) => <Answer key={i} ans={a} L={L} />)}
      {cmd.notes?.map((n, i) => <p key={i} dir="ltr" className="num text-sm text-ink-3">{n.text}</p>)}

      {s === 'needs_clarification' && cmd.clarification && (
        <div className="rounded-2xl bg-accent-soft p-4">
          <p dir="ltr" className="num text-lg">{cmd.clarification.question.text}</p>
        </div>
      )}
      {s === 'needs_choice' && cmd.choice && (
        <div className="flex flex-col gap-2">
          <p dir="ltr" className="num">{cmd.choice.question.text}</p>
          {cmd.choice.options.map((o) => (
            <button key={o.id} onClick={() => onChoose(o.id)} disabled={busy}
              className="flex items-center justify-between rounded-2xl bg-muted px-4 py-3 text-start hover:bg-frame">
              <span className="text-lg">{o.label}</span><span className="num text-sm text-ink-3">{o.detail}</span>
            </button>
          ))}
          {cmd.choice.allowNew && <Button tone="outline" onClick={() => onChoose('new')} disabled={busy}>{t(L, 'addNew')}</Button>}
        </div>
      )}
      {(s === 'rejected' || s === 'failed' || s === 'partly_executed' || s === 'needs_repeat') && cmd.message && <p dir="ltr" className="num text-danger">{cmd.message.text}</p>}
      {cmd.results?.filter((r) => !r.ok).map((r, i) => <p key={i} dir="ltr" className="num text-sm text-danger">{actionName(r.type, 'en')}: {r.error?.message ?? 'failed'}</p>)}

      {s === 'awaiting_confirmation' && (
        <div className="flex flex-col gap-3 pt-2">
          <div className="flex flex-wrap gap-3">
            <Button className="flex-1 text-lg" onClick={onConfirm} loading={busy}><Check className="size-5" aria-hidden />{t(L, 'confirm')}</Button>
            <Button className="flex-1 text-lg" tone="outline" onClick={onCancel} disabled={busy}><X className="size-5" aria-hidden />{t(L, 'cancel')}</Button>
          </div>
          {cmd.expiresAt && <Countdown until={cmd.expiresAt} L={L} />}
        </div>
      )}
      {(s === 'needs_clarification' || s === 'needs_choice') && (
        <div className="flex gap-3"><Button tone="accent" onClick={onAgain}>{t(L, 'answered')} 🎤</Button><Button tone="ghost" onClick={onCancel}>{t(L, 'cancel')}</Button></div>
      )}
    </Card>
  );
}
