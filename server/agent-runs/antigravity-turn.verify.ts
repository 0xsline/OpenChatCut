import assert from 'node:assert/strict';
import type { ModelMessage } from 'ai';
import { createRunWithCapability, flushRunPersistence, MAX_SERVER_EVENT_BYTES } from './store';
import { executeServerAntigravityTurn, type ServerAntigravityTurnDeps } from './antigravity-turn';
import { ToolActivation } from '../../src/agent/tool-activation';
import { TOOL_SCHEMAS } from '../../src/agent/tools';
import type { AgentToolSchema } from '../../src/agent/tool-schema';
import type { AntigravityTurnRequest, AntigravityTurnStreamEvent } from '../../shared/antigravity-agent';
import { resetAntigravitySessionsForTest } from '../antigravity/resume-store';
import type { ServerRun } from './store-types';
import { ToolFailureTracker } from '../../src/agent/toolFailure';
import { createAcceptanceLoop } from './acceptance-loop';

const searchMediaSchema = TOOL_SCHEMAS.find((schema) => schema.name === 'search_media')!;

function makeRun(): ServerRun {
  return createRunWithCapability({
    projectId: 'antigravity-verify-project',
    sessionGeneration: 'gen-1',
    backend: 'antigravity',
    provider: 'gemini',
    model: 'gemini-2.5-pro',
  }).run;
}

function makeInput(run: ServerRun) {
  const activation = {
    current: new ToolActivation(TOOL_SCHEMAS, [], [searchMediaSchema.name]),
    tail: Promise.resolve(),
    followupText: null,
    toolFailures: new ToolFailureTracker(),
    acceptance: createAcceptanceLoop(false, 3),
  };
  const messages: ModelMessage[] = [{ role: 'user', content: 'Find media.' }];
  return {
    run,
    messages,
    instructions: 'You are a video editor agent.',
    schemas: [searchMediaSchema] as readonly AgentToolSchema[],
    model: 'gemini-2.5-pro',
    reasoningEffort: 'medium',
    approvalMode: 'auto' as const,
    askOnly: false,
    projectId: 'antigravity-verify-project',
    maxInputTokens: 1_000_000,
    maxOutputTokens: 32_768,
    contextWindowTokens: 1_000_000,
    contextWindowEstimated: false,
    signal: new AbortController().signal,
    activation,
    requestIndex: 1,
  };
}

function sequence(events: readonly AntigravityTurnStreamEvent[]): ServerAntigravityTurnDeps {
  return {
    runTurn: async (_request, emit) => {
      for (const event of events) emit(event);
    },
  };
}

// ── Text + thinking turn + request forwarding ─────────────────────────────────
{
  resetAntigravitySessionsForTest();
  const run = makeRun();
  const input = makeInput(run);
  let captured: AntigravityTurnRequest | null = null;
  const outcome = await executeServerAntigravityTurn(input, {
    runTurn: async (request, emit) => {
      captured = request;
      emit({ type: 'session', sessionId: 'ag-sess-1' });
      emit({ type: 'thinking-delta', delta: 'checking clips' });
      emit({ type: 'text-delta', delta: 'Found ' });
      emit({ type: 'text-delta', delta: 'the clips.' });
      emit({ type: 'done' });
    },
  });
  assert.equal(captured!.reasoningEffort, 'medium');
  assert.equal(captured!.approvalMode, 'auto');
  assert.equal(outcome.text, 'Found the clips.');
  assert.equal(outcome.continued, false);
  await flushRunPersistence(run);
  assert.ok(run.events.find((e) => e.type === 'text-end'));
}

