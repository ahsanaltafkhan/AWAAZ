'use client';
// The one big orange microphone. Tap to talk, tap again to stop (stops by itself at 30 s).
import { Loader2, Mic, Square } from 'lucide-react';
import { cx } from './ui';

export type MicPhase = 'idle' | 'recording' | 'busy';

export function MicButton({ phase, label, onPress, elapsedMs = 0, maxMs = 30_000, disabled }: {
  phase: MicPhase; label: string; onPress: () => void; elapsedMs?: number; maxMs?: number; disabled?: boolean;
}) {
  const pct = Math.min(100, (elapsedMs / maxMs) * 100);
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative grid place-items-center">
        {phase === 'recording' && <span className="pulse-ring absolute size-28 rounded-full bg-accent" aria-hidden />}
        <button
          type="button" onClick={onPress} disabled={disabled || phase === 'busy'} aria-label={label} aria-pressed={phase === 'recording'}
          className={cx(
            'relative grid size-28 place-items-center rounded-full shadow-[var(--shadow-mic)] transition active:scale-95 disabled:opacity-60',
            phase === 'recording' ? 'bg-ink text-accent' : 'bg-accent text-ink hover:brightness-95',
          )}
        >
          {phase === 'busy' ? <Loader2 className="size-10 animate-spin" aria-hidden />
            : phase === 'recording' ? <Square className="size-9 fill-current" aria-hidden />
            : <Mic className="size-11" aria-hidden />}
        </button>
      </div>
      <span className="text-lg font-medium">{label}</span>
      {phase === 'recording' && (
        <div className="h-1.5 w-40 overflow-hidden rounded-full bg-frame" aria-hidden>
          <div className="h-full bg-accent transition-[width]" style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}
