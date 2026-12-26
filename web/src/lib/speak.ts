'use client';
// Reads a sentence of the screen aloud. The server makes the audio (POST /voice/speak). Only one sentence plays
// at a time, and if there is no sound for any reason the screen simply goes on without it.
import { isValidElement, useSyncExternalStore, type ReactNode } from 'react';
import { apiBlob, loadSession } from './api';

let playing: string | null = null, audio: HTMLAudioElement | null = null, turn = 0;
const listeners = new Set<() => void>();
const set = (text: string | null) => { playing = text; listeners.forEach((l) => l()); };

export function stopSpeaking() { turn++; audio?.pause(); audio = null; if (playing) set(null); }
/** Resolves when the sentence was read (true), or could not be read or was stopped (false). */
export async function speak(text: string): Promise<boolean> {
  stopSpeaking();
  const mine = turn;
  let url = '';
  try {
    const wav = await apiBlob(loadSession()?.role === 'customer' ? '/portal/speak' : '/voice/speak', { method: 'POST', json: { text } });
    if (mine !== turn) return false;
    url = URL.createObjectURL(wav);
    audio = new Audio(url);
    const ended = new Promise<boolean>((done) => { audio!.onended = () => done(true); audio!.onerror = () => done(false); audio!.onpause = () => done(audio?.ended ?? false); });
    await audio.play();
    set(text);
    return await ended;
  } catch { return false; } finally { if (url) URL.revokeObjectURL(url); if (mine === turn && playing) set(null); }
}
/** The sentence being read now, or null. */
export const useSpeaking = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => playing, () => null);

/** The words of what is on the screen, to read them. */
export function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : '';
}
