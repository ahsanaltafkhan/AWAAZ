'use client';
import { Main, useShell } from '@/components/OwnerShell';
import { Empty } from '@/components/ui';
import { t } from '@/lib/i18n';

export default function OrdersPage() {
  const { L } = useShell();
  return <Main example="exampleOrders"><h1 className="text-[28px] font-semibold">{t(L, 'orders')}</h1><Empty>{t(L, 'noOrders')}</Empty></Main>;
}
