'use client';
import { useState } from 'react';
import { Main, useShell } from '@/components/OwnerShell';
import { Card, Loaded, Money, ProductImage, SearchBox, Tabs } from '@/components/ui';
import { t, unit } from '@/lib/i18n';
import { CATEGORIES, contains, useProducts } from '@/lib/shop';

export default function SalePage() {
  const { L } = useShell();
  const [q, setQ] = useState(''), [tab, setTab] = useState<string>('all');
  const products = useProducts();
  return (
    <Main example="exampleSale">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[28px] font-semibold">{t(L, 'newSale')}</h1>
        <SearchBox L={L} value={q} onChange={setQ} label="searchItem" className="w-80 max-w-full" />
      </div>
      <Loaded L={L} query={products} empty={(d) => !d.items.length && t(L, 'noItems')}>
        {({ items }) => {
          const tabs = [{ key: 'all', label: t(L, 'all') }, ...CATEGORIES.filter((c) => items.some((p) => p.category === c)).map((c) => ({ key: c as string, label: t(L, c) }))];
          const shown = items.filter((p) => (q.trim() ? contains(p.name, q) : tab === 'all' || p.category === tab));
          return (
            <>
              <Tabs tabs={tabs} value={tab} onChange={setTab} />
              {!shown.length && <p className="py-10 text-center text-ink-2">{t(L, 'notFound')}</p>}
              <div className="grid grid-cols-[repeat(auto-fill,minmax(172px,1fr))] gap-3.5">
                {shown.map((p) => (
                  <Card as="div" key={p._id} className="flex flex-col items-center !rounded-tile px-2.5 pt-3.5 pb-2.5 text-center">
                    <ProductImage image={p.image} name={p.name} size={84} />
                    <span className="mt-2 font-semibold">{p.name}</span>
                    {p.price != null && <span className="flex items-baseline gap-1 text-[13px] text-ink-2"><Money value={p.price} size={14} /> / {unit(p.unit)}</span>}
                  </Card>
                ))}
              </div>
            </>
          );
        }}
      </Loaded>
    </Main>
  );
}
