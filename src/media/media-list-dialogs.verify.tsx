import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement, isValidElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import postcss from 'postcss';
import { parse } from '@babel/parser';
import { transformSync } from 'esbuild';
import { resolveMediaPoolShortcut } from './mediaPoolShortcutScope';

// Evaluate the actual pool handlers without mounting the editor or opening user data.
const panel = await readFile(new URL('./MediaPoolPanel.tsx', import.meta.url), 'utf8');
function handler(name: string, bindings: Record<string, unknown> = {}, code = panel) {
  const source = parse(code, { sourceType: 'module', plugins: ['typescript', 'jsx'] });
  let expression: { start: number; end: number } | undefined;
  function visit(node: unknown) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    const item = node as Record<string, any>;
    if (item.type === 'JSXAttribute' && item.name?.name === name) expression = item.value?.expression;
    if (item.type === 'VariableDeclarator' && item.id?.name === name) {
      expression = item.init?.type === 'CallExpression' ? item.init.arguments[0] : item.init;
    }
    if (item.type === 'FunctionDeclaration' && item.id?.name === name) expression = item as typeof expression;
    Object.values(item).forEach(visit);
  }
  visit(source);
  assert.ok(expression, `Missing pool handler ${name}`);
  const js = transformSync(`(${code.slice(expression.start, expression.end)})`, { loader: 'tsx', target: 'esnext' }).code;
  return new Function(...Object.keys(bindings), `return ${js}`)(...Object.values(bindings));
}

let poolFocus = 0;
const pointerCapture = handler('onPointerDownCapture');
for (const part of ['title', 'detail', 'list blank space', 'scrollbar', 'backdrop']) {
  pointerCapture({
    target: { closest: (selector: string) => selector.includes('.cc-modal-backdrop') ? {} : null },
    currentTarget: { focus: () => poolFocus++ },
  });
  assert.equal(poolFocus, 0, `Clicking modal ${part} must not steal focus, including through React portals`);
}
pointerCapture({ target: { closest: () => null }, currentTarget: { focus: () => poolFocus++ } });
assert.equal(poolFocus, 1, 'Normal pool blank-space clicks should still focus the pool');

let poolActions = 0;
const shortcuts = handler('handleMediaPoolKeyDown', {
  resolveMediaPoolShortcut, setSelected: () => poolActions++, visibleIds: ['a'],
  selectedAssets: [{ id: 'a' }], setAssetClipboard: () => poolActions++,
  assetClipboard: [{ id: 'copy' }], onPasteAssets: () => poolActions++,
  requestRemoveAssets: () => poolActions++, currentFolderId: undefined,
});
for (const key of ['Delete', 'Backspace', 'Escape', 'a', 'c', 'v']) {
  const mod = key.length === 1;
  shortcuts({ key, ctrlKey: mod, target: { closest: (selector: string) => selector.includes('.cc-modal-backdrop') ? {} : null },
    stopPropagation() {}, preventDefault() {} });
}
assert.equal(poolActions, 0, 'Modal targets must never dispatch media-pool shortcuts, even through a portal');
shortcuts({ key: 'Delete', target: { closest: () => null }, stopPropagation() {}, preventDefault() {} });
assert.equal(poolActions, 1, 'Pool Delete still works outside a modal');
handler('onContextMenuCapture')({ target: { closest: (selector: string) => selector.includes('.cc-modal-backdrop') ? {} : null } });

