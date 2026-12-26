'use client';
// The end of the day: sales, who to collect from, what was written (with undo), and closing the shop.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bell, Undo2, Volume2 } from 'lucide-react';
import { Amount } from '@/components/Account';
import { drawerWord } from '@/components/command';
import { Main, useShell } from '@/components/OwnerShell';
import { Avatar, Button, Card, Empty, IconButton, Loaded, Money, Popover, cx, useToggle } from '@/components/ui';
import { api } from '@/lib/api';
import { comma, fullStop, num, t, weekday, today as todayDate, type Lang, type Word } from '@/lib/i18n';
import { clock } from '@/lib/orders';
import { speak, stopSpeaking, useSpeaking } from '@/lib/speak';

interface Day { date: string; total: number; cash: number; khata: number; bills: number }
interface Collect { customerId: string; name: string; due: number; promiseDate: string | null; promised: boolean; days: number }
interface Written { id: string; kind: 'cash' | 'bill' | 'opening' | 'payment' | 'out'; name: string; amount: number; at: string; cancelled: boolean }
interface Drawer { opening: number; sales: number; payments: number; out: number; expected: number; counted: number | null; difference: number }
interface Today { today: Day; yesterday: Day; week: Day[]; collect: Collect[]; written: Written[]; drawer: Drawer }

export default function TodayPage() {
  const { L } = useShell();
  const query = useQuery({ queryKey: ['today'], queryFn: () => api<Today>('/reports/today') });
  return (
    <Main example="exampleToday">
      <Loaded L={L} query={query}>
        {(d) => (
          <>
            <Sales L={L} d={d} />
            <div className="flex flex-wrap items-stretch gap-5">
              <ToCollect L={L} list={d.collect} />
              <JustWritten L={L} list={d.written} />
              <CloseShop L={L} d={d.drawer} />
            </div>
          </>
        )}
      </Loaded>
    </Main>
  );
}

const compared = (d: Today, L: Lang) => { const n = d.today.total - d.yesterday.total; return t(L, n > 0 ? 'moreThanBefore' : n < 0 ? 'lessThanBefore' : 'sameAsBefore', { n: num(Math.abs(n)) }); };

function Sales({ L, d }: { L: Lang; d: Today }) {
  const speaking = useSpeaking();
  const rs = (w: Word, n: number) => `${t(L, w)} ${num(n)} ${t(L, 'rupees')}`;
  const words = [rs('salesToday', d.today.total), compared(d, L), rs('cash', d.today.cash), rs('onKhata', d.today.khata),
    ...(d.collect.length ? [`${t(L, 'toCollect')}: ${d.collect.slice(0, 3).map((c) => `${c.name} ${num(c.due)}`).join(comma(L))}`] : []), rs('shouldBe', d.drawer.expected)].join(fullStop(L));
  return (
    <Card className="flex flex-wrap gap-x-15 gap-y-7 px-9 py-7">
      <div className="flex flex-[1_1_320px] flex-col justify-between gap-5.5">
        <div className="flex flex-col items-start gap-1.5">
          <h1 className="text-[17px] font-medium text-ink-2">{t(L, 'salesToday')}</h1>
          <Money value={d.today.total} size={84} />
          <p className={cx('font-medium', d.today.total >= d.yesterday.total ? 'text-got' : 'text-ink-2')}>{compared(d, L)}</p>
        </div>
        <div className="flex flex-wrap items-end gap-x-9 gap-y-4">
          <span className="flex flex-col items-start gap-0.5"><span className="text-sm text-ink-2">{t(L, 'cash')}</span><Money value={d.today.cash} size={26} /></span>
          <span className="flex flex-col items-start gap-0.5"><span className="text-sm text-ink-2">{t(L, 'onKhata')}</span><Money value={d.today.khata} size={26} tone={d.today.khata ? 'owed' : undefined} /></span>
          <Button look="soft" className="ms-auto" aria-pressed={speaking === words} onClick={() => (speaking ? stopSpeaking() : void speak(words))}><Volume2 className="size-5" strokeWidth={1.6} aria-hidden />{t(L, 'hearAll')}</Button>
        </div>
      </div>
      <Chart L={L} week={d.week} />
    </Card>
  );
}

