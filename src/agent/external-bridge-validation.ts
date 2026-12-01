// Binding/session validation for the external bridge runtime, split out of
// external-bridge-runtime.ts to respect the 500-line source ceiling.
import type { ProjectDoc } from '../editor/types';
import {
  ExternalEditSessionOutcomeError, revisionOf, type ExternalEditSession,
} from './external-edit-session';
import { validateExternalBridgeBinding } from './external-bridge-session';
import type { ExternalBridgeBinding } from './external-bridge-types';

export interface BridgeValidationContext {
  readonly projectId: string;
  readonly editorInstanceId: string;
  readonly sessions: ReadonlyMap<string, ExternalEditSession>;
  currentDoc(): ProjectDoc;
  terminalRevision(sessionId: string): string | undefined;
  markStale(session: ExternalEditSession): Promise<void>;
}

export function validateBridgeBinding(
  context: BridgeValidationContext,
  binding: ExternalBridgeBinding,
): Promise<void> {
  return validateExternalBridgeBinding({
    binding,
    projectId: context.projectId,
    editorInstanceId: context.editorInstanceId,
    sessions: context.sessions,
    currentDoc: context.currentDoc(),
    markStale: (session) => context.markStale(session),
  });
}

export async function validateTerminalReadBinding(
  context: BridgeValidationContext,
  binding: ExternalBridgeBinding,
  session: ExternalEditSession,
): Promise<void> {
  if (binding.projectId !== context.projectId || binding.editorInstanceId !== context.editorInstanceId) {
    await validateBridgeBinding(context, binding);
    return;
  }
  const currentRevision = revisionOf(context.currentDoc());
  if (binding.baseRevision === currentRevision) return;
  if ((session.status === 'applied' || session.status === 'rejected')
    && context.terminalRevision(session.id) === currentRevision) return;
  await validateBridgeBinding(context, binding);
}

export function requireEditSession(
  sessions: ReadonlyMap<string, ExternalEditSession>,
  sessionId: string,
): ExternalEditSession {
  const session = sessions.get(sessionId);
  if (!session) throw new ExternalEditSessionOutcomeError('rejected', `Unknown edit session ${sessionId}`);
  return session;
}

export function bridgeBinding(
  projectId: string,
  editorInstanceId: string,
  getContext: () => { getDoc(): ProjectDoc },
): ExternalBridgeBinding {
  return { projectId, editorInstanceId, baseRevision: revisionOf(getContext().getDoc()) };
}
