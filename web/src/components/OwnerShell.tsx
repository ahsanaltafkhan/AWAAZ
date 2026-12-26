'use client';
// Everything the five owner pages share: login check, navbar, live updates, and one microphone.
// A page draws <VoiceBar/> and tells the shell which customer is open; the shell listens, asks and confirms.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Keyboard, Mic } from 'lucide-react';
import { api, ApiError, logout } from '@/lib/api';
import { num, t, type Lang, type Word } from '@/lib/i18n';
import { useMe, useSession } from '@/lib/session';
import { useRecorder } from '@/lib/recorder';
import { useSocketEvent } from '@/lib/socket';
import type { Chat } from './chat';
import { CommandMessages, VoiceSheet, isBusy, type Command } from './command';
import { Navbar } from './Navbar';
import { Button, IconButton, Loaded, Popover, cx, useToggle } from './ui';

interface Shell { L: Lang; shopName: string; listen: () => void; type: (text: string) => void; typing: boolean; setCustomer: (id: string | null) => void; done: (text?: string) => void;
  /** The same change as a voice command, asked with a button: opens the confirmation. */
  ask: (type: string, params: object, ids?: { customerId?: string; productId?: string }) => void }
const ShellContext = createContext<Shell | null>(null);
export const useShell = () => useContext(ShellContext)!;

const WAITING = ['awaiting_confirmation', 'needs_clarification', 'needs_choice'];
const FINISHED = ['executed', 'partly_executed', 'cancelled', 'superseded'];   // the sheet has nothing more to show