// ── Tool turn: display-only tool-result, NEVER emits tool-request ─────────────
{
  resetAntigravitySessionsForTest();
  const run = makeRun();
  const input = makeInput(run);
  const outcome = await executeServerAntigravityTurn(input, sequence([
    { type: 'text-delta', delta: 'Checking pool.', startsMessage: true },
    {
      type: 'tool-start',
      callId: 'call-1',
      name: 'mcp__openchatcut-builtin__search_media',
      args: { query: 'clips' },
    },
    {
      type: 'tool-end',
      callId: 'call-1',
      name: 'mcp__openchatcut-builtin__search_media',
      args: { query: 'clips' },
      result: { items: [{ name: 'a.mp4' }] },
      success: true,
    },
    { type: 'text-delta', delta: 'Done.', startsMessage: true },
    { type: 'done' },
  ]));
  assert.equal(outcome.text, 'Checking pool.\n\nDone.');
  await flushRunPersistence(run);
  assert.equal(run.events.find((e) => e.type === 'tool-request'), undefined,
    'antigravity must never ask the browser to execute a tool');
  const result = run.events.find((e) => e.type === 'tool-result');
  assert.ok(result, 'tool-end is surfaced as display-only tool-result');
  const resultData = result!.data as { toolCallId: string; toolName: string; result?: unknown };
  assert.equal(resultData.toolCallId, 'call-1');
  assert.deepEqual(resultData.result, { items: [{ name: 'a.mp4' }] });
}

// ── Large MCP result compaction ───────────────────────────────────────────────
{
  resetAntigravitySessionsForTest();
  const run = makeRun();
  const input = makeInput(run);
  await executeServerAntigravityTurn(input, sequence([
    { type: 'tool-start', callId: 'call-big', name: 'mcp__openchatcut-builtin__read_project', args: {} },
    {
      type: 'tool-end',
      callId: 'call-big',
      name: 'mcp__openchatcut-builtin__read_project',
      args: {},
      result: { text: 'x'.repeat(200_000) },
      success: true,
    },
    { type: 'text-delta', delta: 'Read it.' },
    { type: 'done' },
  ]));
  await flushRunPersistence(run);
  const result = run.events.find((e) => e.type === 'tool-result');
  assert.ok(result);
  assert.ok(Buffer.byteLength(JSON.stringify(result!.data)) <= MAX_SERVER_EVENT_BYTES);
}

// ── Session resume + cold-start fallback + failure invalidation ───────────────
{
  resetAntigravitySessionsForTest();
  const requests: AntigravityTurnRequest[] = [];
  const seed = makeInput(makeRun());
  await executeServerAntigravityTurn(seed, {
    runTurn: async (request, emit) => {
      requests.push(request);
      emit({ type: 'session', sessionId: 'ag-sess-gone' });
      emit({ type: 'done' });
    },
  });
  assert.equal(requests[0].sessionId, undefined);

  const resumed = makeInput(makeRun());
  resumed.messages = [
    { role: 'user', content: 'Find media.' },
    { role: 'user', content: 'Trim it.' },
  ];
  const outcome = await executeServerAntigravityTurn(resumed, {
    runTurn: async (request, emit) => {
      requests.push(request);
      if (request.sessionId) {
        emit({ type: 'error', message: 'Session not found' });
        emit({ type: 'done' });
        return;
      }
      emit({ type: 'session', sessionId: 'ag-sess-fresh' });
      emit({ type: 'text-delta', delta: 'trimmed' });
      emit({ type: 'done' });
    },
  });
  assert.equal(requests[1].sessionId, 'ag-sess-gone');
  assert.equal(requests[2].sessionId, undefined);
  assert.match(requests[2].prompt, /Find media\./);
  assert.equal(outcome.text, 'trimmed');

  // Failed turn after streaming forgets the session
  const failing = makeInput(makeRun());
  await assert.rejects(executeServerAntigravityTurn(failing, {
    runTurn: async (request, emit) => {
      requests.push(request);
      emit({ type: 'text-delta', delta: 'partial' });
      emit({ type: 'error', message: 'quota exceeded' });
    },
  }));
  const next = makeInput(makeRun());
  await executeServerAntigravityTurn(next, {
    runTurn: async (request, emit) => {
      requests.push(request);
      emit({ type: 'done' });
    },
  });
  assert.equal(requests.at(-1)?.sessionId, undefined, 'failed turn invalidates remembered session');
}

console.log('antigravity-turn.verify: streaming, display-only tools, compaction, resume and fallback passed');
