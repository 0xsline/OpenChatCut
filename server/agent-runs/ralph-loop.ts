import type { ModelMessage } from 'ai';
import {
  DEFAULT_RALPH_ITERATIONS,
  RALPH_STOP_MARKER,
  normalizeRalphIterations,
  type RalphLoopEvent,
  type RalphLoopState,
  type RalphPendingInput,
  type RalphPauseReason,
  type RalphStopReason,
} from '../../shared/agent-ralph';

export type { RalphLoopState } from '../../shared/agent-ralph';

/**
 * The Ralph loop state machine. It is deliberately pure: the executor records
 * tool outcomes, persists this state in the recovery checkpoint, and turns the
 * returned decisions into continuation messages, pauses, or a normal finish.
 */

function objectRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function shortString(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length <= max ? value : null;
}

const STOP_REASONS: ReadonlySet<RalphStopReason> = new Set([
  'stop-marker', 'tool-failure', 'confirmation-required', 'max-iterations', 'no-tool-progress',
]);
const PAUSE_REASONS: ReadonlySet<RalphPauseReason> = new Set(['ask-followup', 'user-input-required']);

export function createRalphLoop(enabled: boolean, maxIterations: number = DEFAULT_RALPH_ITERATIONS): RalphLoopState {
  const active = enabled === true;
  return {
    enabled: active,
    maxIterations: normalizeRalphIterations(maxIterations),
    iteration: 0,
    status: active ? 'running' : 'off',
    stopReason: null,
    pauseReason: null,
    nextStep: null,
    lastTool: null,
    lastToolSuccess: null,
    confirmationPending: false,
    toolCallsSinceDecision: 0,
    pendingInput: null,
  };
}

/** Read a persisted state back, always keeping the current request's opt-in config authoritative. */
export function restoreRalphLoop(value: unknown, enabled: boolean, maxIterations: number): RalphLoopState {
  const base = createRalphLoop(enabled, maxIterations);
  if (!base.enabled || !objectRecord(value)) return base;
  const iteration = typeof value.iteration === 'number' && Number.isSafeInteger(value.iteration) && value.iteration >= 0
    ? Math.min(value.iteration, base.maxIterations)
    : 0;
  const status = value.status === 'awaiting-input' || value.status === 'stopped' || value.status === 'running'
    ? value.status
    : 'running';
  const stopReason = STOP_REASONS.has(value.stopReason as RalphStopReason)
    ? value.stopReason as RalphStopReason
    : null;
  const pauseReason = PAUSE_REASONS.has(value.pauseReason as RalphPauseReason)
    ? value.pauseReason as RalphPauseReason
    : null;
  const pendingInput = objectRecord(value.pendingInput)
    && typeof value.pendingInput.tool === 'string'
    && typeof value.pendingInput.text === 'string'
    ? {
        tool: value.pendingInput.tool,
        text: value.pendingInput.text,
        ...(typeof value.pendingInput.attemptNumber === 'number'
          && Number.isSafeInteger(value.pendingInput.attemptNumber)
          && value.pendingInput.attemptNumber >= 0
          ? { attemptNumber: value.pendingInput.attemptNumber } : {}),
      }
    : null;
  const count = typeof value.toolCallsSinceDecision === 'number'
    && Number.isSafeInteger(value.toolCallsSinceDecision) && value.toolCallsSinceDecision >= 0
    ? value.toolCallsSinceDecision : 0;
  return {
    ...base,
    iteration,
    status,
    stopReason,
    pauseReason,
    nextStep: shortString(value.nextStep, 128),
    lastTool: shortString(value.lastTool, 128),
    lastToolSuccess: typeof value.lastToolSuccess === 'boolean' ? value.lastToolSuccess : null,
    confirmationPending: value.confirmationPending === true,
    toolCallsSinceDecision: count,
    pendingInput,
  };
}

