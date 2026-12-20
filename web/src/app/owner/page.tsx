'use client';
// Owner home: one big microphone, the live command card (confirm/cancel), today's sales and dues
// (served from the Redis cache), and recent command history. Updates arrive over Socket.IO.
import { useCallback, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, History, Keyboard, Receipt, Users, Wallet } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { actionName, rs, t } from '@/lib/i18n';
import { useRecorder } from '@/lib/recorder';
import { useSocketEvent } from '@/lib/socket';
import { OwnerShell, useOwner } from '@/components/OwnerShell';
import { MicButton } from '@/components/MicButton';
import { CommandCard, isBusy, statusPill, type Command } from '@/components/CommandCard';
import { BigNumber, Button, Card, EmptyState, ErrorNote, Pill, Skeleton } from '@/components/ui';

export default function OwnerHome() {
  return <OwnerShell><Dashboard /></OwnerShell>;
}

function Dashboard() {
  const { L, business } = useOwner();
  const qc = useQueryClient();
  const [current, setCurrent] = useState<Command | null>(null);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState('');

  const summary = useQuery({ queryKey: ['dashboard'], queryFn: () => api('/dashboard/summary') });
  const history = useQuery({ queryKey: ['commands'], queryFn: () => api<{ items: Command[] }>('/voice/commands?limit=8') });

  // Live status: the pipeline worker and executor push every change to this owner's tenant room.
  useSocketEvent<Command>('command.status', useCallback((c: Command) => {
    setCurrent((cur) => (!cur || cur.id === c.id ? c : cur));
    qc.invalidateQueries({ queryKey: ['commands'] });
  }, [qc]));
  useSocketEvent('business.updated', useCallback(() => {
    qc.invalidateQueries({ queryKey: ['dashboard'] });
    qc.invalidateQueries({ queryKey: ['invoices'] });
  }, [qc]));

  const fail = (e: unknown) => setError(
    e instanceof ApiError ? (e.code === 'KAFKA_UNAVAILABLE' || e.code === 'AI_UNAVAILABLE' ? t(L, 'voiceUnavailable') : e.message) : String(e),
  );

  const send = useMutation({
    mutationFn: async (input: { audio?: Blob; text?: string }) => {
      const form = new FormData();
      if (input.audio) form.set('audio', input.audio, 'command');
      if (input.text) form.set('text', input.text);
      if (replyTo) form.set('replyTo', replyTo);
      return api<Command>('/voice/commands', { method: 'POST', body: form });
    },
    onMutate: () => setError(null),
    onSuccess: (c) => { setCurrent(c); setReplyTo(null); setTyped(''); qc.invalidateQueries({ queryKey: ['commands'] }); },
    onError: fail,
  });
  const act = useMutation({
    mutationFn: ({ id, op, optionId }: { id: string; op: 'confirm' | 'cancel' | 'choose'; optionId?: string }) =>
      api<Command>(`/voice/commands/${id}/${op}`, { method: 'POST', json: op === 'choose' ? { optionId } : {} }),
    onSuccess: (c) => { setCurrent(c); qc.invalidateQueries({ queryKey: ['commands'] }); },
    onError: fail,
  });

  const rec = useRecorder(useCallback((blob: Blob) => send.mutate({ audio: blob }), [send]));
  const busy = send.isPending || (current ? isBusy(current.status) : false);
  const phase = rec.state === 'recording' ? 'recording' : busy ? 'busy' : 'idle';
  const label = rec.state === 'recording' ? t(L, 'listening') : send.isPending ? t(L, 'uploading') : busy ? t(L, 'understanding') : replyTo ? t(L, 'answered') : t(L, 'tapToSpeak');

  const today = summary.data?.today;
  const dues = summary.data?.dues;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4 pt-2">
        <div>
          <p className="text-ink-3">{t(L, 'welcome')}</p>
          <h1 className="heading-script text-4xl sm:text-5xl">{business?.name}</h1>
        </div>
        <Pill tone="muted"><span className="num">{new Date().toLocaleDateString('en-PK', { weekday: 'short', day: 'numeric', month: 'short' })}</span></Pill>
      </header>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        {/* Voice column */}
        <div className="flex flex-col gap-6">
          <Card tone="accent" className="flex flex-col items-center gap-4 rounded-[var(--radius-panel)] py-10">
            <MicButton phase={phase} label={label} elapsedMs={rec.elapsed} maxMs={rec.maxMs}
              onPress={() => (rec.state === 'recording' ? rec.stop() : void rec.start())} />
            {rec.state === 'denied' && <ErrorNote text={t(L, 'micDenied')} />}
            {rec.state === 'unsupported' && <ErrorNote text={t(L, 'voiceUnavailable')} />}
            <button className="flex items-center gap-1 text-sm text-ink/70 underline" onClick={() => setTyping((v) => !v)}>
              <Keyboard className="size-4" aria-hidden /><span className="num">{t('en', 'typeInstead')}</span>
            </button>
            {typing && (
              <form className="flex w-full max-w-md gap-2" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) send.mutate({ text: typed.trim() }); }}>
                <input value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Command text (testing)" data-testid="command-text"
                  className="h-12 flex-1 rounded-full bg-surface px-4 text-lg outline-none ring-1 ring-ink/10 focus:ring-ink" />
                <Button type="submit" loading={send.isPending}>{t(L, 'send')}</Button>
              </form>
            )}
          </Card>
          {error && <ErrorNote text={error} />}
          {current && (
            <CommandCard cmd={current} L={L} busy={act.isPending}
              onConfirm={() => act.mutate({ id: current.id, op: 'confirm' })}
              onCancel={() => act.mutate({ id: current.id, op: 'cancel' })}
              onChoose={(optionId) => act.mutate({ id: current.id, op: 'choose', optionId })}
              onAgain={() => { setReplyTo(current.id); void rec.start(); }} />
          )}
        </div>

        {/* Business column */}
        <div className="flex flex-col gap-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <Card className="flex flex-col gap-3">
              <div className="flex items-center gap-2 text-ink-3"><Receipt className="size-4" aria-hidden />{t(L, 'today')} · {t(L, 'sales')}</div>
              {summary.isLoading ? <Skeleton className="h-12" /> : <BigNumber value={rs(today?.salesTotal)} />}
              <div className="flex gap-2 text-sm text-ink-3">
                <span className="num">{today?.invoiceCount ?? 0}</span>{t(L, 'bills')}
                <span className="mx-1">·</span><Banknote className="size-4" aria-hidden />{t(L, 'received')} <span className="num">{rs(today?.paymentsReceived)}</span>
              </div>
            </Card>
            <Card tone="ink" className="flex flex-col gap-3">
              <div className="flex items-center gap-2 text-white/70"><Wallet className="size-4" aria-hidden />{t(L, 'dues')}</div>
              {summary.isLoading ? <Skeleton className="h-12 bg-white/10" /> : <BigNumber value={rs(dues?.totalDue)} />}
              <div className="flex items-center gap-2 text-sm text-white/70"><Users className="size-4" aria-hidden /><span className="num">{dues?.customerCount ?? 0}</span>{t(L, 'customers')}</div>
            </Card>
          </div>
          {summary.isError && <ErrorNote text={t(L, 'offline')} onRetry={() => summary.refetch()} retryLabel={t(L, 'retry')} />}
          {summary.data?.cache && (
            <p className="num text-xs text-ink-3" data-testid="cache-status">
              cache: sales {summary.data.cache.sales.status} {summary.data.cache.sales.ms} ms · dues {summary.data.cache.dues.status} {summary.data.cache.dues.ms} ms
            </p>
          )}

          {dues?.customers?.length > 0 && (
            <Card className="flex flex-col gap-2">
              <h2 className="flex items-center gap-2 text-lg font-semibold"><Wallet className="size-5" aria-hidden />{t(L, 'dues')}</h2>
              <ul className="flex flex-col">
                {dues.customers.slice(0, 5).map((c: any) => (
                  <li key={c.customerId} className="flex items-center gap-3 border-b border-line py-3 last:border-0">
                    <span className="grid size-9 place-items-center rounded-full bg-frame text-sm font-semibold">{c.customerName?.[0]}</span>
                    <span className="flex-1">{c.customerName}</span>
                    <div className="hatch h-6 w-16 rounded-full" aria-hidden />
                    <span className="num w-28 text-end font-medium">{rs(c.due)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card className="flex flex-col gap-2">
            <h2 className="flex items-center gap-2 text-lg font-semibold"><History className="size-5" aria-hidden />{t(L, 'history')}</h2>
            {history.isLoading ? <Skeleton className="h-24" /> : !history.data?.items.length ? (
              <EmptyState icon={<History className="size-6" aria-hidden />} text={t(L, 'nothingYet')} />
            ) : (
              <ul className="flex flex-col">
                {history.data.items.map((c) => (
                  <li key={c.id}>
                    <button onClick={() => setCurrent(c)} className="flex w-full items-center gap-3 border-b border-line py-3 text-start last:border-0 hover:bg-muted">
                      <div className="min-w-0 flex-1">
                        <p dir="auto" className="truncate">{c.transcriptDisplay ?? c.transcript}</p>
                        <p className="text-sm text-ink-3">{(c.actions ?? []).map((a) => actionName(a.type, L)).join(' · ')}
                          <span className="num ms-2">{new Date(c.createdAt).toLocaleTimeString('en-PK', { hour: '2-digit', minute: '2-digit' })}</span></p>
                      </div>
                      {statusPill(c.status, L)}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
