// The render can legitimately take much longer than three minutes. Stop only
// if the decoder/encoder stops delivering frames (also covers finalization).
export async function watchMatteProgress(
  convert: { execute(): Promise<void>; cancel(): Promise<void> },
  frames: () => number, signal?: AbortSignal, stallMs = 180_000,
) {
  signal?.throwIfAborted();
  let seen = frames();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rejectStop!: (reason: unknown) => void;
  const stopped = new Promise<never>((_, reject) => { rejectStop = reject; });
  const stop = (error: unknown) => {
    clearTimeout(timer);
    rejectStop(error);
    void convert.cancel().catch(() => {});
  };
  const abort = () => stop(signal?.reason);
  const watch = () => {
    const next = frames();
    if (next === seen) {
      stop(new Error('Person isolation stalled. No new frames arrived; the draft was discarded.'));
      return;
    }
    seen = next;
    timer = setTimeout(watch, stallMs);
  };
  timer = setTimeout(watch, stallMs);
  signal?.addEventListener('abort', abort, { once: true });
  try {
    await Promise.race([convert.execute(), stopped]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
