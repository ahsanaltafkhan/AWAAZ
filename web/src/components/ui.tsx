'use client';
// The few shared pieces every screen is built from.
import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { AudioLines, Check, Globe, LogOut, Mic } from 'lucide-react';
import { LANGS, LANG_NAME, num, t, type Lang } from '@/lib/i18n';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Button({ soft, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { soft?: boolean }) {
  return <button type="button" {...rest} className={cx('flex min-h-14 items-center justify-center gap-3 rounded-full px-6 text-lg', soft ? 'bg-soft font-medium' : 'bg-ink font-semibold text-white', className)} />;
}

export function MicButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return <button type="button" aria-label={label} onClick={onClick} disabled={disabled} className="grid size-22 shrink-0 place-items-center rounded-full bg-ink text-white"><Mic className="size-9" strokeWidth={1.8} aria-hidden /></button>;
}

export const Money = ({ value, className }: { value?: number | null; className?: string }) => <span className={cx('num', className)}>{num(value)} <span className="text-[0.45em] font-medium">Rs</span></span>;

/** Grey box with "label ... value" lines. */
export const Rows = ({ rows }: { rows: [label: ReactNode, value: ReactNode][] }) => (
  <dl className="rounded-2xl bg-panel px-5">
    {rows.map(([label, value], i) => (
      <div key={i} className="flex min-h-14 items-center justify-between gap-4 border-t border-line first:border-0"><dt className="text-ink-2">{label}</dt><dd className="text-lg font-semibold">{value}</dd></div>
    ))}
  </dl>
);

export const Logo = ({ className }: { className?: string }) => <span className={cx('grid shrink-0 place-items-center bg-ink text-white', className)}><AudioLines className="size-1/2" aria-hidden /></span>;

/** Globe button: change language, sign out. */
export function Menu({ L, onPick, onSignOut }: { L: Lang; onPick: (l: Lang) => void; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button type="button" aria-label={t(L, 'menu')} aria-expanded={open} onClick={() => setOpen(!open)} className="grid size-11 place-items-center rounded-full bg-soft"><Globe className="size-5" aria-hidden /></button>
      {open && (
        <div className="absolute end-0 top-12 z-20 w-52 rounded-2xl border border-line bg-white p-2 shadow-lg">
          {LANGS.map((l) => (
            <button key={l} lang={l} type="button" onClick={() => { setOpen(false); onPick(l); }} className="flex w-full items-center justify-between rounded-xl px-4 py-1 hover:bg-panel">{LANG_NAME[l]}{l === L && <Check className="size-5" aria-hidden />}</button>
          ))}
          <button type="button" onClick={onSignOut} className="mt-1 flex w-full items-center justify-between border-t border-line px-4 pt-2 pb-1">{t(L, 'signOut')}<LogOut className="size-5" aria-hidden /></button>
        </div>
      )}
    </div>
  );
}

/** Minutes and seconds left until a time. */
export function Countdown({ until }: { until: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  const s = Math.max(0, Math.round((new Date(until).getTime() - now) / 1000));
  return <span className="num text-ink-2">{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span>;
}
