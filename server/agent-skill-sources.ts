import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Only repo-owned, build-time materials. Never use the runtime/custom skills root.
export function bundledSkillSources(directory: string): string {
  const notice = readFileSync(join(directory, 'NOTICE.md'), 'utf8');
  const slugs = [...notice.matchAll(/^- ([a-z0-9-]+)(?: |\r?$)/gm)].map((match) => match[1]!);
  if (slugs.length === 0) throw new Error('Missing adapted skill list in NOTICE.md');
  const sections = [notice];
  function append(path: string) {
    const entries = readdirSync(join(directory, path), { withFileTypes: true });
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
      const relative = path + '/' + entry.name;
      if (entry.isDirectory()) append(relative);
      else if (entry.isFile() && entry.name.endsWith('.md')) {
        sections.push('===== ' + relative + ' =====\n' + readFileSync(join(directory, relative), 'utf8'));
      }
    }
  }
  for (const slug of slugs) {
    if (!lstatSync(join(directory, slug)).isDirectory()) throw new Error('Invalid bundled skill ' + slug);
    append(slug);
  }
  return sections.join('\n\n');
}
