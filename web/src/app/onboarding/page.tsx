'use client';
// First owner login: (1) language, each shown in its own script; (2) the shop name, SPOKEN and
// transcribed in that language, then confirmed on screen. Typing appears only as a testing fallback
// when the AI service runs in mock mode (no speech model loaded).
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { Check, RotateCcw } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { LANGS, LANG_INFO, t, type Lang } from '@/lib/i18n';
import { useMe, useSession } from '@/lib/session';
import { useRecorder } from '@/lib/recorder';
import { MicButton } from '@/components/MicButton';
import { Button, Card, ErrorNote, Pill, Spinner, cx } from '@/components/ui';

export default function Onboarding() {
  const router = useRouter();
  const qc = useQueryClient();
  const session = useSession();
  const me = useMe(Boolean(session));
  const [lang, setLang] = useState<Lang | null>(null);
  const [heard, setHeard] = useState<{ display: string; transcript: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState('');

  useEffect(() => { if (session === null) router.replace('/login/owner'); }, [session, router]);
  useEffect(() => {
    if (me.data?.business?.onboarded) router.replace('/owner');
    if (me.data?.business?.language && !lang) setLang(me.data.business.language);
  }, [me.data, lang, router]);

  async function chooseLanguage(l: Lang) {
    setError(null);
    await api('/business/language', { method: 'PUT', json: { language: l } });
    setLang(l);
  }

  const onAudio = useCallback(async (blob: Blob) => {
    setBusy(true); setError(null);
    try {
      const form = new FormData();
      form.set('audio', blob, 'name');
      const r = await api('/business/name/speech', { method: 'POST', body: form });
      setHeard({ display: r.display, transcript: r.transcript });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'AUDIO_NOT_AVAILABLE_IN_MOCK') setTyping(true);
      else setError(e instanceof ApiError ? e.message : 'Error');
    } finally { setBusy(false); }
  }, []);
  const rec = useRecorder(onAudio);

  async function saveName(name: string, transcript: string) {
    setBusy(true);
    try {
      await api('/business/name', { method: 'PUT', json: { name, transcript } });
      await qc.invalidateQueries({ queryKey: ['me'] });
      router.replace('/owner');
    } catch (e) { setError(e instanceof ApiError ? e.message : 'Error'); setBusy(false); }
  }

  const L = lang ?? 'ur';
  return (
    <main dir="rtl" className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-8 p-6 pt-12">
      <div className="flex items-center gap-3">
        <Pill tone={lang ? 'ink' : 'accent'}>1</Pill><span className="h-px flex-1 bg-line" /><Pill tone={lang ? 'accent' : 'muted'}>2</Pill>
      </div>

      {!lang ? (
        <section className="flex flex-col gap-6">
          <h1 className="heading-script text-4xl">زبان چنیں <span className="num text-lg text-ink-3">· Choose language</span></h1>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {LANGS.map((l) => (
              <button key={l} onClick={() => void chooseLanguage(l)}
                className="flex min-h-28 flex-col items-start justify-between rounded-[var(--radius-card)] bg-surface p-5 text-start shadow-[var(--shadow-card)] transition hover:bg-muted focus-visible:bg-accent-soft">
                <span className="heading-script text-3xl">{LANG_INFO[l].native}</span>
                <span className="num text-sm text-ink-3">{LANG_INFO[l].english}{!LANG_INFO[l].voice && ' · voice not yet'}</span>
              </button>
            ))}
          </div>
        </section>
      ) : (
        <section className="flex flex-col gap-6">
          <div className="flex items-center justify-between">
            <h1 className="heading-script text-4xl">{t(L, 'sayBusinessName')}</h1>
            <button className="text-sm text-ink-3 underline" onClick={() => { setLang(null); setHeard(null); }}>{LANG_INFO[L].native}</button>
          </div>
          {!LANG_INFO[L].voice && <ErrorNote text={t(L, 'voiceNotSupported')} />}
          <Card className="flex flex-col items-center gap-6 py-10">
            {heard ? (
              <>
                <p className="text-ink-3">{t(L, 'isThisRight')}</p>
                <p className="heading-script text-4xl">{heard.display}</p>
                <div className="flex gap-3">
                  <Button onClick={() => void saveName(heard.display, heard.transcript)} loading={busy}><Check className="size-5" aria-hidden />{t(L, 'confirm')}</Button>
                  <Button tone="outline" onClick={() => setHeard(null)}><RotateCcw className="size-5" aria-hidden />{t(L, 'tryAgain')}</Button>
                </div>
              </>
            ) : (
              <MicButton
                phase={busy ? 'busy' : rec.state === 'recording' ? 'recording' : 'idle'}
                label={busy ? t(L, 'understanding') : rec.state === 'recording' ? t(L, 'listening') : t(L, 'tapToSpeak')}
                onPress={() => (rec.state === 'recording' ? rec.stop() : void rec.start())}
                elapsedMs={rec.elapsed} maxMs={rec.maxMs}
              />
            )}
            {rec.state === 'denied' && <ErrorNote text={t(L, 'micDenied')} />}
            {busy && !heard && <Spinner />}
          </Card>
          {(typing || rec.state === 'denied' || rec.state === 'unsupported') && !heard && (
            <Card tone="frame" className={cx('flex flex-col gap-3')}>
              <p className="num text-sm text-ink-3">Testing mode: the AI service runs without the speech model. Type the name in {LANG_INFO[L].english} script.</p>
              <div className="flex gap-2">
                <input value={typed} onChange={(e) => setTyped(e.target.value)} className="h-12 flex-1 rounded-2xl bg-surface px-4 text-xl outline-none ring-1 ring-line focus:ring-ink" />
                <Button disabled={!typed.trim()} onClick={() => setHeard({ display: typed.trim(), transcript: typed.trim() })}>{t(L, 'send')}</Button>
              </div>
            </Card>
          )}
          {error && <ErrorNote text={error} />}
        </section>
      )}
    </main>
  );
}
