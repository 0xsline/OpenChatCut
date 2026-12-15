/**
 * Shared contract for the opt-in Ralph loop (issue #62).
 *
 * The server owns every decision; the browser only reads this state from the
 * run metadata and SSE `ralph` events. The loop is off unless explicitly
 * enabled by the request (`ralphLoop: true`).
 */

export const DEFAULT_RALPH_ITERATIONS = 20;
export const MIN_RALPH_ITERATIONS = 1;
export const MAX_RALPH_ITERATIONS = 50;

/** A standalone line with this marker, or a sentence ending with it, stops the loop. */
export const RALPH_STOP_MARKER = 'STOP.';

export type RalphLoopStatus = 'off' | 'running' | 'awaiting-input' | 'stopped';

export type RalphStopReason =
  | 'stop-marker'
  | 'tool-failure'
  | 'confirmation-required'
  | 'max-iterations'
  | 'no-tool-progress';

export type RalphPauseReason = 'ask-followup' | 'user-input-required';

export type RalphLoopEvent = 'started' | 'continued' | 'stopped' | 'paused' | 'resumed';

export interface RalphPendingInput {
  /** Tool that produced the pause (currently ask_followup_questions). */
  readonly tool: string;
  /** Widget text shown to the user, retained so a refresh can restore the card. */
  readonly text: string;
  /** Recovery attempt that paused; a newer attempt means the user answered. */
  readonly attemptNumber?: number;
}

export interface RalphLoopState {
  readonly enabled: boolean;
  readonly maxIterations: number;
  /** Number of automatic continuation prompts already injected. */
  readonly iteration: number;
  readonly status: RalphLoopStatus;
  readonly stopReason: RalphStopReason | null;
  readonly pauseReason: RalphPauseReason | null;
  /** Machine-readable hint for the UI: auto-continue, await-user-answer, or null. */
  readonly nextStep: string | null;
  readonly lastTool: string | null;
  readonly lastToolSuccess: boolean | null;
  readonly confirmationPending: boolean;
  /** Successful/failed tool outcomes observed since the last loop decision. */
  readonly toolCallsSinceDecision: number;
  readonly pendingInput: RalphPendingInput | null;
}

export function normalizeRalphIterations(value: unknown): number {
  return typeof value === 'number'
    && Number.isSafeInteger(value)
    && value >= MIN_RALPH_ITERATIONS
    && value <= MAX_RALPH_ITERATIONS
    ? value
    : DEFAULT_RALPH_ITERATIONS;
}
