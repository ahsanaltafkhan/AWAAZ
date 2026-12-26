'use client';
// The customer's app: shops on the left, the chat with one shop on the right. The customer may type.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Mic, Send, Square } from 'lucide-react';
import { api, logout } from '@/lib/api';
import { LANGS, num, say, t, type Lang } from '@/lib/i18n';
import { useRecorder } from '@/lib/recorder';
import { useSession } from '@/lib/session';
import { useSocketEvent } from '@/lib/socket';
import { ChatHeader, ChatLayout, ChatRow, Conversation, VoiceMessage, lastLine, type Chat } from '@/components/chat';
import { Menu } from '@/components/Menu';

const LANG_KEY = 'kiryana.lang';

export default function PortalPage() {
  const session = useSession(), router = useRouter(), qc = useQueryClient();
  const isCustomer = session?.role === 'customer';
  useEffect(() => { if (session === null || (session && !isCustomer)) router.replace('/login/customer'); }, [session, isCustomer, router]);

  const [L, setL] = useState<Lang>('ur');
  useEffect(() => { const saved = localStorage.getItem(LANG_KEY) as Lang; if (LANGS.includes(saved)) setL(saved); }, []);
  const [open, setOpen] = useState<string | null>(null);
  const [showChat, setShowChat] = useState(false);
  const [text, setText] = useState('');
  const [failed, setFailed] = useState(false);

  // The customer speaks: the words go into the message box. They are never sent by themselves.
  const latestLang = useRef(L);
  latestLang.current = L;
  const heard = useCallback(async (audio: Blob) => {
    setFailed(false);
    try {
      const form = new FormData();
      form.set('audio', audio, 'speech.wav');
      form.set('language', latestLang.current);
      setText((await api<{ transcript: string }>('/portal/speech', { method: 'POST', body: form })).transcript);
    } catch { setFailed(true); }
  }, []);
  const rec = useRecorder(heard, useCallback(() => setFailed(true), []));

  const chats = useQuery({ queryKey: ['chats'], queryFn: () => api<{ items: Chat[] }>('/portal/chats'), enabled: isCustomer });
  useSocketEvent('message', useCallback(() => { for (const k of ['chats', 'messages']) void qc.invalidateQueries({ queryKey: [k] }); }, [qc]));

  if (!isCustomer) return null;
  const items = chats.data?.items ?? [];
  const chat = items.find((c) => c.id === open) ?? items[0];

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setFailed(false);
    try { await api(`/portal/chats/${chat.id}/messages`, { method: 'POST', json: { text } }); setText(''); } catch { setFailed(true); }
  }

  return (
    <ChatLayout L={L} chatOpen={showChat} sidebar={(
      <>
        <div className="flex items-center justify-between px-3">
          <h1 className="text-[22px] font-bold">{t(L, 'appName')}</h1>
          <Menu L={L} onPick={(l) => { setL(l); localStorage.setItem(LANG_KEY, l); }} onSignOut={() => void logout().then(() => router.replace('/'))} />
        </div>
        <div className="flex flex-col rounded-2xl bg-soft px-4.5 pt-2 pb-4"><span className="text-[13px] text-ink-2">{t(L, 'youOwe')}</span><span className="num self-start text-[32px] leading-tight font-semibold tracking-tight">{num(items.reduce((a, c) => a + c.due, 0))}</span></div>
        <nav className="flex flex-col gap-0.5">
          {items.map((c) => <ChatRow key={c.id} name={c.name} last={lastLine(c.last, L)} at={c.last?.createdAt} unread={c.unread} due={c.due} active={chat?.id === c.id} onOpen={() => { setOpen(c.id); setShowChat(true); }} />)}
          {chats.data && !items.length && <p className="py-8 text-center text-ink-2">{t(L, 'nothingYet')}</p>}
        </nav>
      </>
    )}>
      {chat && (
        <>
          <ChatHeader L={L} name={chat.name} due={chat.due} onBack={() => setShowChat(false)} />
          <Conversation base="/portal/chats" chat={chat} me="customer" L={L} />
          <div className="mx-auto w-full max-w-215 shrink-0 px-4 pt-3 md:px-8"><VoiceMessage L={L} base="/portal/chats" chatId={chat.id} /></div>
          <form onSubmit={(e) => void send(e)} className="mx-auto flex w-full max-w-215 shrink-0 flex-wrap items-center gap-3 px-4 pt-3 pb-6 md:px-8">
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={500} dir="auto" autoComplete="off" aria-label={t(L, 'writeMessage')} placeholder={t(L, 'writeMessage')} className="h-13 min-w-0 flex-1 rounded-full bg-soft px-5" />
            <button type="button" aria-label={t(L, 'press')} onClick={() => (rec.recording ? rec.stop() : void rec.start())} className="grid size-13 place-items-center rounded-full bg-soft">
              {rec.recording ? <Square className="size-5 fill-current" aria-hidden /> : <Mic className="size-5" aria-hidden />}
            </button>
            <button aria-label={t(L, 'send')} className="grid size-13 place-items-center rounded-full bg-ink text-white"><Send className="size-5 -scale-x-100" aria-hidden /></button>
            {failed && <p role="alert" className="w-full text-sm">{say(L, { code: 'FAILED' })}</p>}
          </form>
        </>
      )}
    </ChatLayout>
  );
}
