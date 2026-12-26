'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Bell, Search } from 'lucide-react';
import { api } from '@/lib/api';
import { num, t, unit, type Lang, type Word } from '@/lib/i18n';
import type { Order } from '@/lib/orders';
import { lastLine, type Chat } from './chat';
import { Menu } from './Menu';
import { Avatar, Empty, IconButton, Loaded, Money, Popover, ProductImage, SearchBox, cx, useToggle } from './ui';

const SECTIONS: { path: string; word: Word }[] = [
  { path: '/owner/sale', word: 'sale' }, { path: '/owner/khata', word: 'khata' }, { path: '/owner/orders', word: 'orders' }, { path: '/owner/items', word: 'items' }, { path: '/owner/today', word: 'today' },
];

export function Navbar({ L, shopName, path, chats, orders, onPick, onSignOut, onHistory }: {
  L: Lang; shopName: string; path: string; chats: Chat[]; orders: Order[]; onPick: (l: Lang) => void; onSignOut: () => void; onHistory: () => void;
}) {
  const search = useToggle(), news = useToggle();
  const unread = chats.filter((c) => c.unread);
  const count: Record<string, number> = { '/owner/khata': unread.length, '/owner/orders': orders.length };
  return (
    <header dir="rtl" className="sticky top-0 z-20 flex min-h-19 flex-wrap items-center justify-between gap-x-5 gap-y-2.5 border-b border-line bg-white px-7 py-2.5">
      <div className="flex flex-[1_1_200px] items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt="" src="/products/cart.webp" width={38} height={38} />
        <span className="truncate text-[19px] font-bold">{shopName}</span>
      </div>
      <nav aria-label={t(L, 'sections')} className="flex flex-wrap gap-1 rounded-[26px] bg-soft p-1">
        {SECTIONS.map(({ path: to, word }) => (
          <Link key={to} href={to} aria-current={path === to ? 'page' : undefined} className={cx('flex min-h-11 min-w-21 items-center justify-center gap-2 rounded-[22px] px-5 text-base', path === to ? 'bg-ink font-semibold text-white' : 'font-medium')}>
            {t(L, word)}{!!count[to] && <span className={cx('num text-[13px] font-semibold', path === to ? 'text-pale' : 'text-ink-2')}>{count[to]}</span>}
          </Link>
        ))}
      </nav>
      <div className="flex flex-[1_1_200px] items-center justify-end gap-2.5">
        <IconButton icon={Search} label={t(L, 'search')} onClick={search.show} />
        <span className="relative"><IconButton icon={Bell} label={t(L, 'news')} onClick={news.show} />{unread.length + orders.length > 0 && <span aria-hidden className="absolute top-0.5 right-0.5 size-2.5 rounded-full border-2 border-white bg-ink" />}</span>
        <Menu L={L} name={shopName} onPick={onPick} onSignOut={onSignOut} onHistory={onHistory} />
      </div>
      <Popover open={search.open} onClose={search.hide} label={t(L, 'search')}><Find L={L} onClose={search.hide} /></Popover>
      <Popover open={news.open} onClose={news.hide} label={t(L, 'news')}>
        <h2 className="px-3 text-xl font-semibold">{t(L, 'news')}</h2>
        {orders.map((o) => <Link key={o.id} href={`/owner/orders?order=${o.id}`} onClick={news.hide} className={result}><Avatar name={o.customerName} size={44} /><span className="flex min-w-0 flex-1 flex-col"><b className="font-semibold">{o.customerName}</b><span className="text-[13px] text-ink-2">{t(L, 'newOrder')}</span></span><Money value={o.total} size={17} /></Link>)}
        {unread.map((c) => <Link key={c.id} href={`/owner/khata?customer=${c.id}`} onClick={news.hide} className={result}><Avatar name={c.name} size={44} /><span className="flex min-w-0 flex-1 flex-col"><b className="font-semibold">{c.name}</b><span className="truncate text-[13px] text-ink-2">{lastLine(c.last, L)}</span></span></Link>)}
        {!unread.length && !orders.length && <Empty>{t(L, 'nothingYet')}</Empty>}
      </Popover>
    </header>
  );
}

const result = 'flex min-h-16 items-center gap-3 rounded-row px-3 hover:bg-soft';
interface Found { customers: { id: string; name: string }[]; products: { id: string; name: string; unit: string; price: number | null; stockQty: number; image: string | null }[] }
/** Customers and items together. The server also matches by sound, so Ahmed finds احمد. */
function Find({ L, onClose }: { L: Lang; onClose: () => void }) {
  const [q, setQ] = useState('');
  const found = useQuery({ queryKey: ['search', q], queryFn: () => api<Found>(`/search?q=${encodeURIComponent(q.trim())}`), enabled: !!q.trim(), placeholderData: (old) => old });
  return (
    <div className="flex flex-col gap-2">
      <SearchBox L={L} value={q} onChange={setQ} label="searchAll" look="soft" autoFocus />
      {q.trim() && (
        <Loaded L={L} query={found} empty={(d) => !d.customers.length && !d.products.length && t(L, 'notFound')}>
          {(d) => (
            <>
              {d.customers.map((c) => <Link key={c.id} href={`/owner/khata?customer=${c.id}`} onClick={onClose} className={result}><Avatar name={c.name} size={44} /><b className="font-semibold">{c.name}</b></Link>)}
              {d.products.map((p) => (
                <Link key={p.id} href={`/owner/items?q=${encodeURIComponent(p.name)}`} onClick={onClose} className={result}>
                  <ProductImage image={p.image} name={p.name} size={44} /><span className="flex flex-1 flex-col"><b className="font-semibold">{p.name}</b><span className="text-[13px] text-ink-2"><span className="num">{num(p.stockQty)}</span> {unit(p.unit)}</span></span>
                  {p.price != null && <Money value={p.price} size={17} />}
                </Link>
              ))}
            </>
          )}
        </Loaded>
      )}
    </div>
  );
}