export function parseRalphLoopState(value: unknown): RalphLoopState | null {
  if (!objectRecord(value) || typeof value.enabled !== 'boolean') return null;
  const restored = restoreRalphLoop(value, value.enabled, normalizeRalphIterations(value.maxIterations));
  return restored;
}

/** Tool result shapes that hand control back to the user before money or destructive work. */
export function ralphConfirmationRequired(result: unknown): boolean {
  if (!objectRecord(result)) return false;
  return result.needsConfirm === true
    || result.needs_confirmation === true
    || result.requiresConfirmation === true
    || result.requires_confirmation === true
    || result.confirmationRequired === true
    || result.confirmation_required === true
    || result.approvalRequired === true
    || result.approval_required === true
    || result.requiresApproval === true
    || result.requires_approval === true
    || result.pendingApproval === true
    || result.pending_approval === true
    || result.status === 'awaiting_confirmation'
    || result.status === 'awaiting_approval'
    || result.phase === 'preview';
}

export function recordRalphToolOutcome(
  state: RalphLoopState | undefined,
  input: { readonly name: string; readonly success: boolean; readonly result: unknown },
): RalphLoopState | undefined {
  if (!state?.enabled || state.status !== 'running') return state;
  return {
    ...state,
    toolCallsSinceDecision: state.toolCallsSinceDecision + 1,
    lastTool: input.name,
    lastToolSuccess: input.success,
    confirmationPending: state.confirmationPending
      || (input.success && ralphConfirmationRequired(input.result)),
  };
}

/** STOP. on its own line, or a final sentence ending in STOP. (e.g. "Video selesai. STOP."). */
export function hasRalphStopMarker(text: string): boolean {
  const lines = text.split(/\r?\n/);
  for (const line of lines) if (line.trim() === RALPH_STOP_MARKER) return true;
  const last = [...lines].reverse().find((line) => line.trim().length > 0)?.trim() ?? '';
  return last.endsWith(` ${RALPH_STOP_MARKER}`);
}

export type RalphTurnDecision =
  | { readonly action: 'continue'; readonly state: RalphLoopState; readonly message: ModelMessage }
  | { readonly action: 'finish'; readonly state: RalphLoopState; readonly reason: RalphStopReason | null };

function stop(state: RalphLoopState, reason: RalphStopReason): RalphTurnDecision {
  return {
    action: 'finish',
    state: { ...state, status: 'stopped', stopReason: reason, pauseReason: null, nextStep: null },
    reason,
  };
}

/**
 * Decide what follows a completed model turn. A turn only earns another
 * automatic round when it contains a successful tool outcome; STOP., a pending
 * confirmation, an unresolved failure, or the iteration cap ends the loop.
 */
export function decideRalphAfterTurn(
  state: RalphLoopState,
  input: { readonly text: string; readonly hasUnresolvedToolFailures: boolean },
): RalphTurnDecision {
  if (!state.enabled || state.status !== 'running') {
    return { action: 'finish', state, reason: null };
  }
  if (hasRalphStopMarker(input.text)) return stop(state, 'stop-marker');
  if (input.hasUnresolvedToolFailures || (state.toolCallsSinceDecision > 0 && state.lastToolSuccess === false)) {
    return stop(state, 'tool-failure');
  }
  if (state.confirmationPending) return stop(state, 'confirmation-required');
  if (state.toolCallsSinceDecision === 0 || state.lastToolSuccess !== true) {
    return stop(state, 'no-tool-progress');
  }
  if (state.iteration >= state.maxIterations) return stop(state, 'max-iterations');
  const iteration = state.iteration + 1;
  const next: RalphLoopState = {
    ...state,
    iteration,
    status: 'running',
    stopReason: null,
    pauseReason: null,
    nextStep: 'auto-continue',
    confirmationPending: false,
    toolCallsSinceDecision: 0,
  };
  return { action: 'continue', state: next, message: ralphContinueMessage(iteration, state.maxIterations) };
}

