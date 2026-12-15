// Pure helpers for hosts that keep versioned external edit sessions in memory.
// Publishing compares object identity + generation so a late async result can
// never replace a newer terminal state; the host supplies its own error type.
import type { ExternalEditSession, ExternalEditSessionTerminalStatus } from './external-edit-session.ts';

export interface VersionedExternalSession {
  readonly session: ExternalEditSession;
  readonly generation: number;
}

export type PublishOutcome = 'cancelled' | 'stale';
export type PublishErrorFactory = (outcome: PublishOutcome, message: string) => Error;

export function isCurrentExternalSession<T extends VersionedExternalSession>(
  sessions: ReadonlyMap<string, T>,
  expected: T,
  status?: ExternalEditSession['status'],
): boolean {
  const current = sessions.get(expected.session.id);
  return Boolean(
    current
    && current.session === expected.session
    && current.generation === expected.generation
    && (status === undefined || current.session.status === status),
  );
}

export function publishExternalSession<T extends VersionedExternalSession>(
  sessions: Map<string, T>,
  expected: T,
  session: ExternalEditSession,
  disposed: boolean,
  error: PublishErrorFactory,
): T {
  if (!isCurrentExternalSession(sessions, expected)) {
    const outcome: PublishOutcome = disposed ? 'cancelled' : 'stale';
    throw error(outcome, `Edit session ${expected.session.id} changed while an offline operation was running.`);
  }
  const next = { session, generation: expected.generation + 1 } as T;
  sessions.set(session.id, next);
  return next;
}

export function publishAppliedExternalSession<T extends VersionedExternalSession>(
  sessions: Map<string, T>,
  expected: T,
  session: ExternalEditSession,
  disposed: boolean,
  error: PublishErrorFactory,
): T {
  if (isCurrentExternalSession(sessions, expected)) {
    return publishExternalSession(sessions, expected, session, disposed, error);
  }
  const current = sessions.get(expected.session.id);
  if (!disposed || !current) {
    throw error('stale', `Edit session ${expected.session.id} changed while an offline operation was running.`);
  }
  const next = { session, generation: current.generation + 1 } as T;
  sessions.set(session.id, next);
  return next;
}

export function finishExternalSessionIfCurrent<T extends VersionedExternalSession>(
  sessions: Map<string, T>,
  expected: T,
  status: ExternalEditSessionTerminalStatus,
  disposed: boolean,
  error: PublishErrorFactory,
  finish: (session: ExternalEditSession, status: ExternalEditSessionTerminalStatus) => ExternalEditSession,
): void {
  if (isCurrentExternalSession(sessions, expected)) {
    publishExternalSession(sessions, expected, finish(expected.session, status), disposed, error);
  }
}
