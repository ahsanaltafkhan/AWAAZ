'use client';
// First login of an owner: choose a language, then say the shop's name.
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Loader2, Mic, Square } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { LANGS, LANG_NAME, say, t, type Lang } from '@/lib/i18n';
import { useMe, usePageLanguage, useSavedLanguage, useSession } from '@/lib/session';
import { useRecorder } from '@/lib/recorder';
import { Button, IconButton } from '@/components/ui';

export default function Onboarding() {
  const router = useRouter(), qc = useQueryClient(), session = useSession();
  const me = useMe(session?.role === 'owner');
  const [L, setL] = useState<Lang | null>(null);
  const [name, setName] = useState('');
  const [typing, setTyping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (session === null) router.replace('/login/owner'); }, [session, router]);
  useEffect(() => { if (me.data?.business?.onboarded) router.replace('/owner'); }, [me.data, router]);

  const [saved] = useSavedLanguage(), words = L ?? saved;
  usePageLanguage(words);
  const run = useCallback(async (job: () => Promise<void>) => {
    setBusy(true); setError(null);
    try { await job(); } catch (e) {
      const code = e instanceof ApiError ? e.code : 'FAILED';
      setError(say(words, { code }));
      if (code !== 'NOT_CLEAR' && code !== 'NO_SPEECH') setTyping(true);   // mock mode or no service: let the tester type
    } finally { setBusy(false); }
  }, [words]);

  const rec = useRecorder(
    useCallback((wav: Blob) => void run(async () => {
      const form = new FormData();
      form.set('audio', wav, 'name.wav');
      setName((await api('/business/name/speech', { method: 'POST', body: form })).transcript);
    }), [run]),
    useCallback(() => { setError(say(words, { code: 'MIC_BLOCKED' })); setTyping(true); }, [words]),
  );

  return (
    <main lang={words} className="mx-auto flex min-h-dvh max-w-215 flex-col justify-center gap-9 p-6">
      <div className="grid gap-10 md:grid-cols-2">
        <section>
          <h1 className="mb-2 text-2xl font-bold">{t(words, 'chooseLanguage')}</h1>
          <div className="rounded-card bg-white px-3 shadow-card">
            {LANGS.map((l) => (
              <button key={l} type="button" lang={l} aria-pressed={l === L} onClick={() => void run(async () => { await api('/business/language', { method: 'PUT', json: { language: l } }); setL(l); })}
                className="flex min-h-18 w-full items-center justify-between border-t border-line px-4 text-xl font-semibold first:border-0">{LANG_NAME[l]}{l === L && <Check strokeWidth={2.6} aria-hidden />}</button>
            ))}
          </div>
        </section>
        <section className={L ? 'flex flex-col' : 'pointer-events-none flex flex-col opacity-30'} aria-disabled={!L}>
          <h2 className="mb-2 text-2xl font-bold">{t(words, 'sayShopName')}</h2>
          <div className="flex min-h-75 flex-1 flex-col items-center justify-center gap-5 rounded-card bg-white p-6 shadow-card">
            {busy ? <Loader2 className="size-16 animate-spin" aria-hidden />
              : rec.recording ? <button type="button" aria-label={t(words, 'finish')} onClick={() => rec.stop()} className="grid size-16 place-items-center rounded-full bg-ink text-white"><Square className="size-6 fill-current" aria-hidden /></button>
                : <IconButton look="main" size={64} icon={Mic} label={t(words, 'sayShopName')} disabled={!L} onClick={() => void rec.start()} />}
            {rec.recording && <p className="text-ink-2">{t(words, 'listening')}</p>}
            {name && !typing && <p className="text-center text-2xl font-semibold">{name}</p>}
            {typing && <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} dir="auto" aria-label={t(words, 'name')} className="h-14 w-full rounded-full bg-soft px-5 text-center text-xl" />}
            {error && <p role="alert" className="text-center">{error}</p>}
          </div>
        </section>
      </div>
      <Button size={58} className="w-full max-w-100 self-center" disabled={!L || !name.trim() || busy} onClick={() => void run(async () => {
        await api('/business/name', { method: 'PUT', json: { name: name.trim() } });
        await qc.invalidateQueries({ queryKey: ['me'] });
        router.replace('/owner');
      })}>{t(words, 'start')}</Button>
    </main>
  );
}
