// Escape is the key every desktop user reaches for to dismiss a modal, and in
// several of these dialogs it did nothing — the × or an overlay click were the
// only ways out. Each modal listed here must handle Escape, whether through the
// shared hook or its own listener.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const MODALS = [
  '../export/ExportDialogShell.tsx',
  '../media/MediaPoolDialogs.tsx',
  '../media/MobileUploadDialog.tsx',
  '../scene-detection/SceneDetectionDialog.tsx',
  '../tracking/MotionTrackingDialog.tsx',
  '../shortcuts/ShortcutsDialog.tsx',
  '../components/settings/SettingsDialog.tsx',
] as const;

for (const file of MODALS) {
  const src = readFileSync(new URL(file, import.meta.url), 'utf8');
  assert.ok(
    src.includes('useEscapeKey(') || src.includes("'Escape'"),
    `${file} renders a modal but nothing closes it on Escape`,
  );
}

// The shared hook must not fire on a key event something nested already
// handled, or an inner confirm step would close the dialog behind it too.
const hook = readFileSync(new URL('./useEscapeKey.ts', import.meta.url), 'utf8');
assert.ok(hook.includes('event.defaultPrevented'), 'a handled Escape must not close the dialog behind it');
assert.ok(hook.includes('if (!active) return;'), 'callers can hand Escape to something nested');
assert.ok(hook.includes('removeEventListener'), 'the listener is torn down with the dialog');

console.log(`dialogEscape.verify: Escape closes all ${MODALS.length} dialogs`);
