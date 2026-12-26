'use client';
// Shop menu behind the round letter in the navbar: language, old commands, sign out.
import { Check, LogOut } from 'lucide-react';
import { LANGS, LANG_NAME, t, type Lang } from '@/lib/i18n';
import { Popover, useToggle } from './ui';

const row = 'flex min-h-12 w-full items-center justify-between rounded-row px-4 text-start hover:bg-soft';
export function Menu({ L, name, onPick, onSignOut, onHistory }: { L: Lang; name?: string; onPick: (l: Lang) => void; onSignOut: () => void; onHistory?: () => void }) {
  const menu = useToggle();
  return (
    <>
      <button type="button" aria-label={t(L, onHistory ? 'profile' : 'menu')} aria-expanded={menu.open} onClick={menu.show} className="grid size-11 shrink-0 place-items-center rounded-full bg-avatar text-[17px] leading-none font-semibold">{[...(name ?? LANG_NAME[L])][0]}</button>
      <Popover open={menu.open} onClose={menu.hide} label={t(L, 'profile')} className="w-70">
        <div dir="rtl">
          {LANGS.map((l) => <button key={l} type="button" lang={l} onClick={() => { menu.hide(); onPick(l); }} className={row}>{LANG_NAME[l]}{l === L && <Check className="size-5" aria-hidden />}</button>)}
          <div className="my-2 border-t border-line" />
          {onHistory && <button type="button" onClick={() => { menu.hide(); onHistory(); }} className={row}>{t(L, 'history')}</button>}
          <button type="button" onClick={onSignOut} className={row}>{t(L, 'signOut')}<LogOut className="size-5" strokeWidth={1.6} aria-hidden /></button>
        </div>
      </Popover>
    </>
  );
}
