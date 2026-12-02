// Darwin dylib shipping for the whisper-cli provisioner, split out of
// sync-whisper-cli.mjs to respect the 500-line source ceiling.
import { chmod, copyFile, lstat, readdir, readlink, rm, symlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export const PROVENANCE_SUFFIX = '.provenance.json';
export const LEGACY_DIGEST_SUFFIX = '.sha256';

export function isWhisperSharedLibraryName(name) {
  return /^(libwhisper|libggml)/.test(name);
}

export async function copySharedLibrariesBeside(sourceBin, targetDir) {
  const sourceDir = dirname(sourceBin);
  for (const name of await readdir(sourceDir)) {
    if (!isWhisperSharedLibraryName(name)) continue;
    const from = join(sourceDir, name);
    const to = join(targetDir, name);
    await rm(to, { recursive: true, force: true });
    const st = await lstat(from);
    if (st.isSymbolicLink()) {
      await symlink(await readlink(from), to);
    } else {
      await copyFile(from, to);
      await chmod(to, 0o755);
    }
  }
}

/** Pure: a darwin provisioned dir must keep libwhisper beside whisper-cli.
 * `linked` is `otool -L` output when known: a statically linked binary has no
 * dylib dependencies, so missing siblings are not a problem for it. */
export function darwinSiblingLibrariesProblem(names, linked) {
  if (linked !== undefined
    && !linked.some((line) => /(?:^|\/)(?:libwhisper|libggml)[^/]*\.dylib/.test(line))) {
    return null;
  }
  if (!names.some((name) => /^libwhisper(\.|$)/.test(name))) {
    return 'darwin whisper-cli is missing libwhisper*.dylib beside the binary';
  }
  if (!names.some((name) => /^libggml(\.|$)/.test(name))) {
    return 'darwin whisper-cli is missing libggml*.dylib beside the binary';
  }
  return null;
}

/**
 * Replace absolute cmake build rpaths with @loader_path so the shipped
 * dylibs resolve next to the executable on any machine.
 */
export async function relocateDarwinRpaths(targetDir) {
  if (process.platform !== 'darwin') return;
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const { lstat, readdir } = await import('node:fs/promises');
  const run = promisify(execFile);
  for (const name of await readdir(targetDir)) {
    if (name.endsWith(PROVENANCE_SUFFIX) || name.endsWith(LEGACY_DIGEST_SUFFIX)) continue;
    const full = join(targetDir, name);
    let st;
    try {
      st = await lstat(full);
    } catch {
      continue;
    }
    // Operate on real Mach-O files only; symlinks share the target's load commands.
    if (!st.isFile() || st.isSymbolicLink()) continue;
    let stdout = '';
    try {
      ({ stdout } = await run('otool', ['-l', full], { maxBuffer: 8 << 20 }));
    } catch {
      continue;
    }
    const rpaths = [...stdout.matchAll(/\n\s+path\s+(\S+)\s+\(offset/g)].map((m) => m[1]);
    for (const rp of rpaths) {
      if (rp === '@loader_path' || rp === '@executable_path') continue;
      try {
        await run('install_name_tool', ['-delete_rpath', rp, full]);
      } catch {
        // Already gone or not rewriteable; keep going.
      }
    }
    if (!rpaths.includes('@loader_path')) {
      try {
        await run('install_name_tool', ['-add_rpath', '@loader_path', full]);
      } catch (error) {
        throw new Error(`failed to add @loader_path rpath to ${full}: ${error.message}`);
      }
    }
  }
}


/** `otool -L` lines for a Mach-O binary; throws when otool cannot read it. */
export async function darwinLinkedLibraries(binary) {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const { stdout } = await promisify(execFile)('otool', ['-L', binary], { maxBuffer: 8 << 20 });
  return String(stdout).split('\n');
}

/** The darwin sibling-dylib problem for a provisioned tree, or null. */
export async function darwinProvisionedProblem(binPath) {
  let names;
  try {
    names = await readdir(dirname(binPath));
  } catch {
    return 'darwin whisper-cli directory is unreadable';
  }
  let linked;
  try {
    linked = await darwinLinkedLibraries(binPath);
  } catch {
    linked = undefined;
  }
  return darwinSiblingLibrariesProblem(names, linked);
}
