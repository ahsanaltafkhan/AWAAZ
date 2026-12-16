'use client';
// Design-system primitives (docs/design/DESIGN_SYSTEM.md). Every screen is built from these.
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Card({ children, className, tone = 'white' }: { children: ReactNode; className?: string; tone?: 'white' | 'frame' | 'accent' | 'ink' }) {
  const tones = { white: 'bg-surface shadow-[var(--shadow-card)]', frame: 'bg-frame', accent: 'bg-accent text-ink', ink: 'bg-ink text-white' };
  return <section className={cx('rounded-[var(--radius-card)] p-5', tones[tone], className)}>{children}</section>;
}

type BtnTone = 'ink' | 'outline' | 'ghost' | 'accent' | 'danger';
export function Button({ tone = 'ink', loading, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: BtnTone; loading?: boolean }) {
  const tones: Record<BtnTone, string> = {
    ink: 'bg-ink text-white hover:bg-black',
    outline: 'bg-surface text-ink ring-1 ring-line hover:ring-ink-3',
    ghost: 'bg-transparent text-ink-2 hover:bg-frame',
    accent: 'bg-accent text-ink hover:brightness-95',
    danger: 'bg-danger text-white hover:brightness-95',
  };
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={cx('inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-6 text-base font-medium transition disabled:opacity-50', tones[tone], className)}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function IconButton({ label, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button {...rest} aria-label={label} title={label}
      className={cx('grid size-11 place-items-center rounded-full bg-surface text-ink shadow-[var(--shadow-card)] transition hover:bg-muted', className)}>
      {children}
    </button>
  );
}

export function Pill({ children, tone = 'muted', className }: { children: ReactNode; tone?: 'muted' | 'accent' | 'ink' | 'success' | 'warning' | 'danger'; className?: string }) {
  const tones = {
    muted: 'bg-frame text-ink-2', accent: 'bg-accent-soft text-ink', ink: 'bg-ink text-white',
    success: 'bg-success-soft text-success', warning: 'bg-warning-soft text-warning', danger: 'bg-danger-soft text-danger',
  };
  return <span className={cx('inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium', tones[tone], className)}>{children}</span>;
}

/** Big thin numeral with a small grey unit beside it (the reference's "12 days in a row" style). */
export function BigNumber({ value, unit, className }: { value: ReactNode; unit?: ReactNode; className?: string }) {
  return (
    <span className={cx('num inline-flex items-baseline gap-2', className)}>
      <span className="text-4xl font-light tracking-tight sm:text-5xl">{value}</span>
      {unit && <span className="text-sm text-ink-3">{unit}</span>}
    </span>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('size-5 animate-spin text-ink-3', className)} aria-hidden />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('animate-pulse rounded-2xl bg-frame', className)} aria-hidden />;
}

export function EmptyState({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <div className="flex flex-col items-center gap-3 py-10 text-ink-3">
      <div className="grid size-14 place-items-center rounded-full bg-frame">{icon}</div>
      <p>{text}</p>
    </div>
  );
}

export function ErrorNote({ text, onRetry, retryLabel }: { text: string; onRetry?: () => void; retryLabel?: string }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-3 rounded-2xl bg-danger-soft px-4 py-3 text-danger">
      <span>{text}</span>
      {onRetry && <button className="font-medium underline" onClick={onRetry}>{retryLabel ?? 'Retry'}</button>}
    </div>
  );
}

export function StatusBadge({ status, labels }: { status: 'paid' | 'partly_paid' | 'unpaid'; labels: { paid: string; partly: string; unpaid: string } }) {
  if (status === 'paid') return <Pill tone="success">{labels.paid}</Pill>;
  if (status === 'partly_paid') return <Pill tone="warning">{labels.partly}</Pill>;
  return <Pill tone="danger">{labels.unpaid}</Pill>;
}