export function ralphContinueMessage(iteration: number, maxIterations: number): ModelMessage {
  return {
    role: 'user',
    content: [
      `<ralph_continue iteration="${iteration}" max="${maxIterations}">`,
      'The runtime is continuing this task automatically because the previous tool work succeeded.',
      'Inspect the latest results and take the next concrete step with tools instead of asking the user to type "continue".',
      `When the whole workflow is complete, when a step failed irreparably, or when the user must decide or confirm something, end the reply with \`${RALPH_STOP_MARKER}\` on its own line and then call no more tools.`,
      '</ralph_continue>',
    ].join('\n'),
  } as ModelMessage;
}

export function ralphInstructions(state: RalphLoopState | undefined): string {
  if (!state?.enabled) return '';
  return [
    '',
    '',
    '# Ralph loop (automatic continuation)',
    `- This run may continue automatically after a successful tool result while work remains (at most ${state.maxIterations} automatic continuations).`,
    '- Do not ask the user to type "continue" just to advance the workflow.',
    `- The runtime injects a \`<ralph_continue>\` instruction when it continues. Follow it with tools.`,
    `- You may end the loop yourself at any time by giving one final reply whose last line is \`${RALPH_STOP_MARKER}\`.`,
    '- End this way when the whole workflow is complete, when a step failed irreparably, or when you need the user to choose or confirm something.',
    `- After writing \`${RALPH_STOP_MARKER}\`, call no tools and wait for the user.`,
    '- The runtime also stops on an unresolved tool failure, a confirmation gate (needsConfirm/needs_confirmation), or the iteration limit.',
  ].join('\n');
}

export function pauseRalphForUserInput(
  state: RalphLoopState,
  input: { readonly tool: string; readonly text: string; readonly attemptNumber?: number; readonly reason?: RalphPauseReason },
): RalphLoopState {
  const pendingInput: RalphPendingInput = {
    tool: input.tool,
    text: input.text,
    ...(input.attemptNumber === undefined ? {} : { attemptNumber: input.attemptNumber }),
  };
  return {
    ...state,
    status: 'awaiting-input',
    stopReason: null,
    pauseReason: input.reason ?? 'ask-followup',
    nextStep: 'await-user-answer',
    lastTool: input.tool,
    lastToolSuccess: true,
    toolCallsSinceDecision: 0,
    confirmationPending: false,
    pendingInput,
  };
}

export function resumeRalphAfterUserInput(state: RalphLoopState): RalphLoopState {
  if (state.status !== 'awaiting-input') return state;
  return {
    ...state,
    status: 'running',
    pauseReason: null,
    nextStep: null,
    toolCallsSinceDecision: 0,
    pendingInput: null,
  };
}

/** True when a resumed awaiting-input state was continued by a new attempt (the user answered). */
export function ralphResumedByAnswer(state: RalphLoopState, attemptNumber: number | undefined): boolean {
  const pausedAt = state.pendingInput?.attemptNumber;
  return typeof pausedAt === 'number' && typeof attemptNumber === 'number' && attemptNumber > pausedAt;
}

/** Event payload for SSE; the widget text stays in the checkpoint/metadata, not in the event buffer. */
export function ralphEventData(state: RalphLoopState, event: RalphLoopEvent): Record<string, unknown> {
  return {
    event,
    enabled: state.enabled,
    status: state.status,
    iteration: state.iteration,
    maxIterations: state.maxIterations,
    stopReason: state.stopReason,
    pauseReason: state.pauseReason,
    nextStep: state.nextStep,
    lastTool: state.lastTool,
    lastToolSuccess: state.lastToolSuccess,
    confirmationPending: state.confirmationPending,
    toolCallsSinceDecision: state.toolCallsSinceDecision,
    ...(state.pendingInput ? { pendingInput: { tool: state.pendingInput.tool } } : {}),
  };
}
