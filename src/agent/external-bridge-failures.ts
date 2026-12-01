// Failure helpers for the external-editor bridge hook, split out of
// useExternalAgentBridge.ts to respect the 500-line source ceiling.
import { ExternalEditSessionOutcomeError, type ExternalEditSessionTerminalStatus } from './external-edit-session';
import { redactTextForAgentRuntime } from './runtime-artifact';

export function retryDelay(): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, 1_000);
  return promise;
}
export const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

export function failedOutcome(
  error: unknown,
  signal: AbortSignal,
): {
  outcome: Exclude<ExternalEditSessionTerminalStatus, 'applied'>;
  message: string;
} {
  const message = redactTextForAgentRuntime(
    error instanceof Error ? error.message : String(error),
  ).slice(0, 1_200) || 'External editor call failed.';
  if (error instanceof ExternalEditSessionOutcomeError) {
    return { outcome: error.outcome, message };
  }
  return {
    outcome: signal.aborted ? 'cancelled' : 'failed',
    message,
  };
}

