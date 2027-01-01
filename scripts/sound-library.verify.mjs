// Generate with --write, or audit the bundled tracks with no arguments.
// Inputs are instrument designs, event names, durations and mix levels.
// No reference recordings, sample collections or network calls are used.
import assert from 'node:assert/strict';
import { mixCue, targetDb } from './sound-mix.mjs';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import staticFfmpeg from 'ffmpeg-static';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = join(root, 'assets/sound-effects');
const catalog = JSON.parse(readFileSync(join(root, 'src/audio/soundCatalog.json'), 'utf8'));
const wavesPath = join(root, 'src/audio/soundPeaks.json');
const rate = 48000;
const tau = 2 * Math.PI;
const { sin, exp, pow, max, min, abs, sqrt } = Math;
const sine = (cycles) => sin(tau * cycles);
const clamp = (value) => max(0, min(1, value));
const ramp = (value) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(value));

function seeded(name) {
  let state = 0x9747b28c;
  for (const c of name) state = Math.imul(state ^ c.charCodeAt(0), 16777619) >>> 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

function synthesize({ id, seconds }) {
  const rand = seeded(id);
  const random = () => 2 * rand() - 1;
  const samples = new Float32Array(Math.round(seconds * rate));
  function layer(start, duration, gain, fn) {
    const at = Math.round(start * rate);
    const frames = Math.min(Math.round(duration * rate), samples.length - at);
    for (let i = 0; i < frames; i++) samples[at + i] += gain * fn(i / rate, i / frames);
  }
  // Moving, constant-Q bandpass excited with white noise.
  function resonator() {
    let s1 = 0;
    let s2 = 0;
    return (sample, centre, bandwidth) => {
      const r = exp((-Math.PI * bandwidth) / rate);
      const s = sample + 2 * r * Math.cos((tau * centre) / rate) * s1 - r * r * s2;
      const filtered = (s - s2) * sqrt(1 - r);
      s2 = s1;
      s1 = s;
      return filtered;
    };
  }
  function click(start, gain, fundamental, decay) {
    const filter = resonator();
    layer(start, decay * 6, gain, (t) => {
      const ring = sine(fundamental * t) + 0.46 * sine(1.83 * fundamental * t);
      return (
        ramp(t / 0.0006) *
        exp(-t / decay) *
        (0.35 * ring + 0.55 * filter(random(), fundamental * 1.6, fundamental * 0.73) + random() * 0.17)
      );
    });
  }
  function bell(start, gain, frequency, decay) {
    // Inharmonic modes, each with its own decay. A split pair produces beating.
    for (const [ratio, level, damping] of [
      [1, 1, 1],
      [1.003, 0.24, 1.4],
      [2.64, 0.29, 2.6],
      [4.16, 0.09, 3.1],
    ]) {
      layer(
        start,
        7 * decay,
        gain * level,
        (t) => ramp(t / 0.002) * sine(t * ratio * frequency) * exp((-t * damping) / decay),
      );
    }
  }
  function whoosh(pitch, peak, air) {
    const low = resonator();
    const high = resonator();
    layer(0, seconds, 1, (_, z) => {
      const k = z - peak;
      const velocity = exp((-k * k) / 0.029);
      const center = pitch * (1 + 2.2 * velocity) * (1.15 - 0.55 * z);
      return (
        pow(velocity, 0.74) *
        (low(random(), center, pitch * 0.52) + air * high(random(), center * 2.9, pitch * 1.8))
      );
    });
  }
  function rise(base, bend, shape) {
    let phase = 0;
    const cloud = resonator();
    layer(0, seconds, 1, (t, z) => {
      const pitch = base * pow(bend, pow(z, shape));
      phase += pitch / rate;
      return (
        pow(z, id === 'long-suspense-riser' ? 1.27 : 1.6) *
        ramp((1 - z) / 0.052) *
        (0.54 * sine(phase) + 0.18 * sine(phase * 2.008) + 0.44 * cloud(random(), pitch * 5, pitch * 2))
      );
    });
  }
  function thump(start, frequency, tail, gain) {
    const shell = resonator();
    layer(start, tail * 7, gain, (t) => {
      const phase = frequency * t + 6 * (1 - exp(-29 * t));
      const dust = shell(random(), frequency * 4, frequency * 3);
      return ramp(t / 0.003) * exp(-t / tail) * (0.68 * sine(phase) + 0.21 * sine(phase * 2.01) + 0.34 * dust);
    });
    click(start, 0.19 * gain, 840, 0.009);
  }
  function bubble(start, gain, pitch) {
    layer(
      start,
      0.24,
      gain,
      (t) => ramp(t / 0.002) * exp(-t / 0.027) * sine(pitch * (2.8 * t - 0.043 * (1 - exp(-42 * t)))),
    );
  }
  function keys(slow) {
    let i = 0;
    for (let t = 0.025; t < seconds - 0.08; i++) {
      const key = (i % 7 === 0 ? 380 : 820) * (0.82 + rand() * 0.35);
      const weight = 0.53 + rand() * 0.43;
      click(t, weight, key, 0.009);
      click(t + 0.002, weight * 0.44, 2200, 0.0025);
      click(t + 0.031 + rand() * 0.019, weight * 0.42, key * 1.34, 0.007);
      t += (slow ? 0.124 : 0.056) + rand() * (slow ? 0.221 : 0.097);
      if (rand() < 0.073) t += rand() * (slow ? 0.82 : 0.27);
    }
  }
  function chatter(start, duration, gain, pitch, bend, formant, breath) {
    // Synthetic crowd / bird gestures. A buzzing glottal pulse excites
    // three shifting resonances. Each gesture uses independent phase jitter.
    const low = resonator(),
      mid = resonator(),
      high = resonator();
    let phi = rand();
    layer(start, duration, gain, (t, z) => {
      const glide = pitch * (1 + bend * sine(0.65 * z - 0.11) + 0.034 * sine(6 * t) + 0.015 * random());
      phi += glide / rate;
      const pulse = 2 * (phi - Math.floor(phi)) - 1;
      const air = random();
      const opening = pow(sin(Math.PI * z), 0.68);
      const f = formant * (0.52 + 0.54 * opening);
      return (
        opening *
        (0.37 * low(pulse + breath * air, f, 134) +
          0.44 * mid(pulse + breath * air, f * 1.96, 222) +
          0.19 * high(air, f * 3.5, 492))
      );
    });
  }
  function scratch(rewind) {
    const band = resonator();
    let phase = 0;
    layer(0, seconds, 1, (t, z) => {
      const speed = rewind ? 0.1 + abs(sine(2.15 * z + 0.13)) : 0.03 + pow(1 - z, 1.62);
      phase += (602 * speed) / rate;
      const grain = band(random(), 3350 * speed, 460 * speed);
      return (1 - z * 0.65) * sqrt(speed) * (grain + 0.42 * sine(phase + 0.14 * sine(6 * phase)));
    });
  }
  function shutter(duration, pitch, gears) {
    click(0.009, 1, pitch, 0.009);
    click(0.024, 0.63, pitch * 1.96, 0.007);
    click(0.009 + duration, 0.76, pitch * 0.69, 0.017);
    click(0.036 + duration, 0.38, pitch * 1.16, 0.012);
    for (let i = 0; i < gears; i++) click(duration + 0.055 + 0.015 * i, 0.19, pitch + 165 * i, 0.005);
  }

  switch (id) {
    case 'simple-whoosh':
      whoosh(470, 0.415, 0.36);
      break;
    case 'deep-short-whoosh':
      whoosh(160, 0.38, 0.45);
      break;
    case 'airy-short-whoosh':
      whoosh(1060, 0.48, 0.81);
      break;
    case 'soft-air-whoosh':
      whoosh(668, 0.42, 0.6);
      break;
    case 'long-suspense-riser':
      rise(77, 9.3, 1.37);
      break;
    case 'fast-suspense-riser':
      rise(130, 11.5, 2.4);
      break;
    case 'sharp-bass-riser':
      rise(42, 6.8, 1.26);
      break;
    case 'short-drum-roll-sting':
      for (let i = 0; i < 13; i++) {
        const t = 0.595 * (1 - pow(1 - i / 13, 1.27));
        click(t, 0.17 + 0.034 * i, 198 + 41 * rand(), 0.019);
        click(t, 0.1 + 0.022 * i, 2770, 0.014);
      }
      thump(0.604, 136, 0.031, 0.8);
      break;
    case 'vine-boom-impact':
      thump(0.006, 51, 0.92, 1);
      thump(0.172, 48, 0.42, 0.26);
      thump(0.374, 76, 0.43, 0.12);
      break;
    case 'deep-impact-hit':
      thump(0.008, 59, 0.179, 1);
      thump(0.017, 103, 0.055, 0.49);
      break;
    case 'dramatic-thunder-roll':
      for (let i = 0; i < 29; i++) {
        const filter = resonator();
        const at = 0.04 + pow(rand(), 1.93) * 5.9;
        const frequency = 47 + rand() * 161;
        layer(
          at,
          2.04,
          1.28 / (1 + at),
          (t) => ramp(t / 0.062) * exp(-t / 0.58) * filter(random(), frequency, 92),
        );
      }
      thump(0.26, 47, 0.58, 1);
      click(0.256, 1.5, 1200, 0.111);
      break;
    case 'anime-wow-reaction':
      for (let i = 0; i < 9; i++)
        chatter(
          0.02 + 0.33 * rand(),
          1.62 + 0.8 * rand(),
          0.25,
          208 + 155 * rand(),
          0.61,
          754 + 127 * rand(),
          0.17,
        );
      break;
    case 'awkward-crow-flyby':
      chatter(0.07, 0.49, 0.84, 456, 0.29, 1114, 0.49);
      chatter(0.78, 0.61, 0.56, 372, 0.26, 896, 0.55);
      break;
    case 'sitcom-laugh-track':
      for (let i = 0; i < 27; i++) {
        const hz = 138 + 172 * rand();
        const gap = 0.139 + 0.145 * rand();
        for (let t = 0.02 + rand() * 0.43; t < 2.3 - i * 0.019; t += gap + 0.02 * rand()) {
          chatter(t, gap * (0.66 + 0.3 * rand()), 0.12 * (1 - 0.33 * t), hz, 0.28, 673 + 235 * rand(), 0.65);
        }
      }
      break;
    case 'tiny-bubble-pop':
      bubble(0.003, 1, 572);
      break;
    case 'synthetic-bubble-pop':
      bubble(0.006, 1, 373);
      bubble(0.12, 0.22, 618);
      break;
    case 'keyboard-typing-loop':
      keys(false);
      break;
    case 'slow-dell-keyboard-typing':
      keys(true);
      break;
    case 'mouse-click':
      click(0.005, 1, 1540, 0.004);
      click(0.078, 0.61, 2110, 0.007);
      break;
    case 'crisp-ui-click':
      click(0.004, 1, 1830, 0.012);
      click(0.009, 0.53, 866, 0.012);
      break;
    case 'new-notification-ping':
      bell(0.008, 1, 983, 0.08);
      break;
    case 'ui-pop-up-alert':
      bubble(0.017, 0.43, 302);
      bell(0.085, 1, 933, 0.048);
      break;
    case 'phone-notification-ping':
      bell(0.014, 0.58, 749, 0.13);
      bell(0.139, 0.92, 1191, 0.127);
      break;
    case 'sent-message-ping':
      bubble(0.018, 0.7, 546);
      bell(0.094, 0.66, 1345, 0.042);
      break;
    case 'video-call-ringtone':
      for (let t = 0.035; t < 3; t += 1.27) {
        layer(
          t,
          0.66,
          1,
          (u, z) =>
            ramp(z / 0.07) *
            ramp((1 - z) / 0.14) *
            (sine(466 * u) + sine(581 * u)) *
            (0.73 + 0.27 * sine(3 * u)),
        );
      }
      break;
    case 'record-scratch-stop':
      scratch(false);
      break;
    case 'record-scratch-rewind':
      scratch(true);
      break;
    case 'camera-shutter':
      shutter(0.129, 985, 4);
      break;
    case 'vintage-camera-shutter':
      shutter(0.105, 743, 8);
      break;
    case 'short-shutter-click':
      shutter(0.057, 1449, 0);
      break;
    case 'mechanical-clicking-loop':
      for (let i = 0; i < 21; i++) {
        click(0.016 + 0.136 * i, 0.71, 671 + 142 * rand(), 0.017);
        click(0.087 + 0.136 * i, 0.38, 1493, 0.009);
      }
      layer(0, seconds, 0.033, (t) => sine(93 * t) + 0.83 * sine(192 * t));
      break;
    case 'gear-turn-click':
      for (let i = 0; i < 8; i++)
        click(0.015 + i * 0.043 + i * i * 0.004, 1 - i * 0.053, 1024 + rand() * 435, 0.009);
      click(0.546, 0.87, 423, 0.012);
      break;
    case 'light-clock-tick':
      for (let i = 0; i < 50; i++) {
        click(0.061 + i, 0.47, i % 2 ? 1381 : 995, 0.0076);
        click(0.071 + i, 0.27, 670, 0.008);
      }
      break;
    case 'clean-ding':
      bell(0.005, 1, 1139, 0.283);
      break;
    case 'censor-beep':
      layer(0, seconds, 1, (t) => sine(946 * t));
      break;
    case 'cash-register-success':
      shutter(0.08, 801, 7);
      click(0.296, 0.9, 237, 0.038);
      bell(0.158, 0.61, 1356, 0.357);
      for (let i = 0; i < 6; i++) bell(0.31 + 0.114 * i, 0.13, 1720 + 1020 * rand(), 0.061);
      break;
    case 'glitchy-tv-signal':
      layer(
        0,
        seconds,
        1,
        (t) =>
          (0.4 * random() + 0.6 * Math.sign(sine((420 + 180 * sine(t * 4)) * t))) *
          (sine(18 * t) + 0.72 * sine(8 * t) > 0.26 ? 0.7 : 0.056),
      );
      break;
    case 'tv-switch-off-noise': {
      const staticBand = resonator();
      layer(
        0,
        seconds,
        1,
        (t, z) =>
          staticBand(random(), 5500 * (1 - z) + 400, 2200) * pow(1 - z, 3) +
          0.1 * sine(3850 * t - 8172 * t * t),
      );
      click(0.101, 0.86, 733, 0.008);
      break;
    }
    case 'success-chime':
      bell(0.005, 0.62, 841, 0.095);
      bell(0.129, 0.83, 1226, 0.163);
      break;
    default:
      throw new Error('No instrument for ' + id);
  }

  // A short diffuse room for mechanical gestures, a larger space for reactions.
  const room = id === 'anime-wow-reaction' ? 0.32 : id === 'vine-boom-impact' ? 0.21 : 0.036;
  for (const delay of [room, room * 1.37]) {
    const offset = Math.round(delay * rate);
    const reflection = room > 0.04 ? 0.28 : 0.072;
    for (let i = offset; i < samples.length; i++) samples[i] += reflection * samples[i - offset];
  }
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    samples[i] *= ramp(i / 65) * ramp((samples.length - 1 - i) / 720);
    peak = max(peak, abs(samples[i]));
  }
  assert.ok(peak > 0 && Number.isFinite(peak), id);
  mixCue(samples, id, rate, peak);
  return samples;
}