export function OwnerShell({ children }: { children: ReactNode }) {
  const session = useSession(), router = useRouter(), path = usePathname(), qc = useQueryClient();
  const isOwner = session?.role === 'owner';
  const me = useMe(isOwner);
  const business = me.data?.business;
  const L: Lang = business?.language ?? 'ur';
  useEffect(() => {
    if (session === null || (session && !isOwner)) router.replace('/login/owner');
    else if (business && !business.onboarded) router.replace('/onboarding');
  }, [session, isOwner, business, router]);

  const chats = useQuery({ queryKey: ['chats'], queryFn: () => api<{ items: Chat[] }>('/chats'), enabled: isOwner });
  const refresh = useCallback(() => { void qc.invalidateQueries(); }, [qc]);   // only what is on screen is fetched again
  useSocketEvent('message', refresh);
  useSocketEvent('business.updated', refresh);

  // ---- one voice command at a time
  const [sheet, setSheet] = useState(false);
  const [cmd, setCmd] = useState<Command | null>(null);
  const [error, setError] = useState<{ code: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [acting, setActing] = useState(false);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [micBlocked, setMicBlocked] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const customer = useRef<string | null>(null);
  const setCustomer = useCallback((id: string | null) => { customer.current = id; }, []);
  const done = useCallback((text?: string) => setToast(text ?? t(L, 'executed')), [L]);
  useEffect(() => { if (!toast) return; const i = setTimeout(() => setToast(null), 2500); return () => clearTimeout(i); }, [toast]);

  // Updates can arrive by reply or by socket, in any order: keep the newest.
  const receive = useCallback((c: Command) => {
    setCmd((old) => (!old || c.createdAt > old.createdAt || (c.id === old.id && c.updatedAt >= old.updatedAt) ? c : old));
  }, []);
  useSocketEvent('command.status', receive);
  // If a live update is missed, ask again every 3 seconds until the command is finished.
  useEffect(() => {
    if (!cmd || !isBusy(cmd)) return;
    const i = setInterval(() => { void api<Command>(`/voice/commands/${cmd.id}`).then(receive).catch(() => undefined); }, 3000);
    return () => clearInterval(i);
  }, [cmd, receive]);

  const fail = (e: unknown) => setError({ code: e instanceof ApiError ? e.code : 'FAILED' });
  const send = useCallback(async (input: { audio?: Blob; text?: string; replyTo?: string }) => {
    setSending(true); setError(null); setSheet(true);
    try {
      const form = new FormData();
      if (input.audio) form.set('audio', input.audio, 'command.wav');
      if (input.text) form.set('text', input.text);
      const target = input.replyTo ?? replyTo;
      if (target) form.set('replyTo', target);
      if (customer.current) form.set('customerId', customer.current);
      receive(await api<Command>('/voice/commands', { method: 'POST', body: form }));
    } catch (e) { fail(e); } finally { setSending(false); setReplyTo(null); }
  }, [replyTo, receive]);
  const ask = useCallback<Shell['ask']>(async (type, params, ids) => {
    setSending(true); setError(null); setCmd(null); setSheet(true);
    try { receive(await api<Command>('/voice/actions', { method: 'POST', json: { type, params, ...ids } })); } catch (e) { fail(e); } finally { setSending(false); }
  }, [receive]);
  // The recorder keeps the callback it was started with. Going through a ref makes it use the latest
  // send(), so an answer to a question keeps its replyTo (the state changes after start() is called).
  const latestSend = useRef(send);
  latestSend.current = send;
  const rec = useRecorder(
    useCallback((audio: Blob) => void latestSend.current({ audio }), []),
    useCallback(() => { setSheet(true); setError({ code: 'MIC_BLOCKED' }); setMicBlocked(true); }, []),
  );
  const listen = (answerTo: string | null = null) => { setError(null); setCmd(answerTo ? cmd : null); setReplyTo(answerTo); setSheet(true); void rec.start(); };
  async function act(op: 'confirm' | 'cancel' | 'choose', optionId?: string) {
    setActing(true);
    try { receive(await api<Command>(`/voice/commands/${cmd!.id}/${op}`, { method: 'POST', json: optionId ? { optionId } : {} })); } catch (e) { fail(e); } finally { setActing(false); }
  }
  function close() {
    rec.stop(false);
    setSheet(false); setError(null);
    if (cmd && WAITING.includes(cmd.status)) void act('cancel');
  }

  // A finished command closes the sheet. In the khata, the customer it was about is opened.
  useEffect(() => {
    if (!sheet || !cmd || rec.recording || sending || !FINISHED.includes(cmd.status)) return;
    setSheet(false);
    refresh();
    if (cmd.status !== 'executed') return;
    const change = cmd.results?.find((r) => r.ref?.change)?.ref.change;
    done(change ? `${t(L, 'giveBack')} ${num(change)}` : undefined);
    const id = cmd.results?.find((r) => r.ref?.customerId)?.ref.customerId;
    if (id && path === '/owner/khata') router.replace(`/owner/khata?customer=${id}`);
  }, [cmd, sheet, rec.recording, sending, refresh, done, path, router, L]);

  const latestListen = useRef(listen);
  latestListen.current = listen;
  const typing = !!me.data?.typing || micBlocked;
  const shell = useMemo<Shell>(() => ({
    L, shopName: business?.name ?? '', typing, setCustomer, done, ask, listen: () => latestListen.current(), type: (text) => void latestSend.current({ text }),
  }), [L, business?.name, typing, setCustomer, done, ask]);
  const history = useToggle();

  if (!business?.onboarded) return null;
  return (
    <ShellContext value={shell}>
      <div lang={L} dir="ltr" className="flex min-h-dvh flex-col">
        <Navbar L={L} shopName={business.name ?? ''} path={path} chats={chats.data?.items ?? []} onHistory={history.show}
          onSignOut={() => void logout().then(() => router.replace('/'))}
          onPick={(language) => void api('/business/language', { method: 'PUT', json: { language } }).then(() => qc.invalidateQueries({ queryKey: ['me'] }))} />
        <div className="flex flex-1 flex-wrap gap-6 px-6 py-5">{children}</div>
      </div>
      {sheet && <VoiceSheet L={L} recording={rec.recording} sending={sending} cmd={cmd} error={error} acting={acting}
        onStop={() => rec.stop()} onAgain={() => listen()} onAnswer={() => listen(cmd!.id)} onType={(text) => void send({ text, replyTo: cmd!.id })} onClose={close} onAct={(op, id) => void act(op, id)} />}
      {toast && <p role="status" dir="rtl" className="fixed bottom-28 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-ink px-6 py-3 font-semibold text-white shadow-dialog"><Check className="size-5" aria-hidden />{toast}</p>}
      <History L={L} open={history.open} onClose={history.hide} />
    </ShellContext>
  );
}

/** What the owner said before, and what happened. */
function History({ L, open, onClose }: { L: Lang; open: boolean; onClose: () => void }) {
  const list = useQuery({ queryKey: ['commands'], queryFn: () => api<{ items: Command[] }>('/voice/commands'), enabled: open });
  return (
    <Popover open={open} onClose={onClose} label={t(L, 'history')} className="w-115">
      <div dir="rtl" lang={L} className="flex flex-col gap-2.5">
        <h2 className="text-xl font-semibold">{t(L, 'history')}</h2>
        <Loaded L={L} query={list} empty={(d) => !d.items.length && t(L, 'nothingYet')}>
          {(d) => d.items.filter((c) => !isBusy(c) && !WAITING.includes(c.status)).map((c) => <CommandMessages key={c.id} c={c} L={L} />)}
        </Loaded>
      </div>
    </Popover>
  );
}

// ---------------------------------------------------------------- page parts
/** The middle column. The voice bar stays at its bottom. */
export const Main = ({ children, example }: { children: ReactNode; example: Word }) => (
  <main dir="rtl" className="flex min-h-[calc(100dvh-116px)] min-w-0 flex-[999_1_500px] flex-col gap-4">{children}<VoiceBar example={example} /></main>
);
/** A side column as high as the window, with its own scrolling. */
export const Side = ({ children, basis, className, label }: { children: ReactNode; basis: number; className?: string; label: string }) => (
  <aside dir="rtl" aria-label={label} style={{ flexBasis: basis }} className={cx('flex min-w-0 grow flex-col rounded-card bg-white shadow-card lg:sticky lg:top-24 lg:h-[calc(100dvh-116px)] lg:self-start', className)}>{children}</aside>
);

/** The round black microphone and an example of what can be said on this screen. */
function VoiceBar({ example }: { example: Word }) {
  const { L, listen, typing, type } = useShell();
  const box = useToggle();
  return (
    <div className="sticky bottom-5 z-10 mt-auto flex flex-col items-center gap-2 pt-3.5">
      {typing && box.open && (
        <form className="flex w-full max-w-130 gap-2 rounded-full bg-white p-2 shadow-bar" onSubmit={(e) => {
          e.preventDefault();
          const input = e.currentTarget.elements.namedItem('text') as HTMLInputElement;
          if (input.value.trim()) type(input.value.trim());
          input.value = '';
        }}>
          <input name="text" dir="auto" autoFocus autoComplete="off" aria-label={t(L, 'writeMessage')} data-testid="command-text" className="h-11 min-w-0 flex-1 rounded-full bg-soft px-5" />
          <Button type="submit" size={44}>{t(L, 'send')}</Button>
        </form>
      )}
      <div className="flex max-w-full items-center gap-4.5 rounded-[40px] bg-white p-2 shadow-bar">
        <IconButton look="main" size={64} icon={Mic} label={t(L, 'press')} onClick={listen} />
        <div className="flex min-w-0 flex-col pe-6.5"><span className="text-[13px] text-ink-2">{t(L, 'holdAndSpeak')}</span><span className="text-[17px] font-semibold">{t(L, example)}</span></div>
        {typing && <IconButton size={52} icon={Keyboard} label="Type instead (testing)" onClick={() => (box.open ? box.hide() : box.show())} />}
      </div>
    </div>
  );
}