// SSR provides a legal hook dispatcher while exposing the actual JSX handlers.
function expand(node: any): any {
  if (Array.isArray(node)) return node.map(expand);
  if (!isValidElement(node)) return node;
  const element = node as any;
  if (typeof element.type === 'function') {
    let result: unknown;
    renderToStaticMarkup(createElement(function capture() { result = element.type(element.props); return null; }));
    return expand(result);
  }
  return { ...element, props: { ...element.props, children: expand(element.props.children) } };
}
function nodes(tree: any, predicate: (node: any) => boolean): any[] {
  if (Array.isArray(tree)) return tree.flatMap((child) => nodes(child, predicate));
  if (!tree || typeof tree !== 'object' || !tree.props) return [];
  return [...(predicate(tree) ? [tree] : []), ...nodes(tree.props.children, predicate)];
}
const byClass = (tree: any, name: string) => nodes(tree, (node) => node.props.className?.split(' ').includes(name));
const buttons = (tree: any) => nodes(tree, (node) => node.type === 'button');
const repo = fileURLToPath(new URL('../../', import.meta.url));
const temp = await mkdtemp(join(tmpdir(), 'openchatcut-media-dialogs-'));
const localeId = '\0media-list-dialogs-test-locale';
const vite = await createServer({
  root: repo, configFile: false, envDir: false, appType: 'custom',
  optimizeDeps: { noDiscovery: true }, cacheDir: join(temp, 'vite-cache'),
  plugins: [{
    name: 'media-list-dialogs-test-locale', enforce: 'pre',
    resolveId(id) { return /\/i18n\/locale(?:\.ts)?$/.test(id) ? localeId : null; },
    load(id) {
      if (id === localeId) return `export const useT = () => (text, params) => params
        ? text.replace(/\\{(\\w+)\\}/g, (match, key) => key in params ? String(params[key]) : match) : text;`;
    },
  }],
  server: { middlewareMode: true, watch: null, ws: false },
});
try {
  const { RelinkAllDialog } = await vite.ssrLoadModule('/src/media/MediaPoolOverlays.tsx');
  const { MediaPoolDialogs } = await vite.ssrLoadModule('/src/media/MediaPoolDialogs.tsx');
  const longName = 'very-long-unbroken-filename'.repeat(18) + '.mp4';
  const assets = Array.from({ length: 500 }, (_, i) => ({ id: `id-${i}`, name: `${i}-${longName}`, kind: 'video' }));
  let closes = 0;
  let folderPicks = 0;
  let pickedFiles: unknown;
  const relinked: string[] = [];
  const deleted: string[][] = [];
  const props = {
    open: true, busy: false, message: assets.map((asset) => asset.name).join(', '), missingAssets: assets,
    inputRef: { current: { click: () => folderPicks++ } }, onClose: () => closes++,
    onPickFolder: (files: unknown) => { pickedFiles = files; }, onRelink: (id: string) => relinked.push(id),
  };
  assert.equal(renderToStaticMarkup(createElement(RelinkAllDialog, { ...props, open: false })), '');
  const tree = expand(createElement(RelinkAllDialog, props));
  const html = renderToStaticMarkup(createElement(RelinkAllDialog, props));
  assert.equal((html.match(/class="cc-media-relink-row"/g) ?? []).length, 500);
  assert.ok(html.includes(assets[499].name));
  assert.ok(html.indexOf('cc-media-list-dialog-header') < html.indexOf('cc-media-list-dialog-list'));
  assert.match(html, /autofocus="" aria-label="关闭"/);
  assert.match(html, /role="status" tabindex="0"/);
  const input = nodes(tree, (node) => node.type === 'input')[0];
  assert.equal(input.props.ref, props.inputRef);
  assert.equal(input.props.webkitdirectory, '');
  assert.equal(input.props.directory, '');
  assert.match(html, /webkitdirectory="" directory=""/);
  const files = { 0: { name: 'fixture.mp4' }, length: 1 };
  input.props.onChange({ target: { files } });
  assert.equal(pickedFiles, files);
  buttons(tree)[0].props.onClick();
  buttons(tree)[1].props.onClick();
  buttons(tree)[2].props.onClick();
  assert.equal(closes, 1);
  assert.equal(folderPicks, 1);
  assert.deepEqual(relinked, ['id-0']);
  const busy = renderToStaticMarkup(createElement(RelinkAllDialog, { ...props, busy: true }));
  assert.match(busy, /class="primary" disabled=""/);
  assert.match(busy, /正在按文件名匹配…/);
  const empty = renderToStaticMarkup(createElement(RelinkAllDialog, { ...props, missingAssets: [], message: null }));
  assert.match(empty, /没有待重链的素材/);
  assert.doesNotMatch(empty, /role="status"/);

  const dialogProps = {
    prompt: null, folderDelete: null, assetDelete: { ids: assets.map((a) => a.id), names: assets.map((a) => a.name), usedCount: 23 },
    onDeleteAssets: (ids: string[]) => deleted.push(ids), onCloseAssetDelete: () => closes++,
  };
  const deletionTree = expand(createElement(MediaPoolDialogs, dialogProps));
  const deletion = renderToStaticMarkup(createElement(MediaPoolDialogs, dialogProps));
  assert.equal((deletion.match(/<li>/g) ?? []).length, 500);
  assert.match(deletion, /将删除 500 个素材，并从所有时间线移除其中 23 个素材对应的片段。/);
  assert.match(deletion, /所选素材中有正在剪辑的内容，确定删除吗？/);
  assert.ok(deletion.includes(assets[499].name));
  assert.ok(deletion.indexOf('cc-media-list-dialog-header') < deletion.indexOf('cc-media-list-dialog-list'));
  assert.ok(deletion.indexOf('cc-media-list-dialog-list') < deletion.indexOf('cc-media-list-dialog-footer'));
  assert.match(deletion, /autofocus="" aria-label="关闭"/);
  assert.match(deletion, />取消<.*>确认删除</);
  const deletionButtons = buttons(deletionTree);
  deletionButtons[0].props.onClick();
  deletionButtons[1].props.onClick();
  assert.equal(deleted.length, 0, 'Close and cancel must not delete anything');
  deletionButtons[2].props.onClick();
  assert.deepEqual(deleted, [dialogProps.assetDelete.ids]);
  assert.equal(closes, 3);
  const unused = renderToStaticMarkup(createElement(MediaPoolDialogs, { ...dialogProps, assetDelete: { ...dialogProps.assetDelete, usedCount: 0 } }));
  assert.match(unused, /将从素材池删除 500 个素材。/);
  assert.match(unused, /确定删除所选素材吗？/);
  assert.doesNotMatch(unused, /从所有时间线移除/);
  assert.equal(renderToStaticMarkup(createElement(MediaPoolDialogs, { ...dialogProps, assetDelete: null })), '');

  for (const dialogTree of [tree, deletionTree]) {
    const backdrop = byClass(dialogTree, 'cc-modal-backdrop')[0];
    const modal = byClass(dialogTree, 'cc-media-list-dialog')[0];
    const title = nodes(dialogTree, (node) => node.type === 'strong')[0];
    const detail = nodes(dialogTree, (node) => node.type === 'p')[0];
    assert.equal(backdrop.props.role, undefined);
    assert.equal(modal.props.role, 'dialog');
    assert.equal(modal.props['aria-modal'], 'true');
    assert.equal(modal.props['aria-labelledby'], title.props.id);
    assert.equal(modal.props['aria-describedby'], detail.props.id);
    let stops = 0;
    for (const key of ['Enter', 'Delete', 'Backspace', 'a', 'v', 'Tab']) {
      backdrop.props.onKeyDown({ key, stopPropagation: () => stops++ });
    }
    assert.equal(stops, 6, 'Modal keyboard events must not reach pool/window shortcuts');
    const startCloses: number = closes;
    const outside = { target: backdrop, currentTarget: backdrop, stopPropagation() {} };
    const inside = { target: modal, currentTarget: backdrop, stopPropagation() {} };
    backdrop.props.onClick(outside);
    assert.equal(closes, startCloses, 'A click without backdrop pointerdown cannot dismiss');
    backdrop.props.onPointerDown(inside);
    backdrop.props.onClick(outside);
    assert.equal(closes, startCloses, 'Dragging a filename out onto the backdrop cannot dismiss');
    backdrop.props.onPointerDown(outside);
    backdrop.props.onClick(inside);
    assert.equal(closes, startCloses, 'Releasing inside cannot dismiss');
    backdrop.props.onPointerDown(outside);
    backdrop.props.onPointerCancel();
    backdrop.props.onClick(outside);
    assert.equal(closes, startCloses, 'A cancelled pointer cannot dismiss');
    backdrop.props.onPointerDown(outside);
    backdrop.props.onClick(outside);
    assert.equal(closes, startCloses + 1, 'A genuine backdrop click dismisses once');
    backdrop.props.onClick(outside);
    assert.equal(closes, startCloses + 1);
  }

  const css = postcss.parse(await readFile(new URL('../index.css', import.meta.url), 'utf8'));
  const rules = new Map<string, Record<string, string>>();
  css.walkRules((rule) => { rules.set(rule.selector, Object.fromEntries(rule.nodes.filter((n) => n.type === 'decl').map((n) => [n.prop, n.value]))); });
  const shell = rules.get('.cc-modal.cc-media-list-dialog')!;
  assert.equal(shell['max-height'], 'calc(100dvh - 32px)');
  assert.equal(shell.overflow, 'hidden');
  const list = rules.get('.cc-modal.cc-media-list-dialog > .cc-media-list-dialog-list')!;
  assert.equal(list['min-height'], '0');
  assert.equal(list.flex, '0 1 auto');
  assert.equal(list['overflow-y'], 'auto');
  assert.equal(list['overflow-wrap'], 'anywhere');
  assert.equal(rules.get('.cc-media-list-dialog > :not(.cc-media-list-dialog-list)')!['flex-shrink'], '0');
  assert.equal(rules.get('.cc-media-list-dialog-header')!['justify-content'], 'space-between');
  assert.equal(rules.get('.cc-media-relink-row')!['flex-wrap'], 'wrap');
  assert.equal(rules.get('.cc-media-list-dialog button')!['max-width'], '100%');
  const status = rules.get('.cc-media-list-dialog > .cc-media-list-dialog-status')!;
  assert.equal(status['flex-shrink'], '1');
  assert.equal(status['max-height'], 'min(120px, 20dvh)');
  assert.equal(status['overflow-y'], 'auto');
  assert.equal(status['min-height'], '0');
} finally {
  await vite.close();
  await rm(temp, { recursive: true, force: true });
}

