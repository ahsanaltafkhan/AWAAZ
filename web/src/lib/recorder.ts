'use client';
// Records the microphone and returns a 16 kHz mono WAV: small, made by every browser, and a format
// Gemini accepts. Stops itself just before the 30 second limit. The recording is never kept.
import { useCallback, useRef, useState } from 'react';

const MAX_MS = 29_000;

/** Calls `stop` when the speaker has finished: 1.2 seconds of quiet after speech, or nothing said for 6 seconds. */
function whenQuiet(stream: MediaStream, stop: (spoke: boolean) => void) {
  const ctx = new AudioContext(), meter = ctx.createAnalyser(), wave = new Float32Array(meter.fftSize);
  ctx.createMediaStreamSource(stream).connect(meter);
  const began = Date.now();
  let loudMs = 0, last = 0;
  const i = setInterval(() => {
    meter.getFloatTimeDomainData(wave);
    const loud = Math.sqrt(wave.reduce((a, x) => a + x * x, 0) / wave.length) > 0.02, now = Date.now();
    if (loud) { loudMs += 100; last = now; }
    const spoke = loudMs >= 200;
    if (spoke ? now - last > 1200 : now - began > 6000) stop(spoke);
  }, 100);
  return () => { clearInterval(i); void ctx.close(); };
}

export function useRecorder(onDone: (wav: Blob) => void, onBlocked: () => void) {
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const keep = useRef(true);

  const stop = useCallback((save = true) => {
    keep.current = save;
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }, []);

  /** With `untilQuiet` it stops by itself after the answer, and a recording without speech is thrown away. */
  const start = useCallback(async (untilQuiet = false) => {
    keep.current = true;
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch { onBlocked(); return; }
    const r = new MediaRecorder(stream), chunks: Blob[] = [];
    const timer = setTimeout(() => stop(), MAX_MS);
    const quiet = untilQuiet ? whenQuiet(stream, (spoke) => stop(spoke)) : null;
    r.ondataavailable = (e) => chunks.push(e.data);
    r.onstop = async () => {
      clearTimeout(timer);
      quiet?.();
      stream.getTracks().forEach((track) => track.stop());
      setRecording(false);
      if (keep.current) onDone(await toWav(new Blob(chunks, { type: r.mimeType })));
    };
    recorder.current = r;
    r.start();
    setRecording(true);
  }, [onDone, onBlocked, stop]);

  return { recording, start, stop };
}

async function toWav(blob: Blob): Promise<Blob> {
  const rate = 16_000, ctx = new AudioContext();
  const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  await ctx.close();
  const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * rate), rate);   // resample to 16 kHz mono
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const samples = (await offline.startRendering()).getChannelData(0);
  // 44-byte WAV header, then the samples as 16-bit numbers.
  const v = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const word = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); word(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  word(36, 'data'); v.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
  return new Blob([v], { type: 'audio/wav' });
}
