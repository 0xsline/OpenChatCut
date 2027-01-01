import ids from './legacy-builtins.json';

// Only the import boundary knows the retired catalog. Keys are a lossless
// base-36 encoding of the complete UUID, never short hashes or prefix matches.
// New clips and styles use readable stable IDs. The user's JSX is never replaced.
const priorIds: Readonly<Record<string, string>> = ids;

function resolveLegacy(id: string, prefix: string): string {
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) return id;
  const key = BigInt('0x' + id.replaceAll('-', '')).toString(36);
  const result = priorIds[key];
  return result?.startsWith(prefix) ? result : id;
}

export const canonicalTemplateId = (id: string) => resolveLegacy(id, 'occ-');
export const canonicalDesignId = (id: string) => resolveLegacy(id, 'palette-');

export function upgradeMotionReference<T extends { kind: string; templateId?: string }>(
  item: T,
  assetIds: ReadonlySet<string>,
): T {
  if (item.kind !== 'motion-graphic' || !item.templateId || assetIds.has(item.templateId)) return item;
  const templateId = canonicalTemplateId(item.templateId);
  return templateId === item.templateId ? item : { ...item, templateId };
}