// Exercise native focus/keyboard lifecycle with inert DOM stand-ins, never a browser.
const dialogSource = await readFile(new URL('./MediaPoolDialogs.tsx', import.meta.url), 'utf8');
const bindDialog = handler('bindMediaListDialog', {}, dialogSource);
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const originalHTMLElement = Object.getOwnPropertyDescriptor(globalThis, 'HTMLElement');
const keyListeners = new Set<(event: any) => void>();
const focusListeners = new Set<(event: any) => void>();
class Control {
  isConnected = true;
  hidden = false;
  focusCalls = 0;
  focus() { this.focusCalls++; documentMock.activeElement = this; }
  closest() { return this.hidden ? this : null; }
}
const opener = new Control();
const first = new Control();
const list = new Control();
const last = new Control();
const hidden = new Control(); hidden.hidden = true;
const body = new Control();
const documentMock = { activeElement: body, body,
  addEventListener: (type: string, listener: any, capture: boolean) => { assert.equal(type, 'focusin'); assert.equal(capture, true); focusListeners.add(listener); },
  removeEventListener: (type: string, listener: any, capture: boolean) => { assert.equal(type, 'focusin'); assert.equal(capture, true); focusListeners.delete(listener); },
};
const windowMock = {
  addEventListener: (type: string, listener: any, capture: boolean) => { assert.equal(type, 'keydown'); assert.equal(capture, true); keyListeners.add(listener); },
  removeEventListener: (type: string, listener: any, capture: boolean) => { assert.equal(type, 'keydown'); assert.equal(capture, true); keyListeners.delete(listener); },
};
const dialog = Object.assign(new Control(), {
  items: [first, hidden, list, last],
  querySelectorAll(selector: string) { assert.match(selector, /button:not\(:disabled\)/); assert.match(selector, /input:not\(:disabled\):not\(\[hidden\]\)/); return this.items; },
  contains(target: unknown) { return target === this || this.items.includes(target as Control); },
});
try {
  Object.defineProperty(globalThis, 'document', { configurable: true, value: documentMock });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: windowMock });
  Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, value: Control });
  let closes = 0;
  const cleanup = bindDialog(dialog, () => closes++);
  assert.equal(documentMock.activeElement, first, 'Opening focuses the safe close button');
  assert.equal(keyListeners.size, 1);
  assert.equal(focusListeners.size, 1);
  function key(keyName: string, target: Control, shiftKey = false) {
    documentMock.activeElement = target;
    let prevented = false;
    let stopped = false;
    for (const listener of keyListeners) listener({ key: keyName, target, shiftKey,
      preventDefault() { prevented = true; }, stopPropagation() { stopped = true; } });
    return { prevented, stopped };
  }
  assert.equal(key('Tab', last).prevented, true);
  assert.equal(documentMock.activeElement, first, 'Tab wraps from last to first');
  assert.equal(key('Tab', first, true).prevented, true);
  assert.equal(documentMock.activeElement, last, 'Shift+Tab wraps from first to last, skipping hidden controls');
  assert.equal(key('Tab', list).prevented, false, 'Interior Tab retains native navigation');
  assert.equal(key('Tab', dialog, true).prevented, true);
  assert.equal(documentMock.activeElement, last);
  for (const keyName of ['Delete', 'Backspace', 'a', 'v', 'Tab']) {
    assert.deepEqual(key(keyName, body), { prevented: true, stopped: true }, 'Lost focus cannot leak a shortcut');
    assert.equal(documentMock.activeElement, first);
  }
  assert.deepEqual(key('Enter', list), { prevented: false, stopped: false }, 'In-dialog native keys remain usable');
  for (const listener of focusListeners) listener({ target: body });
  assert.equal(documentMock.activeElement, first, 'Programmatic focus escape is recovered');
  assert.deepEqual(key('Escape', list), { prevented: true, stopped: true });
  assert.equal(closes, 1);
  assert.deepEqual(key('Escape', body), { prevented: true, stopped: true });
  assert.equal(closes, 2, 'Escape still closes when focus has fallen to body');
  dialog.items = [];
  key('Tab', dialog);
  assert.equal(documentMock.activeElement, dialog, 'An empty dialog still has a focus fallback');
  cleanup();
  assert.equal(keyListeners.size, 0);
  assert.equal(focusListeners.size, 0);

  // Use the actual panel remember/close/confirm callbacks with the existing modalFocus API.
  let restore: (() => void) | undefined;
  const modalFocus = { remember: (callback: () => void) => { restore = callback; }, restore: () => { restore?.(); restore = undefined; } };
  const pool = new Control();
  const remember = handler('rememberMediaDialogFocus', { rememberModalFocus: modalFocus.remember, poolRef: { current: pool } }, dialogSource);
  documentMock.activeElement = opener;
  let relinkOpen = false;
  handler('onOpen', { rememberMediaDialogFocus: remember, setShowRelinkAll: (open: boolean) => { relinkOpen = open; } })();
  assert.equal(relinkOpen, true, 'The relink opener saves focus before showing the dialog');
  documentMock.activeElement = body;
  handler('closeRelinkAll', { restoreModalFocus: modalFocus.restore, setShowRelinkAll: (open: boolean) => assert.equal(open, false) }, dialogSource)();
  assert.equal(documentMock.activeElement, opener, 'Relink close restores the opener');
  let deletionState: unknown;
  handler('requestRemoveAssets', { onRemoveAsset: undefined, onRemoveAssets() {}, rememberMediaDialogFocus: remember,
    setAssetDeleteState: (state: unknown) => { deletionState = state; }, closeAssetMenu() {}, usedAssetIds: new Set(['a']),
  })([{ id: 'a', name: 'fixture.mp4' }]);
  assert.deepEqual(deletionState, { ids: ['a'], names: ['fixture.mp4'], usedCount: 1 }, 'Delete requests save focus and the intended selection');
  opener.isConnected = false;
  handler('closeAssetDelete', { restoreModalFocus: modalFocus.restore, setAssetDeleteState: (state: unknown) => assert.equal(state, null) }, dialogSource)();
  assert.equal(documentMock.activeElement, pool, 'Deleted/disconnected openers fall back to the pool');
  documentMock.activeElement = pool;
  remember();
  let removed: string[] = [];
  handler('removeAssets', { restoreModalFocus: modalFocus.restore, onRemoveAssets: (ids: string[]) => { removed = ids; },
    setSelected: (update: (ids: Set<string>) => Set<string>) => assert.deepEqual([...update(new Set(['a', 'b']))], ['b']),
    setAssetDeleteState() {}, closeAssetMenu() {}, setConfirmDeleteId() {},
  })(['a']);
  assert.deepEqual(removed, ['a']);
  assert.equal(restore, undefined, 'Confirmation consumes the saved focus restore callback too');
  assert.ok(pool.focusCalls >= 2);
} finally {
  for (const [name, descriptor] of [['window', originalWindow], ['document', originalDocument], ['HTMLElement', originalHTMLElement]] as const) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
}

console.log('media-list-dialogs.verify: passed (500 long names, busy/empty, native folder attributes, close/cancel/confirm, portal capture, shortcut isolation, Tab/focus/restore lifecycle, backdrop dragging, ARIA, bounded CSS)');
