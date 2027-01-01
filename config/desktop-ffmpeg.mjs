import { execFileSync } from 'node:child_process';
import { copyFileSync, chmodSync, lstatSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

// A package's npm license does not identify the codec configuration of its binary.
// Run the target tool itself before signing. The CI matrix uses native runners.
export function checkFfmpegLicense(version, license) {
  if (/--enable-nonfree\b/i.test(version) || /nonfree|not (?:legally )?redistributable/i.test(license)) {
    throw new Error('FFmpeg reports a non-redistributable build. Set OPENCHATCUT_DIST_FFMPEG to a reviewed static executable.');
  }
  const normalized = license.replace(/\s+/g, ' ');
  if (!/^ffmpeg version /m.test(version) || !/GNU (?:Lesser )?General Public License/i.test(normalized)) {
    throw new Error('Could not verify FFmpeg version and license output.');
  }
}

function inspect(binary, replacement) {
  if (!isAbsolute(binary) || !lstatSync(binary).isFile()) {
    throw new Error('Packaging requires an absolute path to an FFmpeg executable file.');
  }
  const run = (...args) => execFileSync(binary, args, {
    encoding: 'utf8', timeout: 15_000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const version = run('-version');
  const license = run('-L');
  checkFfmpegLicense(version, license);
  if (replacement) {
    if (/--enable-shared\b/.test(version)) {
      throw new Error('OPENCHATCUT_DIST_FFMPEG must be self-contained. Shared libraries are not copied.');
    }
    const encoders = run('-v', 'error', '-encoders');
    const filters = run('-v', 'error', '-filters');
    for (const name of ['libx264', 'aac', 'aresample', 'concat', 'scale', 'overlay', 'xfade']) {
      const listing = name === 'libx264' || name === 'aac' ? encoders : filters;
      if (!listing.split(/\s+/).includes(name)) throw new Error('Missing FFmpeg capability ' + name);
    }
  }
  return version.split('\n')[0] + '\n\n' + license;
}

export function preparePackagedFfmpeg(resources, platform, replacement) {
  const name = platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const file = join(resources, 'app.asar.unpacked', 'node_modules', 'ffmpeg-static', name);
  if (replacement) {
    // Replace only the staged file. Electron Builder may hard-link to node_modules.
    inspect(replacement, true);
    const staging = mkdtempSync(file + '.replacement-');
    const temp = join(staging, name);
    try {
      copyFileSync(replacement, temp);
      chmodSync(temp, 0o755);
      renameSync(temp, file);
    } finally {
      rmSync(staging, { recursive: true, force: true });
    }
  }
  const terms = inspect(file, !!replacement);
  writeFileSync(join(resources, 'dist', 'legal', 'FFmpeg-build.txt'), terms);
}

export function verifyPackagedMedia({ packager, appOutDir, electronPlatformName }) {
  preparePackagedFfmpeg(packager.getResourcesDir(appOutDir), electronPlatformName,
    process.env.OPENCHATCUT_DIST_FFMPEG);
}
