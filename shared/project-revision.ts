import type { ProjectDoc } from '../src/editor/types';

function canonicalProjectJson(doc: ProjectDoc): string {
  return JSON.stringify(doc, (_key, value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    const record = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]));
  });
}

export function revisionOf(doc: ProjectDoc): string {
  const input = canonicalProjectJson(doc);
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `v${doc.version}-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}
