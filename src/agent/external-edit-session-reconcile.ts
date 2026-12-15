// Reconcile drafting edit sessions with stored-project changes that happened
// while the draft was open. Kept out of the offline runtime (and usable by any
// other runtime) so merge semantics live in one pure, testable place.
import { makeDraft } from '../editor/store.ts';
import type { ProjectDoc } from '../editor/types.ts';
import { revisionOf, type ExternalEditSession } from './external-edit-session.ts';
import { mergeProjectEdit } from './external-edit-merge.ts';

export type ExternalEditSessionReconcileResult =
  | { readonly status: 'conflict'; readonly conflicts: readonly string[] }
  | { readonly status: 'ok'; readonly session: ExternalEditSession };

/**
 * Three-way merge one drafting session onto the live document. Returns the
 * same session object when nothing changed so callers can cheaply skip work.
 */
export function reconcileExternalEditSession(
  session: ExternalEditSession,
  liveDoc: ProjectDoc,
  liveRevision = revisionOf(liveDoc),
): ExternalEditSessionReconcileResult {
  if (session.status !== 'drafting' || !session.draft) return { status: 'ok', session };
  const merged = mergeProjectEdit(session.baseDoc, session.draft.getDoc(), liveDoc);
  if (merged.status === 'conflict') return merged;
  if (
    session.baseRevision === liveRevision
    && revisionOf(merged.doc) === revisionOf(session.draft.getDoc())
  ) return { status: 'ok', session };
  return {
    status: 'ok',
    session: {
      ...session,
      baseDoc: liveDoc,
      baseRevision: liveRevision,
      draft: makeDraft(merged.doc),
      updatedAt: Date.now(),
    },
  };
}

export type ReconcileDraftStatesResult<T> =
  | { readonly status: 'conflict'; readonly conflicts: readonly string[] }
  | { readonly status: 'ok'; readonly changed: readonly T[] };

/** Reconcile every drafting state, publishing replacements through `replace`. */
export function reconcileExternalEditSessions<T extends { readonly session: ExternalEditSession }>(
  states: readonly T[],
  liveDoc: ProjectDoc,
  liveRevision: string,
  replace: (state: T, session: ExternalEditSession) => T,
): ReconcileDraftStatesResult<T> {
  const changed: T[] = [];
  for (const state of states) {
    const result = reconcileExternalEditSession(state.session, liveDoc, liveRevision);
    if (result.status === 'conflict') return result;
    if (result.session !== state.session) changed.push(replace(state, result.session));
  }
  return { status: 'ok', changed };
}

/** Best-effort checkpoint refresh after a safe rebase; failures are warnings. */
export async function refreshRebasedDraftCheckpoints<T>(
  states: readonly T[],
  save: (state: T) => Promise<unknown>,
): Promise<void> {
  for (const state of states) {
    try {
      await save(state);
    } catch (error) {
      process.emitWarning(`Failed to refresh the rebased edit draft checkpoint: ${
        error instanceof Error ? error.message : String(error)}`);
    }
  }
}

/** Commit-time reconciliation callback: merged document or null on conflict. */
export function mergeExternalDraftForCommit(
  baseDoc: ProjectDoc,
  draftDoc: ProjectDoc,
  liveDoc: ProjectDoc,
): ProjectDoc | null {
  const merged = mergeProjectEdit(baseDoc, draftDoc, liveDoc);
  return merged.status === 'merged' ? merged.doc : null;
}
