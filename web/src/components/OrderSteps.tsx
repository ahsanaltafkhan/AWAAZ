import { t, type Lang, type Word } from '@/lib/i18n';
import type { Order } from '@/lib/orders';
import { cx } from './ui';

const DONE: Record<string, number> = { new: 1, accepted: 1, ready: 2, onway: 3, delivered: 4 };
/** How far an order is. The customer's first step is "accepted", so for them a new order has reached none. */
export function OrderSteps({ L, order, me }: { L: Lang; order: Order; me: 'owner' | 'customer' }) {
  const done = me === 'customer' && order.status === 'new' ? 0 : DONE[order.status] ?? 0;
  const steps: [number, Word][] = [[1, me === 'owner' && order.status === 'new' ? 'st_new' : 'st_accepted'], [2, 'st_ready'], ...(order.deliver === 'home' ? [[3, 'onTheWay'] as [number, Word]] : []), [4, 'st_delivered']];
  return (
    <ol className="flex gap-2">
      {steps.map(([n, word]) => (
        <li key={n} aria-current={n === done ? 'step' : undefined} className="flex flex-1 flex-col gap-2">
          <span aria-hidden className={cx('h-1 rounded-sm', n <= done ? 'bg-ink' : 'bg-off')} />
          <span className={cx('text-sm', n === done ? 'font-semibold' : n > done && 'text-ink-2')}>{t(L, word)}</span>
        </li>
      ))}
    </ol>
  );
}
