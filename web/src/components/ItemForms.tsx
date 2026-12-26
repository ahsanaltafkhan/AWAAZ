'use client';
// The windows of the items page. Price and stock always go through the confirmation; name, kind, picture and date do not.
import { useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ImagePlus, Minus, Plus } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { num, say, t, unit, type Lang, type Word } from '@/lib/i18n';
import { CATEGORIES, PICTURES, UNITS, type Product } from '@/lib/shop';
import { useShell } from './OwnerShell';
import { Button, Loaded, ProductImage, cx } from './ui';

const field = 'h-12 w-full min-w-0 rounded-full bg-soft px-5';
const digits = (s: string) => s.replace(/[^\d.]/g, '').slice(0, 9);
const Field = ({ label, children }: { label: string; children: ReactNode }) => <label className="flex min-w-0 flex-1 flex-col gap-1"><span className="px-2 text-sm text-ink-2">{label}</span>{children}</label>;
const Problem = ({ L, code }: { L: Lang; code: string | null }) => code && <p role="alert" className="text-sm text-owed">{say(L, { code })}</p>;

export function NewItem({ L, onClose }: { L: Lang; onClose: () => void }) {
  const { ask } = useShell();
  const [f, setF] = useState({ name: '', unit: 'piece', price: '', stock: '' });
  return (
    <form dir="rtl" className="flex flex-col gap-3.5 p-2" onSubmit={(e) => { e.preventDefault(); onClose(); ask('product.create', { name: f.name.trim(), unit: f.unit, price: Math.round(Number(f.price)), ...(Number(f.stock) && { stockQty: Number(f.stock) }) }); }}>
      <h2 className="text-xl font-semibold">{t(L, 'newItem')}</h2>
      <Field label={t(L, 'name')}><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus maxLength={80} dir="auto" className={field} /></Field>
      <div className="flex gap-2.5">
        <Field label={t(L, 'measure')}><select value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} className={field}>{UNITS.map((u) => <option key={u} value={u}>{unit(u)}</option>)}</select></Field>
        <Field label={t(L, 'price')}><input value={f.price} onChange={(e) => setF({ ...f, price: digits(e.target.value) })} inputMode="numeric" dir="ltr" className={cx(field, 'num')} /></Field>
        <Field label={t(L, 'inShop')}><input value={f.stock} onChange={(e) => setF({ ...f, stock: digits(e.target.value) })} inputMode="decimal" dir="ltr" className={cx(field, 'num')} /></Field>
      </div>
      <Button type="submit" size={52} disabled={!f.name.trim() || !Number(f.price)}>{t(L, 'next')}</Button>
    </form>
  );
}

export function EditItem({ L, p, onClose }: { L: Lang; p: Product; onClose: () => void }) {
  const { ask, done } = useShell();
  const qc = useQueryClient(), file = useRef<HTMLInputElement>(null);
  const [f, setF] = useState({ name: p.name, category: p.category ?? 'other', expiry: p.expiry ?? '', image: p.image ?? '' });
  const [price, setPrice] = useState(p.price != null ? String(p.price) : ''), [qty, setQty] = useState('');
  const [error, setError] = useState<string | null>(null);
  const change = (type: string, params: object) => { onClose(); ask(type, params, { productId: p._id }); };
  const run = async (job: () => Promise<void>) => { setError(null); try { await job(); } catch (e) { setError(e instanceof ApiError ? e.code : 'FAILED'); } };
  const upload = (photo?: File) => photo && run(async () => {
    if (photo.size > 2 * 1024 * 1024) throw new ApiError(413, 'PHOTO_TOO_LARGE', '');
    const form = new FormData();
    form.set('photo', photo);
    const { image } = await api('/products/photo', { method: 'POST', body: form });
    setF((old) => ({ ...old, image }));
  });
  const save = () => run(async () => {
    await api(`/products/${p._id}`, { method: 'PATCH', json: { name: f.name.trim(), category: f.category, expiry: f.expiry || null, ...(f.image && { image: f.image }) } });
    void qc.invalidateQueries(); done(); onClose();
  });
  const pictures = [...(f.image.includes('/') ? [f.image] : []), ...PICTURES];
  return (
    <div dir="rtl" className="flex flex-col gap-4 p-2">
      <h2 className="flex items-center gap-3 text-xl font-semibold"><ProductImage image={f.image} name={p.name} size={46} />{p.name}</h2>
      <div className="flex items-end gap-2.5">
        <Field label={`${t(L, 'price')} / ${unit(p.unit)}`}><input value={price} onChange={(e) => setPrice(digits(e.target.value))} inputMode="numeric" dir="ltr" className={cx(field, 'num')} /></Field>
        <Button disabled={!Number(price) || Number(price) === p.price} onClick={() => change('product.update', { price: Math.round(Number(price)) })}>{t(L, 'edit')}</Button>
      </div>
      <div className="flex flex-wrap items-end gap-2.5">
        <Field label={`${t(L, 'inShop')}: ${num(p.stockQty)} ${unit(p.unit)}`}><input value={qty} onChange={(e) => setQty(digits(e.target.value))} inputMode="decimal" dir="ltr" className={cx(field, 'num')} /></Field>
        <Button disabled={!Number(qty)} onClick={() => change('stock.add', { qty: Number(qty) })}>{t(L, 'stockCame')}</Button>
        <Button look="soft" disabled={!qty || Number.isNaN(Number(qty))} onClick={() => change('stock.adjust', { qty: Number(qty) })}>{t(L, 'stockCounted')}</Button>
      </div>
      <hr className="border-line" />
      <Field label={t(L, 'name')}><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} dir="auto" className={field} /></Field>
      <div className="flex gap-2.5">
        <Field label={t(L, 'category')}><select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} className={field}>{CATEGORIES.map((c) => <option key={c} value={c}>{t(L, c as Word)}</option>)}</select></Field>
        <Field label={t(L, 'expiry')}><input type="date" value={f.expiry} onChange={(e) => setF({ ...f, expiry: e.target.value })} className={cx(field, 'num')} /></Field>
      </div>
      <div role="group" aria-label={t(L, 'picture')} className="flex flex-wrap gap-1.5">
        {pictures.map((i) => <button key={i} type="button" aria-label={i.includes('/') ? t(L, 'ownPhoto') : i} aria-pressed={i === f.image} onClick={() => setF({ ...f, image: i })} className={cx('grid size-13 place-items-center rounded-2xl', i === f.image ? 'bg-soft ring-2 ring-ink' : 'hover:bg-soft')}><ProductImage image={i} name={i} size={36} /></button>)}
        <Button look="soft" onClick={() => file.current?.click()}><ImagePlus className="size-5" strokeWidth={1.6} aria-hidden />{t(L, 'ownPhoto')}</Button>
        <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" aria-label={t(L, 'ownPhoto')} onChange={(e) => void upload(e.target.files?.[0])} />
      </div>
      <Problem L={L} code={error} />
      <div className="flex gap-2.5"><Button size={52} className="flex-1" disabled={!f.name.trim()} onClick={() => void save()}>{t(L, 'save')}</Button><Button size={52} look="soft" onClick={onClose}>{t(L, 'close')}</Button></div>
    </div>
  );
}