const binary = process.env.FFMPEG_PATH || (staticFfmpeg && existsSync(staticFfmpeg) ? staticFfmpeg : 'ffmpeg');

function ffmpeg(args, input) {
  const result = spawnSync(binary, ['-nostdin', '-loglevel', 'error', ...args], {
    input,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr.toString());
  return result.stdout;
}

function envelope(samples) {
  const peaks = Array(96).fill(0);
  for (let i = 0; i < samples.length; i++) {
    const bin = Math.floor((i * peaks.length) / samples.length);
    peaks[bin] = max(peaks[bin], abs(samples[i]));
  }
  const peak = max(...peaks);
  assert.ok(peak > 0.02 && peak < 0.99, 'Silent or clipped audio: ' + peak);
  return peaks.map((v) => Number((v / peak).toFixed(3)));
}

const write = process.argv.includes('--write');
const waves = write ? {} : JSON.parse(readFileSync(wavesPath, 'utf8'));
const ids = new Set();
for (const item of catalog) {
  const { id, seconds } = item;
  assert.match(id, /^[a-z0-9-]+$/);
  assert.ok(!ids.has(id), id);
  ids.add(id);
  const path = join(directory, id + '.mp3');
  assert.ok(Number.isFinite(targetDb[id]), id + ' has no mix target');
  const samples = synthesize(item);
  if (write) {
    ffmpeg(
      [
        '-y',
        '-f',
        'f32le',
        '-ar',
        String(rate),
        '-ac',
        '1',
        '-i',
        'pipe:0',
        '-map_metadata',
        '-1',
        '-codec:a',
        'libmp3lame',
        '-b:a',
        '160k',
        path,
      ],
      Buffer.from(samples.buffer),
    );
  }
  const bytes = ffmpeg(['-i', path, '-ar', String(rate), '-ac', '1', '-f', 'f32le', 'pipe:1']);
  const decoded = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
  assert.equal(decoded.length, Math.round(rate * seconds), id + ' duration');
  let decodedPower = 0;
  let energy = 0,
    residual = 0;
  for (let i = 0; i < samples.length; i++) {
    energy += samples[i] ** 2;
    residual += (samples[i] - decoded[i]) ** 2;
    decodedPower += decoded[i] ** 2;
  }
  assert.ok(residual < 0.13 * energy, id + ' differs from intended synthesis');
  const db = 10 * Math.log10(decodedPower / decoded.length);
  assert.ok(abs(db - targetDb[id]) < 2.5, id + ' RMS drift ' + db);
  const peaks = envelope(decoded);
  if (write) waves[id] = peaks;
  else {
    assert.equal(waves[id].length, 96);
    assert.ok(
      peaks.every((v, i) => abs(waves[id][i] - v) < 0.005),
      id + ' waveform',
    );
  }
}
assert.equal(ids.size, 39);
assert.deepEqual(
  [...ids].sort(),
  readdirSync(directory)
    .filter((f) => f.endsWith('.mp3'))
    .map((f) => f.slice(0, -4))
    .sort(),
);
if (write)
  writeFileSync(
    wavesPath,
    '{\n' +
      catalog.map(({ id }) => '  ' + JSON.stringify(id) + ': ' + JSON.stringify(waves[id])).join(',\n') +
      '\n}\n',
  );
console.log(
  'Checked ' +
    ids.size +
    ' synthesized sound effects, decoded durations, PCM residuals, peaks and waveform bins.',
);
