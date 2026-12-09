/** Run at most `max` tasks at once; the rest wait their turn (or drop out on abort). */
export function createSlotLimiter(max: number) {
  let active = 0;
  const waiting: Array<() => void> = [];
  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else active -= 1;
  };
  return async function withSlot<T>(signal: AbortSignal | undefined, run: () => Promise<T>): Promise<T> {
    if (active < max) active += 1;
    else {
      await new Promise<void>((resolve, reject) => {
        const go = () => { signal?.removeEventListener('abort', drop); resolve(); };
        const drop = () => {
          const index = waiting.indexOf(go);
          if (index >= 0) waiting.splice(index, 1);
          reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
        };
        if (signal?.aborted) { drop(); return; }
        waiting.push(go);
        signal?.addEventListener('abort', drop, { once: true });
      });
    }
    try {
      return await run();
    } finally {
      release();
    }
  };
}

// Browsers allow ~6 requests at once to one HTTP/1.1 origin. Opening a project
// fired ~120 waveform, ~75 filmstrip and ~80 music-analysis requests together,
// and the preview player's own media reads queued behind them for up to 15 s,
// so pressing play sat silent. These background reads now share at most 2 of
// those connections, leaving the rest for playback.
export const withBackgroundSlot = createSlotLimiter(2);
