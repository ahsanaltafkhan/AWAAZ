// The owner pressed one wrong row of a confirmation and said only that part again.
// The AI reads the new words, but only the value of that one part is taken from its answer; the rest stays.
import { setLine } from '../bills/bill.module';
import { AppError, Errors } from '../../platform/errors';
import { aiClient } from './aiClient';
import { CATALOGUE, validateIntent, type ValidatedAction } from './catalogue';
import { decide } from './pipeline';
import { PendingAction } from './voice.model';
import type { ResolvedAction } from './resolver';

const unclear = () => new AppError(422, 'NOT_CLEAR', 'I did not understand that part. Please say it again.');

/** Asks the AI for one action again, with `missing` as the open question. Returns its checked params. */
async function read(said: string, language: any, type: string, params: Record<string, unknown>, missing: string) {
  const { english } = await aiClient().translate(said, language);
  const { intent } = await aiClient().understand({ transcript: said, english, pending: { actions: [{ type, params }], missing: [missing], question: `Say the ${missing} again` } });
  const v = validateIntent(intent);
  const a = v.ok ? v.actions.find((x) => x.type === type) : undefined;
  if (!a || a.invalid.length) throw unclear();
  return a.params;
}

export async function sayAgain(cmd: any, part: string, said: string) {
  const [index, path] = [Number(part[0]), part.slice(2)];
  const actions = (cmd.intentActions as ValidatedAction[]).filter((a) => a.kind !== 'none');
  const action = actions[index];
  const shown = (cmd.actions as ResolvedAction[]).find((a) => a.index === index);
  if (!action || !shown) throw Errors.badRequest('Unknown part');
  const at = Number(/\[(\d+)\]/.exec(path)?.[1] ?? -1);

  let apply: () => Promise<unknown> | void;
  if (path.startsWith('bill[')) {
    const line = shown.items?.[at];
    if (!line?.lineId) throw Errors.badRequest('Unknown part');
    const item = (await read(said, cmd.language, 'bill.add', { items: [{ productName: line.name }] }, 'items[0].qty')).items?.[0];
    if (!item?.qty) throw unclear();
    const qty = item.unit === 'gram' && line.unit === 'kg' ? item.qty / 1000 : item.qty;
    apply = () => setLine(line.lineId!, qty);
  } else if (path.startsWith('items[')) {
    const items = action.params.items as Record<string, unknown>[] | undefined;
    if (!items?.[at]) throw Errors.badRequest('Unknown part');
    const { qty: _qty, unit: _unit, ...rest } = items[at];
    const item = (await read(said, cmd.language, 'bill.add', { items: [rest] }, 'items[0].qty')).items?.[0];
    if (!item?.qty) throw unclear();
    const other = item.productName !== rest.productName;   // "no, five onions": another item has its own price
    apply = () => { items[at] = { ...(other ? {} : rest), ...item }; delete action.params.amount; };
  } else {
    if (!Object.hasOwn(CATALOGUE[action.type].params, path)) throw Errors.badRequest('Unknown part');
    const { [path]: _old, ...rest } = action.params;
    const value = (await read(said, cmd.language, action.type, rest, path))[path];
    if (value === undefined) throw unclear();
    apply = () => { action.params[path] = value; };
  }

  // The old question must not be answerable any more before anything changes, so a "yes" at the same moment
  // either came first (then this stops here) or finds nothing to confirm.
  const taken = await PendingAction.findOneAndUpdate({ commandId: cmd._id, status: 'pending' }, { status: 'cancelled' });
  if (!taken) throw new AppError(409, 'NOT_AWAITING_CONFIRMATION', 'This command is not waiting for confirmation');
  await apply();
  const chosenBefore = path.startsWith('items[') ? `${index}:items[${at}].productName` : `${index}:${path}`;
  cmd.intentActions = actions;
  cmd.overrides = Object.fromEntries(Object.entries(cmd.overrides ?? {}).filter(([k]) => k !== chosenBefore));
  cmd.markModified('intentActions');
  cmd.markModified('overrides');
  await decide(cmd);
  return cmd;
}