/** Seven days of sales in thousands. Today is black. */
function Chart({ L, week }: { L: Lang; week: Day[] }) {
  const most = Math.max(...week.map((d) => d.total), 1);
  const name = (d: Day) => (d.date === todayDate() ? t(L, 'today') : weekday(d.date, L));
  return (
    <ul aria-label={t(L, 'sevenDays')} className="flex min-h-78 flex-[1_1_420px] items-end gap-3.5">
      {week.map((d) => {
        const now = d.date === todayDate();
        return (
          <li key={d.date} title={`${name(d)}: Rs ${num(d.total)}`} className={cx('flex min-w-0 flex-1 flex-col items-center gap-1.5', now && 'font-semibold')}>
            <span className={cx('num text-[13px]', !now && 'text-ink-2')}>{d.total ? (d.total / 1000).toFixed(1) : '0'}</span>
            <span aria-hidden className={cx('w-full max-w-13.5 rounded-xl', now ? 'bg-ink' : 'bg-bar')} style={{ height: Math.max(6, Math.round((d.total / most) * 241)) }} />
            <span className={cx('max-w-full truncate text-sm', !now && 'text-ink-2')}>{name(d)}</span>
          </li>
        );
      })}
    </ul>
  );
}

const Panel = ({ title, children }: { title: string; children: React.ReactNode }) => <Card className="flex flex-[1_1_300px] flex-col px-6.5 pt-5.5 pb-3"><h2 className="text-lg font-semibold">{title}</h2>{children}</Card>;
const list = 'max-h-51 overflow-y-auto', row = 'flex min-h-17 items-center gap-3 border-b border-line last:border-0';

function ToCollect({ L, list: people }: { L: Lang; list: Collect[] }) {
  const { ask } = useShell();
  const why = (c: Collect) => (c.promised ? t(L, c.promiseDate === todayDate() ? 'promiseToday' : 'promisePassed') : c.days ? t(L, 'daysOwed', { n: c.days }) : t(L, 'today'));
  return (
    <Panel title={t(L, 'toCollect')}>
      {people.length ? (
        <ul className={list}>
          {people.map((c) => (
            <li key={c.customerId} className={row}>
              <Avatar name={c.name} size={44} />
              <span className="flex min-w-0 flex-1 flex-col"><b className="truncate font-semibold">{c.name}</b><span className="text-[13px] text-ink-2">{why(c)}</span></span>
              <b className="num font-semibold text-owed">{num(c.due)}</b>
              <IconButton icon={Bell} label={`${c.name}: ${t(L, 'remind')}`} onClick={() => ask('reminder.send', {}, { customerId: c.customerId })} />
            </li>
          ))}
        </ul>
      ) : <Empty>{t(L, 'nobodyOwes')}</Empty>}
    </Panel>
  );
}

