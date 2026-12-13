// Re-check scheduling for GL previews waiting on media (a video frame, an image, a .cube LUT).
//
// Waiting used to re-check every animation frame until the media was ready. Media that never becomes ready
// (an offline file, a LUT that never settles) then kept a 60 fps loop running for as long as the clip stayed
// under the playhead, paused or not. Now the first WAIT_FAST_CHECKS re-checks still run every frame, so
// normal loading shows without delay, and later ones every WAIT_SLOW_MS. An export render (`blocking`) keeps
// checking every frame: it holds the render until ready, so a slower check would only slow the export.

export const WAIT_FAST_CHECKS = 30;
export const WAIT_SLOW_MS = 250;

export interface WaitTimers {
  requestFrame: (callback: () => void) => number;
  cancelFrame: (id: number) => void;
  setTimer: (callback: () => void, ms: number) => unknown;
  clearTimer: (id: unknown) => void;
}

const browserTimers: WaitTimers = {
  requestFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (id) => cancelAnimationFrame(id),
  setTimer: (callback, ms) => setTimeout(callback, ms),
  clearTimer: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

export interface WaitScheduler {
  /** Run `callback` at the next re-check. Only one re-check is pending at a time. */
  schedule: (callback: () => void) => void;
  cancel: () => void;
}

export function createWaitScheduler(blocking: boolean, timers: WaitTimers = browserTimers): WaitScheduler {
  let checks = 0;
  let frame = 0;
  let timer: unknown = null;
  const cancel = () => {
    if (frame) timers.cancelFrame(frame);
    if (timer !== null) timers.clearTimer(timer);
    frame = 0;
    timer = null;
  };
  return {
    schedule(callback) {
      cancel();
      checks += 1;
      if (blocking || checks <= WAIT_FAST_CHECKS) {
        frame = timers.requestFrame(() => { frame = 0; callback(); });
      } else {
        timer = timers.setTimer(() => { timer = null; callback(); }, WAIT_SLOW_MS);
      }
    },
    cancel,
  };
}
