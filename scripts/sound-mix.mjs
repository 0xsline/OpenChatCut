// Approximate per-cue mix targets, in dBFS RMS, chosen for continuity with
// existing timelines. Only levels are used, never the previous audio or its
// envelopes. These are file-level measurements, not perceived loudness (LUFS).
export const targetDb = {
  'simple-whoosh': -24,
  'deep-short-whoosh': -19,
  'airy-short-whoosh': -22,
  'long-suspense-riser': -10,
  'fast-suspense-riser': -26,
  'sharp-bass-riser': -27,
  'short-drum-roll-sting': -20,
  'vine-boom-impact': -8,
  'dramatic-thunder-roll': -17,
  'anime-wow-reaction': -29,
  'awkward-crow-flyby': -21,
  'sitcom-laugh-track': -24,
  'tiny-bubble-pop': -16,
  'synthetic-bubble-pop': -22,
  'keyboard-typing-loop': -32,
  'slow-dell-keyboard-typing': -39,
  'mouse-click': -35,
  'new-notification-ping': -19,
  'ui-pop-up-alert': -16,
  'phone-notification-ping': -15,
  'sent-message-ping': -18,
  'video-call-ringtone': -28,
  'record-scratch-stop': -17,
  'record-scratch-rewind': -10,
  'camera-shutter': -19,
  'vintage-camera-shutter': -21,
  'short-shutter-click': -27,
  'mechanical-clicking-loop': -28,
  'gear-turn-click': -35,
  'light-clock-tick': -48,
  'clean-ding': -21,
  'censor-beep': -6,
  'cash-register-success': -21,
  'glitchy-tv-signal': -35,
  'tv-switch-off-noise': -17,
  'soft-air-whoosh': -17,
  'deep-impact-hit': -14,
  'crisp-ui-click': -16,
  'success-chime': -15,
};

// Compute the RMS of the gain ramp from three weighted sums per block. The
// search can then work on the envelopes alone. Both ends of a ramp respect
// this block's peak, including when the next block starts with a transient.
export function mixCue(samples, id, rate, peak) {
  const length = Math.max(1, Math.round(rate * 0.008));
  const blocks = [];
  const ceiling = ['long-suspense-riser', 'vine-boom-impact', 'record-scratch-rewind'].includes(id)
    ? 0.86
    : 0.8;
  for (let start = 0; start < samples.length; start += length) {
    let a = 0,
      b = 0,
      c = 0,
      maximum = 0;
    for (let i = start; i < Math.min(samples.length, start + length); i++) {
      const t = (i - start) / length;
      const power = samples[i] ** 2;
      maximum = Math.max(maximum, Math.abs(samples[i]));
      a += power * (1 - t) ** 2;
      b += power * 2 * t * (1 - t);
      c += power * t * t;
    }
    blocks.push({ a, b, c, limit: ceiling / Math.max(maximum, peak / 20) });
  }
  const limits = blocks.map((block, i) => Math.min(block.limit, blocks[i - 1]?.limit ?? Infinity));
  limits.push(blocks.at(-1).limit);
  const energy = (level) =>
    blocks.reduce((sum, block, i) => {
      const before = Math.min(level, limits[i]),
        after = Math.min(level, limits[i + 1]);
      return sum + block.a * before * before + block.b * before * after + block.c * after * after;
    }, 0);
  const goal = samples.length * 10 ** ((targetDb[id] + 0.45) / 10);
  let low = 0,
    high = 16 / peak;
  for (let i = 0; i < 25; i++) {
    const middle = (low + high) / 2;
    if (energy(middle) > goal) high = middle;
    else low = middle;
  }
  for (let i = 0; i < samples.length; i++) {
    const j = Math.floor(i / length),
      t = i / length - j;
    samples[i] *= Math.min(low, limits[j]) * (1 - t) + Math.min(low, limits[j + 1]) * t;
  }
}
