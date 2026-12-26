'use client';
// Selling at the counter: tap or say the items, then "cash" or "to khata".
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { BillPanel, useBill } from '@/components/BillPanel';
import { Main, useShell } from '@/components/OwnerShell';
import { Button, Loaded, Money, Popover, ProductImage, SearchBox, Tabs, cx, useToggle } from '@/components/ui';
import { api } from '@/lib/api';
import { num, t, unit } from '@/lib/i18n';
import { CATEGORIES, contains, useProducts, type Product } from '@/lib/shop';

type Priced = { name: string; productId?: string };   // an item that needs a price before it can go on the bill

export default function SalePage() {
  const { L } = useShell();
  const [q, setQ] = useState(''), [tab, setTab] = useState<string>('best');
  const [priced, setPriced] = useState<Priced | null>(null);
  const products = useProducts();
  const best = useQuery({ queryKey: ['best'], queryFn: () => api<{ items: string[] }>('/products/best') });
  const store = useBill();
  const onBill = new Map(store.bill?.lines.map((l) => [l.productId, l.qty]));
  const add = (p: Product) => (p.price == null ? setPriced({ name: p.name, productId: p._id }) : store.send({ path: '/lines', json: { productId: p._id } }));
  return (
    <>
      <Main example="exampleSale">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[28px] font-semibold">{t(L, 'newSale')}</h1>
          <SearchBox L={L} value={q} onChange={setQ} label="searchItem" className="w-80 max-w-full" />
        </div>
        <Loaded L={L} query={products}>
          {({ items }) => {
            const rank = new Map(best.data?.items.map((id, i) => [id, i]));
            const sorted = [...items].sort((a, b) => (rank.get(a._id) ?? 999) - (rank.get(b._id) ?? 999));
            const tabs = [{ key: 'best', label: t(L, 'topSelling') }, ...CATEGORIES.filter((c) => items.some((p) => p.category === c)).map((c) => ({ key: c as string, label: t(L, c) }))];
            // Best sellers first; a new shop has none yet, so its other items fill the first page.
            const shown = q.trim() ? items.filter((p) => contains(p.name, q)) : tab === 'best' ? sorted.slice(0, Math.max(15, rank.size)) : items.filter((p) => p.category === tab);
            return (
              <>
                {items.length > 0 && <Tabs tabs={tabs} value={tab} onChange={setTab} />}
                {!shown.length && <p className="pt-10 text-center text-ink-2">{t(L, items.length ? 'notFound' : 'noItems')}</p>}
                <div className="grid grid-cols-[repeat(auto-fill,minmax(172px,1fr))] gap-3.5">
                  {shown.map((p) => {
                    const qty = onBill.get(p._id);
                    return (
                      <button key={p._id} type="button" onClick={() => add(p)} className={cx('relative flex flex-col items-center rounded-tile bg-white px-2.5 pt-3.5 pb-2.5 text-center shadow-card', !!qty && 'ring-2 ring-ink')}>
                        {qty && <span className="num absolute top-2.5 left-2.5 grid h-7 min-w-7 place-items-center rounded-full bg-ink px-1.5 text-sm font-semibold text-white">{num(qty)}</span>}
                        <ProductImage image={p.image} name={p.name} size={84} faded={p.stockQty === 0} />
                        <span className="mt-2 font-semibold">{p.name}</span>
                        <span className="flex items-baseline gap-1 text-[13px] text-ink-2">{p.price != null ? <><Money value={p.price} size={14} /> / {unit(p.unit)}</> : t(L, 'noPrice')}</span>
                      </button>
                    );
                  })}
                  <button type="button" onClick={() => setPriced({ name: q.trim() })} className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-tile bg-soft px-2.5 text-center font-semibold">
                    <Plus className="size-7" strokeWidth={1.6} aria-hidden />{t(L, 'unlisted')}
                  </button>
                </div>
              </>
            );
          }}
        </Loaded>
      </Main>
      <BillPanel store={store} />
      {priced && <PriceForm item={priced} onClose={() => setPriced(null)} onAdd={(json) => { store.send({ path: '/lines', json }); setPriced(null); }} />}
    </>
  );
}

/** An item that is not in the list (name and price), or a listed one whose price is not known (only the price). */
function PriceForm({ item, onClose, onAdd }: { item: Priced; onClose: () => void; onAdd: (line: object) => void }) {
  const { L } = useShell();
  const [name, setName] = useState(item.name), [price, setPrice] = useState('');
  return (
    <Popover open onClose={onClose} label={t(L, 'unlisted')} className="!left-1/2 -translate-x-1/2">
      <form dir="rtl" className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); onAdd(item.productId ? { productId: item.productId, unitPrice: Number(price) } : { name: name.trim(), unitPrice: Number(price) }); }}>
        <h2 className="text-xl font-semibold">{item.productId ? item.name : t(L, 'unlisted')}</h2>
        {!item.productId && <SearchBox L={L} value={name} onChange={setName} label="name" look="soft" autoFocus />}
        <input value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))} inputMode="numeric" autoComplete="off" autoFocus={!!item.productId} placeholder={t(L, 'price')} aria-label={t(L, 'price')} className="num h-12 rounded-full bg-soft px-5" />
        <Button type="submit" size={52} disabled={!price || (!item.productId && !name.trim())}>{t(L, 'putOnBill')}</Button>
      </form>
    </Popover>
  );
}
