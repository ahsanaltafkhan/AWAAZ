'use client';
import { Keyboard, Mic, Square, Volume2 } from 'lucide-react';
import { t, type Lang, type Word } from '@/lib/i18n';
import { speak, stopSpeaking, useSpeaking } from '@/lib/speak';
import { Button, IconButton, useToggle } from './ui';

/** The round black microphone and an example of what can be said on this screen. */
export function VoiceBar({ L, example, recording, typing, onMic, onType }: { L: Lang; example: Word; recording?: boolean; typing: boolean; onMic: () => void; onType: (text: string) => void }) {
  const box = useToggle(), speaking = useSpeaking();
  return (
    <div className="sticky bottom-5 z-10 mt-auto flex flex-col items-center gap-2 pt-3.5">
      {typing && box.open && (
        <form className="flex w-full max-w-130 gap-2 rounded-full bg-white p-2 shadow-bar" onSubmit={(e) => {
          e.preventDefault();
          const input = e.currentTarget.elements.namedItem('text') as HTMLInputElement;
          if (input.value.trim()) onType(input.value.trim());
          input.value = '';
        }}>
          <input name="text" dir="auto" autoFocus autoComplete="off" aria-label={t(L, 'writeMessage')} data-testid="command-text" className="h-11 min-w-0 flex-1 rounded-full bg-soft px-5" />
          <Button type="submit" size={44}>{t(L, 'send')}</Button>
        </form>
      )}
      <div className="flex max-w-full items-center gap-3 rounded-[40px] sm:gap-4.5 bg-white p-2 shadow-bar">
        <IconButton look="main" size={64} icon={recording ? Square : Mic} label={t(L, recording ? 'finish' : 'press')} onClick={onMic} />
        <div className="flex min-w-0 flex-col sm:pe-6.5"><span className="text-[13px] text-ink-2">{t(L, recording ? 'listening' : 'holdAndSpeak')}</span><span className="text-[15px] leading-snug font-semibold sm:text-[17px]">{t(L, example)}</span></div>
        <IconButton size={52} icon={Volume2} label={t(L, 'hearExample')} aria-pressed={speaking === t(L, example)} onClick={() => (speaking ? stopSpeaking() : void speak(t(L, example)))} />
        {typing && <IconButton size={52} icon={Keyboard} label="Type instead (testing)" onClick={() => (box.open ? box.hide() : box.show())} />}
      </div>
    </div>
  );
}
