'use client';
// The small parts every screen is built from. Colours, corners and shadows come from globals.css.
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2, Mic, Minus, Plus, Search, Square, type LucideIcon } from 'lucide-react';
import { API_URL } from '@/lib/api';
import { LANG_NAME, num, say, t, type Lang, type Word } from '@/lib/i18n';
import { useDictation } from '@/lib/dictation';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

// ---- buttons
const HEIGHT = { 44: 'min-h-11 text-[15px]', 48: 'min-h-12 text-[15px]', 52: 'min-h-13 text-[16px]', 58: 'min-h-14.5 text-[17px]', 62: 'min-h-15.5 text-[18px]' };
const LOOK = { main: 'bg-ink text-white', soft: 'bg-soft', white: 'bg-white shadow-card', plain: '', dark: 'bg-[#2c2c31] text-white' };
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { look?: keyof typeof LOOK; size?: keyof typeof HEIGHT };
export function Button({ look = 'main', size = 48, className, ...rest }: ButtonProps) {
  return <button type="button" {...rest} className={cx('flex items-center justify-center gap-2 rounded-full px-5 font-semibold', HEIGHT[size], LOOK[look], className)} />;
}
const ROUND = { 44: 'size-11', 48: 'size-12', 52: 'size-13', 64: 'size-16' };
/** A round button with only an icon, so it always has a label for screen readers. */
export function IconButton({ label, icon: Icon, look = 'soft', size = 44, className, ...rest }: Omit<ButtonProps, 'size'> & { label: string; icon: LucideIcon; size?: keyof typeof ROUND }) {
  return <button type="button" aria-label={label} title={label} {...rest} className={cx('grid shrink-0 place-items-center rounded-full', ROUND[size], LOOK[look], className)}><Icon className={size === 64 ? 'size-7' : 'size-5'} strokeWidth={1.6} aria-hidden /></button>;
}
export function Stepper({ name, value, onMore, onLess, L }: { name: string; value: ReactNode; onMore: () => void; onLess: () => void; L: Lang }) {
  return (
    <span className="flex items-center rounded-full bg-soft">
      <button type="button" aria-label={`${name}: ${t(L, 'more')}`} onClick={onMore} className="grid size-11 place-items-center rounded-full"><Plus className="size-4.5" strokeWidth={1.6} aria-hidden /></button>
      <span className="num min-w-3.5 text-center text-[15px] font-semibold">{value}</span>
      <button type="button" aria-label={`${name}: ${t(L, 'less')}`} onClick={onLess} className="grid size-11 place-items-center rounded-full"><Minus className="size-4.5" strokeWidth={1.6} aria-hidden /></button>
    </span>
  );
}

// ---- surfaces
export const Card = ({ as: Tag = 'section', className, children, ...rest }: { as?: 'section' | 'aside' | 'div' | 'article'; className?: string; children: ReactNode; 'aria-label'?: string }) =>
  <Tag {...rest} className={cx('min-w-0 rounded-card bg-white shadow-card', className)}>{children}</Tag>;

export const Avatar = ({ name, size = 46, dark }: { name: string; size?: 44 | 46 | 60; dark?: boolean }) =>
  <span aria-hidden className={cx('grid shrink-0 place-items-center rounded-full leading-none font-semibold', dark ? 'bg-ink text-white' : 'bg-avatar')} style={{ width: size, height: size, fontSize: size === 60 ? 23 : 17 }}>{[...name.trim()][0] ?? '؟'}</span>;

/** The picture of an item. An item without a picture shows the first letter of its name. */
export function ProductImage({ image, name, size, faded }: { image?: string | null; name: string; size: number; faded?: boolean }) {
  const box = { width: size, height: size };
  if (!image) return <span aria-hidden className="grid shrink-0 place-items-center rounded-full bg-soft leading-none font-semibold text-ink-2" style={{ ...box, fontSize: size * 0.42 }}>{[...name.trim()][0]}</span>;
  // eslint-disable-next-line @next/next/no-img-element -- small ready-made pictures, nothing for Next to optimise
  return <img alt="" src={image.includes('/') ? `${API_URL}/api/v1/photos/${image}` : `/products/${image}.webp`} width={size} height={size} style={box} className={cx('shrink-0', image.includes('/') ? 'rounded-xl object-cover' : 'object-contain', faded && 'opacity-55')} />;
}

// ---- money
/** An amount with a small grey "Rs". `size` is the height of the digits in pixels. */
export function Money({ value, size = 20, tone, hidden }: { value: number | null | undefined; size?: number; tone?: 'got' | 'owed'; hidden?: boolean }) {
  return (
    <span dir="ltr" className={cx('num inline-flex items-baseline font-semibold', tone === 'got' && 'text-got', tone === 'owed' && 'text-owed')} style={{ gap: Math.max(3, size * 0.14) }}>
      <span className="font-medium text-ink-2" style={{ fontSize: Math.max(14, size * 0.34), lineHeight: 1 }}>Rs</span>
      <span style={{ fontSize: size, lineHeight: 1.1, letterSpacing: '-0.02em' }}>{hidden ? '••••' : num(value ?? 0)}</span>
    </span>
  );
}

