// A t('中文') call with no English entry shows Chinese to an English user. The
// confirm dialog before overwriting a pool clip did exactly that.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureLocaleDict, setLocale, t } from './locale';

setLocale('en');
await ensureLocaleDict('en');

const root = fileURLToPath(new URL('..', import.meta.url));
const files: string[] = [];
const walk = (dir: string): void => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name !== 'i18n') walk(full);
      continue;
    }
    if (/\.tsx?$/.test(name) && !/\.verify\./.test(name)) files.push(full);
  }
};
walk(root);
assert.ok(files.length > 200, `expected to scan the app source, saw ${files.length} files`);

const CJK = /[\u4e00-\u9fff]/;
const QUOTE = String.fromCharCode(39);
const BACKSLASH = String.fromCharCode(92);
// Matching only the literal that follows `t(` misses the argument forms that
// actually appear: t(cond ? 'A' : 'B'), a key built over several lines, a t()
// nested inside another call. Read the whole argument list instead and check
// every Chinese literal in it — the Inspector's slip labels hid in a ternary
// for exactly that reason, and shipped as Chinese in the English UI.
const STRING_LITERAL = new RegExp(
  QUOTE + '((?:[^' + QUOTE + BACKSLASH + BACKSLASH + ']|' + BACKSLASH + BACKSLASH + '.)*)' + QUOTE,
  'g',
);
const MAX_CALL_CHARS = 600;

function callArguments(src: string): string[] {
  const out: string[] = [];
  for (let i = src.indexOf('t('); i >= 0; i = src.indexOf('t(', i + 1)) {
    // `t(` must be the whole callee, not the tail of `format(`. `context.t(` is a
    // translation call too (two dialogs passed t through a context and were missed).
    if (/[A-Za-z0-9_$]/.test(src[i - 1] ?? ' ')) continue;
    let depth = 0;
    let args = '';
    for (let j = i + 1; j < src.length && j < i + MAX_CALL_CHARS; j += 1) {
      const ch = src[j]!;
      if (ch === '(') depth += 1;
      else if (ch === ')') {
        depth -= 1;
        if (depth === 0) break;
      }
      args += ch;
    }
    out.push(args);
  }
  return out;
}

const missing = new Map<string, string>();
for (const file of files) {
  for (const args of callArguments(readFileSync(file, 'utf8'))) {
    for (const match of args.matchAll(STRING_LITERAL)) {
      // The source holds the escaped literal; the dictionary holds the string it denotes.
      const key = match[1]!.replace(/\\(.)/g, (_, ch: string) => (ch === 'n' ? '\n' : ch === 't' ? '\t' : ch));
      if (!CJK.test(key)) continue;
      const english = t(key);
      if (english === key || CJK.test(english)) missing.set(key, file.slice(root.length));
    }
  }
}

assert.deepEqual(
  [...missing],
  [],
  `these UI strings render as Chinese for an English user:\n  ${
    [...missing].map(([key, file]) => `${key}   (${file})`).join('\n  ')}`,
);
console.log(`englishCoverage.verify: every localized UI string in ${files.length} files has English`);
