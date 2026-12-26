// A customer says what they want. The same AI steps as the owner's commands find the items, but only item names
// and quantities are read from the answer: whatever else it says, a customer can never cause an action.
import type { Language } from '../businesses/business.model';
import { findProductByName } from '../products/product.service';
import { aiClient } from '../voice/aiClient';
import { validateIntent } from '../voice/catalogue';
import { speechToText } from '../voice/speech';
import { inUnitOf } from '../voice/units';

const WITH_ITEMS = new Set(['bill.add', 'invoice.create']);
export async function basketFrom(said: { wav?: Buffer; text?: string }, language: Language) {
  const transcript = said.wav ? await speechToText(said.wav, language) : said.text!;
  const { english } = await aiClient().translate(transcript, language);
  const checked = validateIntent((await aiClient().understand({ transcript, english })).intent);
  const wanted = (checked.ok ? checked.actions : []).flatMap((a): { productName?: string; qty?: number; unit?: string }[] =>
    (WITH_ITEMS.has(a.type) ? a.params.items ?? [] : a.type === 'shopping.set' ? [a.params] : []));
  const lines: { productId: string; qty: number }[] = [], unknown: string[] = [];
  for (const w of wanted) {
    if (!w.productName) continue;
    const found = (await findProductByName(w.productName)).filter((p) => p.price != null && p.stockQty > 0);
    if (found.length !== 1) { unknown.push(w.productName); continue; }
    const qty = inUnitOf(w.qty ?? 1, w.unit, found[0].unit), id = String(found[0]._id), same = lines.find((l) => l.productId === id);
    if (same) same.qty += qty; else lines.push({ productId: id, qty });
  }
  return { transcript, lines, unknown };
}
