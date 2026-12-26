// Orders, as both the owner's and the customer's page read them.
import type { Word } from './i18n';

export type OrderStatus = 'new' | 'accepted' | 'ready' | 'onway' | 'delivered' | 'refused' | 'cancelled';
export interface OrderLine { productId: string; name: string; unit: string; image: string | null; qty: number; unitPrice: number; finished: boolean; total: number }
export interface Order {
  id: string; shopId: string; customerId: string; customerName: string; status: OrderStatus; deliver: 'home' | 'pickup'; pay: 'khata' | 'cash'; address: string | null; reason: string | null;
  createdAt: string; lines: OrderLine[]; total: number; due?: number;
}
export const isOpen = (o: Order) => ['new', 'accepted', 'ready', 'onway'].includes(o.status);
/** "Order is on the way", also the title of the message in the chat. */
export const orderSays = (s: string) => `os_${s}` as Word;
export const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Asia/Karachi', hour: 'numeric', minute: '2-digit' });

/** A soft two-note sound for a new order. Browsers allow it only after the page was pressed once; until then it is silent. */
export function chime() {
  try {
    const ctx = new AudioContext(), now = ctx.currentTime;
    [660, 880].forEach((hz, i) => {
      const tone = ctx.createOscillator(), volume = ctx.createGain();
      tone.frequency.value = hz;
      volume.gain.setValueAtTime(0, now + i * 0.18);
      volume.gain.linearRampToValueAtTime(0.12, now + i * 0.18 + 0.03);
      volume.gain.exponentialRampToValueAtTime(0.001, now + i * 0.18 + 0.5);
      tone.connect(volume).connect(ctx.destination);
      tone.start(now + i * 0.18); tone.stop(now + i * 0.18 + 0.5);
    });
    setTimeout(() => void ctx.close(), 1200);
  } catch { /* no sound on this device */ }
}
