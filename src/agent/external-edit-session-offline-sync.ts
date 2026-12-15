// Store synchronization for offline edit-session hosts: lease/liveness checks,
// draft reconciliation and checkpoint refresh. Kept host-agnostic so the
// offline runtime file stays within the source-size gate.
import type { ProjectDoc } from '../editor/types.ts';
import {
  checkpointExternalEditSession,
  revisionOf,
  type ExternalDraftCheckpoint,
  type ExternalEditSession,
} from './external-edit-session.ts';
import {
  reconcileExternalEditSessions,
  refreshRebasedDraftCheckpoints,
} from './external-edit-session-reconcile.ts';
import {
  isCurrentExternalSession,
  type PublishOutcome,
  type VersionedExternalSession,
} from './external-edit-session-host.ts';

export interface OfflineSessionSyncInput<
  T extends VersionedExternalSession,
  TClaim extends { baseRevision: string },
> {
  readonly sessions: Map<string, T>;
  readonly persistence: {
    renewOwnership: (
      claim: TClaim,
      expectedRevision: string,
    ) => Promise<{ readonly status: string; readonly claim?: TClaim; readonly doc?: ProjectDoc }>;
    saveCheckpoint?: (input: {
      projectId: string;
      expectedRevision: string;
      checkpoint: ExternalDraftCheckpoint;
      ownership: TClaim;
      canSave: () => boolean;
    }) => Promise<unknown>;
  };
  readonly disposed: boolean;
  readonly browserConnected: boolean;
  readonly projectId: string;
  readonly editorUrl: string;
  readonly ownership: TClaim;
  readonly expectedRevision: string;
  readonly failActiveSessions: (status: Extract<PublishOutcome, 'cancelled' | 'stale'>) => void;
  readonly publish: (state: T, session: ExternalEditSession) => T;
  readonly error: (outcome: PublishOutcome, message: string) => Error;
  readonly onLive: (doc: ProjectDoc, revision: string, claim: TClaim) => void;
}

export interface OfflineLiveSnapshot<TClaim> {
  readonly doc: ProjectDoc;
  readonly revision: string;
  readonly claim: TClaim;
}

/** Verify liveness/ownership and adopt the latest stored document + revision. */
export async function refreshOfflineEditAvailability<
  T extends VersionedExternalSession,
  TClaim extends { baseRevision: string },
>(input: OfflineSessionSyncInput<T, TClaim>): Promise<OfflineLiveSnapshot<TClaim>> {
  if (input.disposed) {
    input.failActiveSessions('cancelled');
    throw input.error('cancelled', 'The MCP transport session is closed or expired.');
  }
  if (input.browserConnected) {
    input.failActiveSessions('stale');
    throw input.error(
      'stale',
      `Project ${input.projectId} is now open in a browser editor. Start a new MCP session and use ${input.editorUrl}.`,
    );
  }
  const renewed = await input.persistence.renewOwnership(input.ownership, input.expectedRevision);
  if (renewed.status !== 'renewed' || !renewed.claim || !renewed.doc) {
    input.failActiveSessions('stale');
    throw input.error(
      'stale',
      `Stored project ${input.projectId} changed ownership or revision during the offline edit. Start a new MCP session.`,
    );
  }
  const revision = revisionOf(renewed.doc);
  const claim = { ...renewed.claim, baseRevision: revision } as TClaim;
  input.onLive(renewed.doc, revision, claim);
  return { doc: renewed.doc, revision, claim };
}

/** Refresh the lease and rebuild active drafts around any stored-project drift. */
export async function validateOfflineEditAvailability<
  T extends VersionedExternalSession,
  TClaim extends { baseRevision: string },
>(input: OfflineSessionSyncInput<T, TClaim>): Promise<OfflineLiveSnapshot<TClaim>> {
  const live = await refreshOfflineEditAvailability(input);
  const reconciled = reconcileExternalEditSessions(
    [...input.sessions.values()],
    live.doc,
    live.revision,
    (state, session) => input.publish(state, session),
  );
  if (reconciled.status === 'conflict') {
    input.failActiveSessions('stale');
    throw input.error(
      'stale',
      `Stored project ${input.projectId} has conflicting edits (${reconciled.conflicts.slice(0, 5).join(', ')}). Start a new MCP session.`,
    );
  }
  const saveCheckpoint = input.persistence.saveCheckpoint;
  if (!saveCheckpoint) return live;
  await refreshRebasedDraftCheckpoints(
    reconciled.changed.filter((state) => state.session.operationCount > 0),
    (state) => input.persistence.saveCheckpoint!({
      projectId: input.projectId,
      expectedRevision: live.revision,
      checkpoint: checkpointExternalEditSession(state.session),
      ownership: live.claim,
      canSave: () => !input.disposed && !input.browserConnected
        && isCurrentExternalSession(input.sessions, state, 'drafting'),
    }),
  );
  return live;
}
