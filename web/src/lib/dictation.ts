'use client';
// Say it instead of typing it: records, sends the recording for speech-to-text only, and gives back the words.
import { useCallback, useRef, useState } from 'react';
import { api, ApiError, loadSession } from './api';
import type { Lang } from './i18n';
import { useRecorder } from './recorder';

export function useDictation(L: Lang, onText: (text: string) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ code: string } | null>(null);
  const latest = useRef({ L, onText });
  latest.current = { L, onText };
  const rec = useRecorder(useCallback(async (audio: Blob) => {
    setBusy(true);
    try {
      const form = new FormData();
      form.set('audio', audio, 'speech.wav');
      const customer = loadSession()?.role === 'customer';
      if (customer) form.set('language', latest.current.L);   // the shop's own language is known to the server
      latest.current.onText((await api<{ transcript: string }>(customer ? '/portal/speech' : '/voice/speech', { method: 'POST', body: form })).transcript);
    } catch (e) { setError({ code: e instanceof ApiError ? e.code : 'FAILED' }); } finally { setBusy(false); }
  }, []), useCallback(() => setError({ code: 'MIC_BLOCKED' }), []));
  return { recording: rec.recording, busy, error, toggle: () => { setError(null); if (rec.recording) rec.stop(); else void rec.start(); } };
}
