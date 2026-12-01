// Keyboard handling for the open `/` skill menu, split out of ChatComposer.tsx
// to keep the component under the 500-line source ceiling.
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { SkillDefinition } from '../../agent/skills/skill-types';

export interface ComposerSlashKeyContext {
  readonly matches: readonly SkillDefinition[];
  readonly index: number;
  readonly sendShortcut: boolean;
  setIndex(update: (index: number) => number): void;
  activate(skill: SkillDefinition): void;
  close(): void;
}

/**
 * Consume the keys the slash menu owns. Enter/Tab never fall through to
 * submitting the raw command text, even when there are zero matches.
 * Returns true when the event was handled.
 */
export function handleComposerSlashKeyDown(
  event: Pick<ReactKeyboardEvent, 'key' | 'preventDefault'>,
  context: ComposerSlashKeyContext,
): boolean {
  const count = context.matches.length;
  if (event.key === 'ArrowDown' && count > 0) {
    event.preventDefault();
    context.setIndex((index) => (index + 1) % count);
    return true;
  }
  if (event.key === 'ArrowUp' && count > 0) {
    event.preventDefault();
    context.setIndex((index) => (index <= 0 ? count - 1 : index - 1));
    return true;
  }
  if (context.sendShortcut || event.key === 'Tab') {
    event.preventDefault();
    if (count > 0) context.activate(context.matches[Math.max(0, context.index)]!);
    return true;
  }
  if (event.key === 'Escape') {
    context.close();
    return true;
  }
  return false;
}
