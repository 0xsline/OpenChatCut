// User-visible skill files under ~/.openchatcut/skills/<slug>/SKILL.md —
// the same layout as ~/.codex/skills and ~/.claude/skills. This layer is a
// mirror of the kv-backed custom skills (project-store skills:custom) plus a
// discovery channel: files the user drops here by hand become custom skills.
// Pure fs helpers, no route logic — unit-checked under tsx.
import { homedir } from 'node:os';
import { access, lstat, mkdir, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import { join, resolve } from 'node:path';

import { getKey } from './keystore.ts';
import { parseSkillFrontmatter } from '../src/agent/skills/skill-frontmatter.ts';

/** Slug whitelist — mirrors src/persist/skillStore.ts SAFE_SLUG. */
const SAFE_SLUG = /^[A-Za-z0-9_-]{1,120}$/;

/** Override for tests and unusual installs; defaults to ~/.openchatcut/skills. */
export function skillFilesRoot(): string {
  return getKey('OPENCHATCUT_SKILLS_DIR') || join(homedir(), '.openchatcut', 'skills');
}

export function skillDirFor(root: string, slug: string): string | null {
  if (!SAFE_SLUG.test(slug)) return null;
  const dir = resolve(root, slug);
  // Defense in depth: the resolved path must stay inside the root.
  if (!dir.startsWith(`${resolve(root)}${process.platform === 'win32' ? '\\' : '/'}`)) return null;
  return dir;
}

export interface DiscoveredSkillFile {
  slug: string;
  body: string;
  description: string;
  /** Every file under the skill directory (SKILL.md + references/scripts/…) — full load, no truncation. */
  fileContents: Record<string, string>;
}

/** Resolve the configured root (which can have OS aliases), never a linked skill directory. */
export async function installedSkillDir(dir: string): Promise<string> {
  const folder = await lstat(dir);
  if (!folder.isDirectory()) throw new Error('Expected a regular skill directory');
  const canonical = await realpath(dir);
  const manifest = await lstat(join(canonical, 'SKILL.md'));
  if (!manifest.isFile() || manifest.nlink !== 1) throw new Error('Expected a regular SKILL.md');
  return canonical;
}

export async function readSkillDirFiles(dir: string): Promise<Record<string, string>> {
  const contents: Record<string, string> = {};
  if (!(await lstat(dir).catch(() => null))?.isDirectory()) return contents;
  const walk = async (relative: string): Promise<void> => {
    let entries: Dirent[];
    try {
      entries = await readdir(join(dir, relative), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        await walk(join(relative, entry.name));
      } else if (entry.isFile()) {
        const name = join(relative, entry.name);
        try {
          const file = await lstat(join(dir, name));
          if (!file.isFile() || file.nlink !== 1) continue;
          contents[name] = await readFile(join(dir, name), 'utf8');
        } catch {
          // Unreadable support file is skipped; SKILL.md is handled by the caller.
        }
      }
    }
  };
  await walk('');
  return contents;
}

/** Scan ~/.openchatcut/skills/ for SKILL.md files (user-dropped or mirrored). */
export async function discoverSkillFiles(root: string): Promise<DiscoveredSkillFile[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const found: DiscoveredSkillFile[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !SAFE_SLUG.test(entry.name)) continue;
    const dir = skillDirFor(root, entry.name);
    if (!dir) continue;
    try {
      const canonical = await installedSkillDir(dir);
      const raw = await readFile(join(canonical, 'SKILL.md'), 'utf8');
      const parsed = parseSkillFrontmatter(raw);
      if (!parsed.body.trim()) continue;
      const fileContents = await readSkillDirFiles(canonical);
      fileContents['SKILL.md'] = raw;
      found.push({ slug: entry.name, body: raw, description: parsed.description || parsed.name || entry.name, fileContents });
    } catch {
      // Missing/unreadable SKILL.md is not a skill.
    }
  }
  return found.sort((a, b) => a.slug.localeCompare(b.slug));
}

/** Mirror one skill to ~/.openchatcut/skills/<slug>/SKILL.md (idempotent). */
export async function mirrorSkillFile(root: string, slug: string, body: string): Promise<string | null> {
  const dir = skillDirFor(root, slug);
  if (!dir) return null;
  await mkdir(dir, { recursive: true });
  if (!(await lstat(dir)).isDirectory()) throw new Error('Expected a regular skill directory');
  const manifest = join(dir, 'SKILL.md');
  const existing = await lstat(manifest).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (existing && (!existing.isFile() || existing.nlink !== 1)) throw new Error('Expected a regular SKILL.md');
  await writeFile(manifest, body, { encoding: 'utf8', flag: existing ? 'w' : 'wx' });
  return join(dir, 'SKILL.md');
}

/** Remove the mirrored directory for a slug. Returns false when nothing existed. */
export async function removeSkillFile(root: string, slug: string): Promise<boolean> {
  const dir = skillDirFor(root, slug);
  if (!dir) return false;
  try {
    await access(dir);
  } catch {
    return false;
  }
  await rm(dir, { recursive: true, force: true });
  return true;
}

/** Human-readable install location for tool responses: ~/.openchatcut/skills/<slug>. */
export function displaySkillPath(slug: string): string {
  return join('~', '.openchatcut', 'skills', slug);
}
