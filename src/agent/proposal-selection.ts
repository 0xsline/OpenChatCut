import { replayActions } from '../editor/store';
import type { ProjectDoc } from '../editor/types';
import type { Operation } from './proposal';

/** Review order matters, regardless of the order the user ticked the rows. */
export function replaySelection(base: ProjectDoc, chosen: readonly Operation[]) {
  if (!chosen.length) throw new Error('No operations selected');
  let doc = base;
  for (const op of chosen) {
    const next = replayActions(doc, op.actions);
    if (op.actions.length && next === doc) throw new Error('Missing prerequisite for ' + op.tool);
    doc = next;
  }
  return doc;
}
