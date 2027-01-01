// Built-in sound-effect library.
// Generated audio and waveform data: scripts/sound-library.verify.mjs --write.
// UI: search + chips(popular/group) + waveform cards with peaks.

import effects from './soundCatalog.json';
import peaks from './soundPeaks.json';

export interface SoundEffect {
  id: string;
  name: string;
  group: string;
  seconds: number;
  desc: string;
  popular: boolean;
  order: number;
  /** Precomputed amplitude peaks from 0–1, packed into 96 bins. */
  peaks: number[];
  keywords: string[];
}

export interface SoundGroup { id: string; name: string; nameEn: string; }

/** Chip and card accent colors by sound group. */
export const SOUND_GROUP_TONE: Record<string, { bg: string; glyph: string; ink: string }> = {
  'device-texture': { bg: '#CFAE6B', glyph: '#5C4A1E', ink: '#1A1C22' },
  'reaction-mood': { bg: '#ECE5D6', glyph: '#DE6499', ink: '#1A1C22' },
  'transition-emphasis': { bg: '#F2C4CF', glyph: '#4067B6', ink: '#1A1C22' },
  'ui-motion-feedback': { bg: '#92D6C6', glyph: '#3D4B7A', ink: '#1A1C22' },
};

export const SOUND_GROUPS: SoundGroup[] = [
  { id: 'ui-motion-feedback', name: 'UI 与动效反馈', nameEn: 'UI & Motion Feedback' },
  { id: 'transition-emphasis', name: '转场与强调', nameEn: 'Transition & Emphasis' },
  { id: 'device-texture', name: '设备与质感', nameEn: 'Device & Texture' },
  { id: 'reaction-mood', name: '反应与情绪', nameEn: 'Reaction & Mood' },
];

const waveforms: Record<string, number[]> = peaks;
export const SOUND_EFFECTS: SoundEffect[] = effects.map(({ tags, ...entry }, order) => {
  const category = SOUND_GROUPS.find(({ id }) => id === entry.group);
  return {
    ...entry,
    order,
    peaks: waveforms[entry.id],
    keywords: [...new Set([
      entry.name, ...entry.name.split(' '), entry.group,
      category?.name ?? '', category?.nameEn ?? '', ...tags.split(' '),
    ])],
  };
});

/** public URL for a sound effect's audio file */
export const soundEffectSrc = (id: string): string => `/sound-effects/${id}.mp3`;

export function formatSoundDuration(seconds: number): string {
  if (seconds < 10) return `${seconds.toFixed(1)}s`;
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** downsample peaks to N visual bins (max of each window) */
export function resamplePeaks(peaks: number[], bins: number): number[] {
  if (bins <= 0) return [];
  if (peaks.length === 0) return Array(bins).fill(0);
  if (peaks.length === bins) return peaks.slice();
  const out: number[] = [];
  for (let i = 0; i < bins; i++) {
    const a = Math.floor((i / bins) * peaks.length);
    const b = Math.max(a + 1, Math.floor(((i + 1) / bins) * peaks.length));
    let m = 0;
    for (let j = a; j < b; j++) m = Math.max(m, peaks[j] ?? 0);
    out.push(m);
  }
  return out;
}

/** build an SVG area path for waveform (viewBox 0 0 w h, centered mid) */
export function peaksToPath(peaks: number[], w = 100, h = 32): string {
  if (!peaks.length) return `M0 ${h / 2} L${w} ${h / 2}`;
  const mid = h / 2;
  const n = peaks.length;
  const top: string[] = [];
  const bot: string[] = [];
  for (let i = 0; i < n; i++) {
    const x = (i / Math.max(1, n - 1)) * w;
    const amp = Math.min(1, Math.max(0, peaks[i]!)) * (mid - 1);
    top.push(`${x.toFixed(2)},${(mid - amp).toFixed(2)}`);
    bot.push(`${x.toFixed(2)},${(mid + amp).toFixed(2)}`);
  }
  return `M${top[0]} L${top.slice(1).join(' L')} L${bot.slice().reverse().join(' L')} Z`;
}
