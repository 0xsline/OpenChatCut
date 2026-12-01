// Public types for the external bridge runtime, split out to respect the
// 500-line source ceiling.
import type { Proposal } from './proposal';
import type { ApprovalDetail } from './approval-details';

export interface ExternalProposalSnapshot { proposal: Proposal | null; stale: boolean }

/** Confirmation request for a real-project tool (generation/export/import/…)
 * issued from an external session; the user decides in the OpenChatCut UI. */
export interface ExternalGuardRequest {
  kind: 'real_tool_confirmation';
  id: string;
  sessionId: string;
  tool: string;
  summary: string;
  details: readonly ApprovalDetail[];
  argsDigest: string;
  operationId?: string;
}

export interface ExternalBridgeBinding {
  projectId: string;
  editorInstanceId: string;
  baseRevision: string;
}
