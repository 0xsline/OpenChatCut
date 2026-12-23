import assert from 'node:assert/strict';
import { normalizeAgentRuntimeSidecar } from './agentRuntimeCodec';

const projectId = 'project-sidecar-recovery';
const digest = 'a'.repeat(64);
const validRun = {
  version: 1,
  runId: 'run-valid',
  projectId,
  status: 'completed',
  askOnly: false,
  userInputPreview: 'valid run',
  userInputDigest: digest,
  createdAt: 1,
  updatedAt: 2,
  artifactIds: [],
  checkpointIds: [],
  proposalIds: [],
  events: [{
    eventId: 'event-valid',
    projectId,
    runId: 'run-valid',
    sequence: 1,
    type: 'final',
    createdAt: 2,
  }],
};
const malformedRun = {
  ...validRun,
  runId: 'run-malformed',
  userInputPreview: 'legacy malformed run',
  events: [{ name: 'legacy event has no durable event identity' }],
};
const validApproval = {
  version: 1,
  approvalId: 'approval-valid',
  projectId,
  runId: 'run-valid',
  toolCallId: 'tool-valid',
  toolName: 'read_project',
  argsDigest: digest,
  status: 'allowed',
  createdAt: 1,
};
const malformedApproval = {
  projectId,
  approvalId: 'approval-malformed',
  runId: 'run-valid',
};
const validCheckpoint = {
  version: 1,
  checkpointId: 'checkpoint-valid',
  projectId,
  runId: 'run-valid',
  summary: 'valid checkpoint',
  sourceMessageCount: 1,
  sourceDigest: digest,
  sourceArtifactId: 'artifact-valid',
  createdAt: 1,
};
const malformedCheckpoint = {
  projectId,
  checkpointId: 'checkpoint-malformed',
  runId: 'run-valid',
};
const validArtifact = {
  projectId,
  artifactId: 'artifact-valid',
  runId: 'run-valid',
  kind: 'tool-result',
  bodySha256: digest,
  originalBytes: 1,
  originalChars: 1,
  createdAt: 1,
  redacted: true,
  binaryOmitted: false,
};
const malformedArtifact = {
  projectId,
  artifactId: 'artifact-malformed',
  runId: 'run-valid',
  kind: 'old-kind',
};
const normalized = normalizeAgentRuntimeSidecar(projectId, {
  version: 1,
  revision: 5,
  projectId,
  durability: 'local-sidecar',
  updatedAt: 5,
  runs: [validRun, malformedRun],
  approvals: [validApproval, malformedApproval],
  checkpoints: [validCheckpoint, malformedCheckpoint],
  artifacts: [validArtifact, malformedArtifact],
});
assert.deepEqual(normalized.runs.map((run) => run.runId), ['run-valid']);
assert.deepEqual(normalized.approvals.map((approval) => approval.approvalId), ['approval-valid']);
assert.deepEqual(normalized.checkpoints.map((checkpoint) => checkpoint.checkpointId), ['checkpoint-valid']);
assert.deepEqual(normalized.artifacts.map((artifact) => artifact.artifactId), ['artifact-valid']);
assert.equal(normalized.revision, 5);
assert.throws(
  () => normalizeAgentRuntimeSidecar(projectId, { version: 2, projectId }),
  /not supported/,
  'future sidecar versions still fail closed',
);
console.log('Agent runtime sidecar recovery: malformed history rows are isolated; valid rows survive and new runs can proceed');

