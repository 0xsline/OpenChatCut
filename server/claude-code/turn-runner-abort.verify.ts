import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import type { Options, Query, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { ClaudeCodeTurnStreamEvent } from '../../shared/claude-code-agent.ts';
import { runClaudeCodeTurn } from './turn-runner.ts';

/**
 * Verifies that aborting a Claude Code turn promptly aborts the SDK
 * AbortController, closes the SDK Query handle, cleans up the throwaway temp
 * working directory, and emits no terminal error event.
 */
const control = new AbortController();
const events: ClaudeCodeTurnStreamEvent[] = [];
let sdkAbortSignal: AbortSignal | undefined;
let capturedCwd = '';
let closeCalls = 0;

const { promise: started, resolve: markStarted } = Promise.withResolvers<void>();

const fakeHangingQuery = (({ options }: { prompt: unknown; options?: Options }) => {
  sdkAbortSignal = options?.abortController?.signal;
  capturedCwd = options?.cwd ?? '';
  const { promise: closedPromise, resolve: markClosed } = Promise.withResolvers<void>();

  async function* gen(): AsyncGenerator<SDKMessage, void> {
    yield { type: 'system', subtype: 'init', session_id: 'abort-sess-1' } as unknown as SDKMessage;
    markStarted();
    await closedPromise;
  }

  const handle = gen() as Query;
  handle.close = () => {
    closeCalls += 1;
    markClosed();
  };
  return handle;
}) as unknown as typeof import('@anthropic-ai/claude-agent-sdk').query;

const turn = runClaudeCodeTurn(
  null,
  { requestId: 'req-abort', system: 'sys', prompt: 'verify abort', projectId: 'proj-1' },
  'http://127.0.0.1:1/api/external-mcp/mcp',
  'token',
  (event) => events.push(event),
  control.signal,
  { query: fakeHangingQuery },
);

await started;
assert.ok(capturedCwd && existsSync(capturedCwd), 'throwaway temp cwd exists while turn is running');
assert.equal(sdkAbortSignal?.aborted, false, 'SDK abort signal is active before abort');

control.abort();
const settled = await Promise.race([
  turn.then(() => 'settled' as const),
  new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 5_000)),
]);

assert.equal(settled, 'settled', 'the aborted turn settles promptly');
assert.equal(sdkAbortSignal?.aborted, true, 'aborting the turn aborts the SDK AbortController');
assert.equal(closeCalls, 1, 'query.close() is invoked on abort without double-closing');
assert.equal(existsSync(capturedCwd), false, 'throwaway temp cwd is removed on abort');
assert.deepEqual(events, [{ type: 'session', sessionId: 'abort-sess-1' }], 'aborted turn emits no terminal error');

console.log('claude code abort cleanly closes the SDK query and removes temp cwd');
