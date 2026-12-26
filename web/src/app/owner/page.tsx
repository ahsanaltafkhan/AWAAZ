'use client';
// The owner's app. Chats on the left, the open chat on the right, and one microphone for everything.
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Keyboard } from 'lucide-react';
import { api, ApiError, logout } from '@/lib/api';
import { num, t, type Lang } from '@/lib/i18n';
import { useMe, useSession } from '@/lib/session';
import { useRecorder } from '@/lib/recorder';
import { useSocketEvent } from '@/lib/socket';
import { ChatHeader, ChatLayout, ChatRow, Conversation, Scroller, lastLine, type Chat } from '@/components/chat';
import { CommandMessages, VoiceSheet, isBusy, type Command } from '@/components/command';
import { Menu, MicButton } from '@/components/ui';

const ASSISTANT = 'assistant';

export default function OwnerPage() {
  const session = useSession(), router = useRouter(), qc = useQueryClient();
  const isOwner = session?.role === 'owner';
  const me = useMe(isOwner);
  const business = me.data?.business;
  const L: Lang = business?.language ?? 'ur';
  useEffect(() => {
    if (session === null || (session && !isOwner)) router.replace('/login/owner');
    else if (business && !business.onboarded) router.replace('/onboarding');
  }, [session, isOwner, business, router]);

  // ---- data
  const chats = useQuery({ queryKey: ['chats'], queryFn: () => api<{ items: Chat[] }>('/chats'), enabled: isOwner });
  const summary = useQuery({ queryKey: ['dashboard'], queryFn: () => api('/dashboard/summary'), enabled: isOwner });
  const history = useQuery({ queryKey: ['commands'], queryFn: () => api<{ items: Command[] }>('/voice/commands'), enabled: isOwner });
  const refresh = useCallback(() => { for (const k of ['chats', 'messages', 'dashboard']) void qc.invalidateQueries({ queryKey: [k] }); }, [qc]);
  useSocketEvent('message', refresh);
  useSocketEvent('business.updated', refresh);

  // ---- screen state
  const [open, setOpen] = useState<string>(ASSISTANT);
  const [showChat, setShowChat] = useState(false);        // phones only: list or chat
  const [sheet, setSheet] = useState(false);
  const [cmd, setCmd] = useState<Command | null>(null);
  const [error, setError] = useState<{ code: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [acting, setActing] = useState(false);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const show = (id: string) => { setOpen(id); setShowChat(true); };
  const openCustomer = showChat && open !== ASSISTANT ? open : null;   // the customer whose chat is open, if any

  // Updates can arrive by reply or by socket, in any order: keep the newest.
  const receive = useCallback((c: Command) => {
    setCmd((old) => (!old || c.createdAt > old.createdAt || (c.id === old.id && c.updatedAt >= old.updatedAt) ? c : old));
    void qc.invalidateQueries({ queryKey: ['commands'] });
  }, [qc]);
  useSocketEvent('command.status', receive);

  // If a live update is missed, ask again every 3 seconds until the command is finished.
  useEffect(() => {
    if (!cmd || !isBusy(cmd)) return;
    const i = setInterval(() => { void api<Command>(`/voice/commands/${cmd.id}`).then(receive).catch(() => undefined); }, 3000);
    return () => clearInterval(i);
  }, [cmd, receive]);

  // ---- speaking and acting
  const fail = (e: unknown) => setError({ code: e instanceof ApiError ? e.code : 'FAILED' });
  const send = useCallback(async (input: { audio?: Blob; text?: string; replyTo?: string }) => {
    setSending(true); setError(null); setSheet(true);
    try {
      const form = new FormData();
      if (input.audio) form.set('audio', input.audio, 'command.wav');
      if (input.text) form.set('text', input.text);
      const target = input.replyTo ?? replyTo;
      if (target) form.set('replyTo', target);
      if (openCustomer) form.set('customerId', openCustomer);
      receive(await api<Command>('/voice/commands', { method: 'POST', body: form }));
    } catch (e) { fail(e); } finally { setSending(false); setReplyTo(null); }
  }, [replyTo, receive, openCustomer]);
  // The recorder keeps the callback it was started with. Going through a ref makes it use the latest
  // send(), so an answer to a question keeps its replyTo (the state changes after start() is called).
  const latestSend = useRef(send);
  latestSend.current = send;
  const blocked = useCallback(() => { setSheet(true); setError({ code: 'MIC_BLOCKED' }); setTyping(true); }, []);
  const rec = useRecorder(useCallback((audio: Blob) => void latestSend.current({ audio }), []), blocked);

  const listen = (answerTo: string | null = null) => { setError(null); setCmd(answerTo ? cmd : null); setReplyTo(answerTo); setSheet(true); void rec.start(); };
  async function act(op: 'confirm' | 'cancel' | 'choose', optionId?: string) {
    setActing(true);
    try { receive(await api<Command>(`/voice/commands/${cmd!.id}/${op}`, { method: 'POST', json: optionId ? { optionId } : {} })); } catch (e) { fail(e); } finally { setActing(false); }
  }
  function close() {
    rec.stop(false);
    setSheet(false); setError(null);
    if (cmd && ['awaiting_confirmation', 'needs_clarification', 'needs_choice'].includes(cmd.status)) void act('cancel');
  }

  // When a command is finished, close the sheet and open the chat where the result is.
  useEffect(() => {
    if (!sheet || !cmd || rec.recording || sending || needsOwner(cmd.status)) return;
    setSheet(false);
    refresh();
    if (cmd.status !== 'cancelled') show(cmd.status === 'executed' ? cmd.results?.find((r) => r.ref?.customerId)?.ref.customerId ?? ASSISTANT : ASSISTANT);
  }, [cmd, sheet, rec.recording, sending, refresh]);

  if (!business?.onboarded) return null;
  const chat = chats.data?.items.find((c) => c.id === open);
  const past = (history.data?.items ?? []).filter((c) => !isBusy(c) && (!needsOwner(c.status) || ['rejected', 'failed', 'expired', 'needs_repeat'].includes(c.status))).reverse();   // finished commands, oldest first

  const mic = (
    <div className="flex shrink-0 flex-col items-center gap-1 px-4 pt-3 pb-5">
      {typing && (
        <form className="flex w-full max-w-120 gap-2 pb-2" onSubmit={(e) => {
          e.preventDefault();
          const box = e.currentTarget.elements.namedItem('text') as HTMLInputElement;
          if (box.value.trim()) void send({ text: box.value.trim() });
          box.value = '';
        }}>
          <input name="text" dir="auto" autoComplete="off" aria-label={t(L, 'writeMessage')} data-testid="command-text" className="h-12 min-w-0 flex-1 rounded-full border border-ink-2 px-5" />
          <button className="rounded-full bg-soft px-5">{t(L, 'send')}</button>
        </form>
      )}
      <MicButton label={t(L, 'press')} onClick={() => listen()} />
      <span className="flex items-center gap-2 text-[15px] text-ink-2">{t(L, 'press')}
        <button type="button" aria-label="Type instead (testing)" title="Type instead (testing)" onClick={() => setTyping(!typing)} className="grid size-8 place-items-center"><Keyboard className="size-4" aria-hidden /></button>
      </span>
    </div>
  );

  return (
    <ChatLayout L={L} chatOpen={showChat} sidebar={(
      <>
        <div className="flex items-center justify-between gap-3 px-3">
          <h1 className="truncate text-[22px] font-bold">{business.name}</h1>
          <Menu L={L} onSignOut={() => void logout().then(() => router.replace('/'))}
            onPick={(language) => void api('/business/language', { method: 'PUT', json: { language } }).then(() => qc.invalidateQueries({ queryKey: ['me'] }))} />
        </div>
        <div className="grid grid-cols-2 gap-4 rounded-2xl bg-white px-4.5 pt-2 pb-4">
          {([['salesToday', summary.data?.today.salesTotal], ['dues', summary.data?.dues.totalDue]] as const).map(([w, n]) => (
            <div key={w} className="flex flex-col"><span className="text-[13px] text-ink-2">{t(L, w)}</span><span className="num self-start text-[26px] leading-tight font-semibold tracking-tight">{num(n ?? 0)}</span></div>
          ))}
        </div>
        <Link href="/owner/inventory" className="min-h-11 rounded-2xl bg-white px-4.5 leading-11 font-semibold">{t(L, 'inventory')}</Link>
        <nav className="flex flex-1 flex-col gap-0.5">
          <ChatRow bot name={t(L, 'assistant')} last={t(L, 'assistantHint')} active={open === ASSISTANT} onOpen={() => show(ASSISTANT)} />
          {chats.data?.items.map((c) => <ChatRow key={c.id} name={c.name} last={lastLine(c.last, L)} at={c.last?.createdAt} unread={c.unread} active={open === c.id} onOpen={() => show(c.id)} />)}
        </nav>
        <div className="sticky -bottom-5 bg-panel md:hidden">{mic}</div>
      </>
    )}>
      <ChatHeader L={L} name={chat?.name ?? t(L, 'assistant')} phone={chat?.phone} due={chat?.due} onBack={() => setShowChat(false)} />
      {chat ? <Conversation base="/chats" chat={chat} me="owner" L={L} /> : (
        <Scroller on={past.at(-1)?.updatedAt}>
          {!past.length && <p className="m-auto text-ink-2">{t(L, 'assistantHint')}</p>}
          {past.map((c) => <CommandMessages key={c.id} c={c} L={L} />)}
        </Scroller>
      )}
      {mic}
      {sheet && <VoiceSheet L={L} recording={rec.recording} sending={sending} cmd={cmd} error={error} acting={acting}
        onStop={() => rec.stop()} onAgain={() => listen()} onAnswer={() => listen(cmd!.id)} onType={(text) => void send({ text, replyTo: cmd!.id })} onClose={close} onAct={(op, id) => void act(op, id)} />}
    </ChatLayout>
  );
}

/** True while the sheet still has something to show or ask. */
const needsOwner = (status: string) => !['executed', 'partly_executed', 'answered', 'cancelled', 'superseded'].includes(status);