export function BuyAmount({ L, item, onSet }: { L: Lang; item: { name: string; unit: string; image: string | null; qty: number }; onSet: (qty: number) => void }) {
  const [qty, setQty] = useState(String(item.qty));
  const step = (by: number) => setQty(String(Math.max(1, (Number(qty) || 0) + by)));
  const round = 'grid size-14 shrink-0 place-items-center rounded-full bg-soft';
  return (
    <form dir="rtl" className="flex flex-col gap-4 p-2" onSubmit={(e) => { e.preventDefault(); if (Number(qty)) onSet(Number(qty)); }}>
      <h2 className="flex items-center gap-3 text-xl font-semibold"><ProductImage image={item.image} name={item.name} size={46} />{item.name}</h2>
      <div className="flex items-center gap-3">
        <button type="button" aria-label="+" onClick={() => step(1)} className={round}><Plus className="size-5" aria-hidden /></button>
        <input value={qty} onChange={(e) => setQty(digits(e.target.value))} autoFocus inputMode="decimal" dir="ltr" aria-label={t(L, 'qty')} className="num h-16 w-full min-w-0 rounded-row bg-soft text-center text-[32px] font-semibold" />
        <button type="button" aria-label="−" onClick={() => step(-1)} className={round}><Minus className="size-5" aria-hidden /></button>
        <span className="shrink-0 text-ink-2">{unit(item.unit)}</span>
      </div>
      <div className="flex gap-2.5"><Button type="submit" size={52} className="flex-1" disabled={!Number(qty)}>{t(L, 'save')}</Button><Button size={52} look="soft" onClick={() => onSet(0)}>{t(L, 'takeOff')}</Button></div>
    </form>
  );
}

/** For a new shop: everyday items without prices. The owner presses the ones the shop does not sell. */
export function Starter({ L }: { L: Lang }) {
  const qc = useQueryClient(), { done } = useShell();
  const query = useQuery({ queryKey: ['starter'], queryFn: () => api<{ items: { key: string; name: string; image: string | null }[] }>('/products/starter') });
  const [off, setOff] = useState<string[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  return (
    <Loaded L={L} query={query}>
      {({ items }) => {
        const chosen = items.filter((i) => !off.includes(i.key)).map((i) => i.key);
        const add = async () => { setBusy(true); try { await api('/products/starter', { method: 'POST', json: { keys: chosen } }); void qc.invalidateQueries(); done(); } catch (e) { setError(e instanceof ApiError ? e.code : 'FAILED'); } finally { setBusy(false); } };
        return (
          <section className="flex flex-col gap-4 rounded-card bg-white px-7 py-6 shadow-card">
            <div><h2 className="text-xl font-semibold">{t(L, 'starter')}</h2><p className="text-ink-2">{t(L, 'starterHow')}</p></div>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2">
              {items.map((i) => { const on = !off.includes(i.key); return <button key={i.key} type="button" aria-pressed={on} onClick={() => setOff(on ? [...off, i.key] : off.filter((k) => k !== i.key))} className={cx('flex flex-col items-center gap-2 rounded-row p-3 font-medium', on ? 'bg-soft' : 'line-through opacity-55')}><ProductImage image={i.image} name={i.name} size={52} />{i.name}</button>; })}
            </div>
            <Problem L={L} code={error} />
            <Button size={58} disabled={busy || !chosen.length} onClick={() => void add()}>{t(L, 'add')} <span className="num">{chosen.length}</span></Button>
          </section>
        );
      }}
    </Loaded>
  );
}