const UNDO = { cash: 'invoice.cancel', bill: 'invoice.cancel', opening: 'invoice.cancel', payment: 'payment.cancel', out: 'cash.cancel' };
function JustWritten({ L, list: entries }: { L: Lang; list: Written[] }) {
  const { ask } = useShell();
  const title = (w: Written) => (w.kind === 'cash' ? t(L, 'cashSale') : w.kind === 'bill' ? t(L, 'goodsOf', { name: w.name }) : w.kind === 'payment' ? t(L, 'paidBy', { name: w.name }) : w.kind === 'opening' ? `${w.name}: ${t(L, 'oldBalance')}` : `${t(L, 'tookOut')}${w.name && `: ${w.name}`}`);
  return (
    <Panel title={t(L, 'justWritten')}>
      {entries.length ? (
        <ul className={list}>
          {entries.map((w) => (
            <li key={w.id} className={row}>
              <span className={cx('flex min-w-0 flex-1 flex-col', w.cancelled && 'line-through opacity-55')}><b className="truncate font-semibold">{title(w)}</b><span className="num self-start text-[13px] text-ink-2">{clock(w.at)}</span></span>
              <b className={cx('num font-semibold', w.kind === 'payment' && 'text-got', w.cancelled && 'line-through opacity-55')}>{num(w.amount)}</b>
              {w.cancelled ? <span className="w-11 text-center text-[13px] text-ink-2">{t(L, 'cancelled')}</span>
                : <IconButton icon={Undo2} label={`${title(w)}: ${t(L, 'undo')}`} onClick={() => ask(UNDO[w.kind], w.kind === 'out' ? {} : { reason: t(L, 'byMistake') }, { entryId: w.id })} />}
            </li>
          ))}
        </ul>
      ) : <Empty>{t(L, 'nothingYet')}</Empty>}
    </Panel>
  );
}

function CloseShop({ L, d }: { L: Lang; d: Drawer }) {
  const { ask } = useShell();
  const count = useToggle(), opening = useToggle(), out = useToggle();
  const [said, setSaid] = useState<number | null>(null);   // counted, not saved yet
  const closed = d.counted !== null, counted = d.counted ?? said, difference = counted === null ? 0 : counted - d.expected;
  const line = (w: Word, value: React.ReactNode) => <p className="flex min-h-6 items-center justify-between gap-3 text-[15px]"><span className="text-ink-2">{t(L, w)}</span>{value}</p>;
  return (
    <Panel title={t(L, 'closeShop')}>
      <div className="flex flex-col gap-3 pt-3 pb-3.5">
        {line('shouldBe', <Money value={d.expected} size={20} />)}
        {line('inDrawer', counted === null ? <span className="text-ink-2">—</span> : closed ? <Money value={counted} size={20} /> : <button type="button" aria-label={`${t(L, 'inDrawer')}: ${t(L, 'edit')}`} onClick={count.show} className="-my-2.5 min-h-11"><Money value={counted} size={20} /></button>)}
        {counted !== null && <p className="flex items-center justify-between gap-3 border-t border-line pt-3"><b className="text-[17px] font-semibold">{t(L, drawerWord(difference))}</b>{difference !== 0 && <Money value={Math.abs(difference)} size={28} tone={difference < 0 ? 'owed' : undefined} />}</p>}
        {counted === null && <div className="flex gap-2.5"><Button size={44} look="soft" className="flex-1 !px-3" onClick={opening.show}>{t(L, 'atOpening')}</Button><Button size={44} look="soft" className="flex-1 !px-3" onClick={out.show}>{t(L, 'takeOut')}</Button></div>}
      </div>
      {closed ? <p role="status" className="mt-auto mb-4 text-center font-semibold text-got">{t(L, 'dayIsClosed')}</p>
        : <Button size={52} className="mt-auto mb-2.5 min-h-13.5! w-full" onClick={() => (said === null ? count.show() : ask('day.close', { amount: said }))}>{t(L, 'closeDay')}</Button>}
      <Popover middle open={count.open} onClose={count.hide} label={t(L, 'inDrawer')}><Amount L={L} title="inDrawer" zero onDone={(n) => { setSaid(n); count.hide(); }} /></Popover>
      <Popover middle open={opening.open} onClose={opening.hide} label={t(L, 'atOpening')}><Amount L={L} title="atOpening" zero onDone={(amount) => { opening.hide(); ask('cash.opening', { amount }); }} /></Popover>
      <Popover middle open={out.open} onClose={out.hide} label={t(L, 'takeOut')}><Amount L={L} title="takeOut" note="whatFor" onDone={(amount, reason) => { out.hide(); ask('cash.out', { amount, ...(reason && { reason }) }); }} /></Popover>
    </Panel>
  );
}
