'use client';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Main, useShell } from '@/components/OwnerShell';
import { Card, Loaded, Money, ProductImage, SearchBox, Tabs } from '@/components/ui';
import { num, t, unit } from '@/lib/i18n';
import { contains, isLow, useProducts } from '@/lib/shop';

export default function ItemsPage() { return <Suspense><Items /></Suspense>; }

function Items() {
  const { L } = useShell();
  const asked = useSearchParams().get('q') ?? '';
  const [q, setQ] = useState(asked), [tab, setTab] = useState<'all' | 'low' | 'out'>('all');
  useEffect(() => { setQ(asked); setTab('all'); }, [asked]);   // opened again from the navbar search
  const products = useProducts();
  return (
    <Main example="exampleItems">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[28px] font-semibold">{t(L, 'items')}</h1>
        <SearchBox L={L} value={q} onChange={setQ} label="searchItem" className="w-75 max-w-full" />
      </div>
      <Loaded L={L} query={products} empty={(d) => !d.items.length && t(L, 'noItems')}>
        {({ items }) => {
          const groups = { all: items, low: items.filter(isLow), out: items.filter((p) => !p.stockQty) };
          const label = (word: 'all' | 'isLow' | 'finished', n: number) => <>{t(L, word)} <span className="num text-[13px]">{n}</span></>;
          const shown = groups[tab].filter((p) => !q.trim() || contains(p.name, q));
          return (
            <>
              <Tabs value={tab} onChange={setTab} tabs={[{ key: 'all', label: label('all', items.length) }, { key: 'low', label: label('isLow', groups.low.length) }, { key: 'out', label: label('finished', groups.out.length) }]} />
              <Card className="overflow-x-auto px-6 pt-0.5 pb-1.5">
                {!shown.length && <p className="py-10 text-center text-ink-2">{t(L, 'notFound')}</p>}
                <table className="w-full">
                  {!!shown.length && <thead className="text-start text-[13px] text-ink-2"><tr className="h-11">{(['item', 'price', 'inShop'] as const).map((w) => <th key={w} className="text-start font-normal">{t(L, w)}</th>)}<th><span className="sr-only">{t(L, 'stock')}</span></th></tr></thead>}
                  <tbody>
                    {shown.map((p) => (
                      <tr key={p._id} className="h-16.5 border-t border-line">
                        <td><span className="flex items-center gap-3.5"><ProductImage image={p.image} name={p.name} size={46} faded={!p.stockQty} /><b className="text-[17px] font-semibold">{p.name}</b></span></td>
                        <td>{p.price != null && <span className="flex items-baseline gap-1.5 text-sm text-ink-2"><span className="text-ink"><Money value={p.price} size={20} /></span> / {unit(p.unit)}</span>}</td>
                        <td><span className="num">{num(p.stockQty)}</span> {unit(p.unit)}</td>
                        <td className="text-end">{!p.stockQty ? <span className="rounded-full bg-ink px-3.5 py-1 text-sm font-semibold text-white">{t(L, 'finished')}</span> : isLow(p) && <b className="text-[15px] font-semibold">{t(L, 'isLow')}</b>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            </>
          );
        }}
      </Loaded>
    </Main>
  );
}