// ---- search and tabs
export function SearchBox({ L, value, onChange, label, look = 'white', className, autoFocus }: { L: Lang; value: string; onChange: (v: string) => void; label: Word; look?: 'white' | 'soft'; className?: string; autoFocus?: boolean }) {
  const speech = useDictation(L, onChange);
  return (
    <div className={cx('flex h-12 min-w-0 items-center gap-2.5 rounded-full ps-4.5 pe-0.5', look === 'white' ? 'bg-white' : 'bg-soft', className)}>
      <Search className="size-4.75 shrink-0 text-ink-2" strokeWidth={1.6} aria-hidden />
      <input type="search" value={value} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} aria-label={t(L, label)} maxLength={80} autoComplete="off"
        placeholder={speech.error ? say(L, speech.error) : speech.recording ? t(L, 'listening') : t(L, label)} className="h-11 min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink-2" />
      <button type="button" aria-label={t(L, speech.recording ? 'finish' : 'searchByVoice')} disabled={speech.busy} onClick={speech.toggle} className="grid size-11 shrink-0 place-items-center rounded-full">
        {speech.busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : speech.recording ? <Square className="size-4 fill-current" aria-hidden /> : <Mic className="size-5" strokeWidth={1.6} aria-hidden />}
      </button>
    </div>
  );
}
export function Tabs<K extends string>({ tabs, value, onChange }: { tabs: { key: K; label: ReactNode }[]; value: K; onChange: (k: K) => void }) {
  return (
    <div className="flex flex-wrap gap-x-6.5">
      {tabs.map(({ key, label }) => <button key={key} type="button" aria-pressed={key === value} onClick={() => onChange(key)} className={cx('min-h-11 text-[15px]', key === value ? 'font-semibold shadow-[inset_0_-2px_0_var(--color-ink)]' : 'text-ink-2')}>{label}</button>)}
    </div>
  );
}

// ---- the three states every list has
export const Loading = ({ className }: { className?: string }) => <div role="status" aria-label="…" className={cx('grid flex-1 place-items-center p-10', className)}><Loader2 className="size-7 animate-spin text-ink-2" aria-hidden /></div>;
export const Empty = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cx('grid flex-1 place-items-center p-10 text-center text-ink-2', className)}>{children}</div>;
export const LoadFailed = ({ L, retry }: { L: Lang; retry: () => void }) => <div role="alert" className="flex flex-1 flex-col items-center justify-center gap-3 p-10"><p className="font-semibold">{t(L, 'loadFailed')}</p><Button look="soft" size={44} onClick={retry}>{t(L, 'tryAgain')}</Button></div>;
/** Shows the right state of a query, or its data. */
export function Loaded<T>({ L, query, empty, children }: { L: Lang; query: { data?: T; isError: boolean; refetch: () => unknown }; empty?: (data: T) => ReactNode | false; children: (data: T) => ReactNode }) {
  if (query.data === undefined) return query.isError ? <LoadFailed L={L} retry={() => void query.refetch()} /> : <Loading />;
  const nothing = empty?.(query.data);
  return <>{nothing ? <Empty>{nothing}</Empty> : children(query.data)}</>;
}

/** Shop picture and name, used on the screens before login. */
export const Brand = ({ children }: { children?: ReactNode }) => (
  <div className="flex flex-col items-center gap-1 text-center">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img alt="" src="/products/cart.webp" width={84} height={84} />
    {children}
  </div>
);

/** Before login: English instead of Urdu, or back. All six languages are offered after login. */
export const LanguageSwitch = ({ L, onPick }: { L: Lang; onPick: (l: Lang) => void }) => {
  const other = L === 'en' ? 'ur' : 'en';
  return <button type="button" lang={other} onClick={() => onPick(other)} className="min-h-11 self-center px-5 text-ink-2">{LANG_NAME[other]}</button>;
};

/** Keyboard behaviour of every dialog: focus goes in when it opens and back when it closes, and Escape closes it. */
export function useDialog(open: boolean, onClose: () => void) {
  const box = useRef<HTMLDivElement>(null), close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    if (!box.current?.contains(before)) box.current?.focus();   // a field with autoFocus keeps it
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); before?.focus(); };
  }, [open]);
  return box;
}

/** A small dialog that closes with Escape or a click outside it. */
export function Popover({ open, onClose, className, children, label, middle }: { open: boolean; onClose: () => void; className?: string; middle?: boolean; children: ReactNode; label: string }) {
  const box = useDialog(open, onClose);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-30" onClick={onClose}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} onClick={(e) => e.stopPropagation()} className={cx('absolute flex', middle ? 'top-1/2 left-1/2 -translate-1/2' : 'top-20 end-6', 'max-h-[80dvh] w-95 max-w-[calc(100vw-3rem)] flex-col overflow-y-auto rounded-card bg-white p-4 shadow-dialog outline-none', className)}>{children}</div>
    </div>
  );
}
export const useToggle = () => { const [open, set] = useState(false); return { open, show: () => set(true), hide: () => set(false) }; };
