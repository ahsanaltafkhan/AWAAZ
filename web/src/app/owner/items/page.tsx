'use client';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { BuyAmount, EditItem, NewItem, Starter } from '@/components/ItemForms';
import { Main, Side, useShell } from '@/components/OwnerShell';
import { Button, Card, IconButton, Loaded, Money, Popover, ProductImage, SearchBox, Tabs, useToggle } from '@/components/ui';
import { api } from '@/lib/api';
import { comma, num, t, today, unit, type Lang, type Word } from '@/lib/i18n';
import { contains, isExpiring, isLow, useProducts, type Product } from '@/lib/shop';

export default function ItemsPage() { return <Suspense><Items /></Suspense>; }

type Tab = 'all' | 'low' | 'out' | 'expiring';
function Items() {
  const { L, listen } = useShell();
  const asked = useSearchParams().get('q') ?? '';
  const [q, setQ] = useState(asked), [tab, setTab] = useState<Tab>('all');
  useEffect(() => { setQ(asked); setTab('all'); }, [asked]);   // opened again from the navbar search
  const products = useProducts(), adding = useToggle();
  const [edited, setEdited] = useState<Product | null>(null);
  return (
    <>
      <Main example="exampleItems">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[28px] font-semibold">{t(L, 'items')}</h1>
          <div className="flex flex-wrap gap-2.5">
            <SearchBox L={L} value={q} onChange={setQ} label="searchItem" className="w-75 max-w-full" />
            <Button onClick={adding.show}><Plus className="size-5" strokeWidth={1.6} aria-hidden />{t(L, 'newItem')}</Button>
          </div>
        </div>
        <Loaded L={L} query={products}>
          {({ items }) => {
            if (!items.length) return <Starter L={L} />;
            const groups = { all: items, low: items.filter(isLow), out: items.filter((p) => !p.stockQty), expiring: items.filter(isExpiring) };
            const words: [Tab, Word][] = [['all', 'all'], ['low', 'isLow'], ['out', 'finished'], ['expiring', 'expiring']];
            const shown = groups[tab].filter((p) => !q.trim() || contains(p.name, q));
            return (
              <>
                <Tabs value={tab} onChange={setTab} tabs={words.map(([key, word]) => ({ key, label: <>{t(L, word)} <span className="num text-[13px]">{groups[key].length}</span></> }))} />
                <Card className="overflow-x-auto px-6 pt-0.5 pb-1.5">
                  {!shown.length ? <p className="py-10 text-center text-ink-2">{t(L, 'notFound')}</p> : (
                    <table className="w-full">
                      <thead className="text-[13px] text-ink-2"><tr className="h-11">{(['name', 'price', 'inShop'] as const).map((w) => <th key={w} className="px-1.5 text-start font-normal">{t(L, w)}</th>)}<th><span className="sr-only">{t(L, 'stock')}</span></th><th><span className="sr-only">{t(L, 'edit')}</span></th></tr></thead>
                      <tbody>
                        {shown.map((p) => (
                          <tr key={p._id} className="h-16.5 border-t border-line first:border-0">
                            <td className="ps-1.5"><span className="flex items-center gap-3.5"><ProductImage image={p.image} name={p.name} size={46} faded={!p.stockQty} /><b className="text-[17px] font-semibold">{p.name}</b></span></td>
                            <td>{p.price != null ? <span className="flex items-baseline gap-1.5 text-sm text-ink-2"><span className="text-ink"><Money value={p.price} size={20} /></span> / {unit(L, p.unit)}</span> : <Button size={44} look="soft" onClick={listen}>{t(L, 'sayPrice')}</Button>}</td>
                            <td>{p.stockQty ? <><span className="num">{num(p.stockQty)}</span> {unit(L, p.unit)}</> : <span className="num text-ink-2">0</span>}</td>
                            <td><State L={L} p={p} /></td>
                            <td className="text-end"><IconButton look="plain" icon={Pencil} label={`${p.name}: ${t(L, 'edit')}`} onClick={() => setEdited(p)} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </Card>
              </>
            );
          }}
        </Loaded>
      </Main>
      <ToBuy L={L} />
      <Popover middle open={adding.open} onClose={adding.hide} label={t(L, 'newItem')} className="w-120"><NewItem L={L} onClose={adding.hide} /></Popover>
      <Popover middle open={!!edited} onClose={() => setEdited(null)} label={edited?.name ?? ''} className="w-140">{edited && <EditItem L={L} p={edited} onClose={() => setEdited(null)} />}</Popover>
    </>
  );
}

function State({ L, p }: { L: Lang; p: Product }) {
  if (!p.stockQty) return <span className="rounded-full bg-ink px-3.5 py-1 text-sm font-semibold text-white">{t(L, 'finished')}</span>;
  const words = [isLow(p) && t(L, 'isLow'), isExpiring(p) && t(L, p.expiry! < today() ? 'dateOver' : 'expiring')].filter(Boolean);
  return words.length ? <b className="text-[15px] font-semibold">{words.join(comma(L))}</b> : null;
}

interface Buy { productId: string; name: string; unit: string; image: string | null; qty: number }
/** The shopping list. The owner sends it from WhatsApp; this app sends nothing by itself. */
function ToBuy({ L }: { L: Lang }) {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ['shopping'], queryFn: () => api<{ items: Buy[] }>('/products/shopping') });
  const [open, setOpen] = useState<Buy | null>(null);
  const set = async (id: string, qty: number) => { setOpen(null); qc.setQueryData(['shopping'], await api(`/products/shopping/${id}`, { method: 'PUT', json: { qty } })); };
  return (
    <Side basis={310} label={t(L, 'toBuy')} className="px-6 pt-6 pb-6">
      <h2 className="text-xl font-semibold">{t(L, 'toBuy')}</h2>
      <p className="mb-2 text-sm text-ink-2">{t(L, 'toBuyWhy')}</p>
      <Loaded L={L} query={query} empty={(d) => !d.items.length && t(L, 'nothingToBuy')}>
        {({ items }) => (
          <>
            <ul className="min-h-0 flex-1 overflow-y-auto">
              {items.map((i) => (
                <li key={i.productId} className="flex min-h-17 items-center gap-3 border-t border-line first:border-0">
                  <ProductImage image={i.image} name={i.name} size={48} />
                  <span className="flex min-w-0 flex-1 flex-col"><b className="truncate font-semibold">{i.name}</b><span className="text-[13px] text-ink-2"><span className="num">{num(i.qty)}</span> {unit(L, i.unit)}</span></span>
                  <IconButton look="plain" icon={Pencil} label={`${i.name}: ${t(L, 'qty')}`} onClick={() => setOpen(i)} />
                </li>
              ))}
            </ul>
            <a target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${encodeURIComponent([t(L, 'wholesalerHello'), ...items.map((i) => `${i.name}: ${num(i.qty)} ${unit(L, i.unit)}`)].join('\n'))}`}
              className="mt-4 flex h-14.5 shrink-0 items-center justify-center rounded-full bg-ink text-[17px] font-semibold text-white">{t(L, 'sendWholesaler')}</a>
          </>
        )}
      </Loaded>
      <Popover middle open={!!open} onClose={() => setOpen(null)} label={open?.name ?? ''}>{open && <BuyAmount L={L} item={open} onSet={(qty) => void set(open.productId, qty)} />}</Popover>
    </Side>
  );
}
