import assert from 'node:assert/strict';
import { MockLanguageModelV3 } from 'ai/test';
import { executeRun, type ServerRunInput } from './executor';
import {
  claimToolRequest, createRunWithCapability, flushRunPersistence, prepareRunAdmission,
  resetServerRunStoreForTest, settleToolResult, type ServerRun,
} from './store';
import { RunRecoveryStore, resetRunRecoveryStoreForTest } from './run-recovery-store';
import {
  claimRunRecoveryTool, readRunRecoveryProjection, resetRunRecoveryRuntimeForTest, runRecoveryKeyOf,
} from './run-recovery-runtime';
import { startResumedRun } from './run-admission';
import { continueServerRun } from './run-continuation';
import { canonicalServerRunToolCatalog } from './tool-policy';
import {
  createRalphLoop, decideRalphAfterTurn, hasRalphStopMarker, pauseRalphForUserInput,
  ralphConfirmationRequired, ralphInstructions, ralphResumedByAnswer, recordRalphToolOutcome,
  restoreRalphLoop, resumeRalphAfterUserInput,
} from './ralph-loop';

const EDIT_ARGS = { updates: [{ type: 'video', itemId: 'clip-7', durationInFrames: 120 }] };
const FOLLOWUP_ARGS = {
  fields: [{ id: 'lang', label: 'Subtitle language', type: 'single',
    options: [{ value: 'en', label: 'English' }, { value: 'zh', label: '中文' }] }],
};
const FOLLOWUP_WIDGET = '<widget>\n<form-single id="lang" label="Subtitle language" options="en:English,zh:中文"/>\n</widget>';
const USAGE = {
  inputTokens: { total: 20, noCache: 20, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 4, text: 4, reasoning: 0 },
};

interface ScriptStep {
  readonly text?: string;
  readonly call?: { readonly id: string; readonly name: string; readonly args?: unknown };
}

/** A deterministic provider whose each request consumes the next scripted step. */
function scriptedModel(script: readonly ScriptStep[], onRequest?: (index: number, prompt: unknown) => void): MockLanguageModelV3 {
  let index = 0;
  return new MockLanguageModelV3({ doStream: async (options) => {
    const step = script[index];
    const request = index + 1;
    index += 1;
    assert.ok(step, `unexpected provider request ${request}`);
    onRequest?.(request, options.prompt);
    return { warnings: [], stream: new ReadableStream({ start(controller) {
      if (step.text) {
        controller.enqueue({ type: 'text-start', id: `text-${request}` });
        controller.enqueue({ type: 'text-delta', id: `text-${request}`, delta: step.text });
        controller.enqueue({ type: 'text-end', id: `text-${request}` });
      }
      if (step.call) {
        controller.enqueue({ type: 'tool-call', toolCallId: step.call.id,
          toolName: step.call.name, input: JSON.stringify(step.call.args ?? {}) });
      }
      const reason = step.call ? 'tool-calls' : 'stop';
      controller.enqueue({ type: 'finish', finishReason: { unified: reason, raw: reason }, usage: USAGE });
      controller.close();
    } }) };
  } });
}

/** Settle every browser tool request published by the run, like a connected editor would. */
function browserLoop(run: ServerRun, reply: (name: string) => { readonly result?: unknown; readonly error?: string }) {
  let stopped = false;
  const handled = new Set<string>();
  const loop = (async () => {
    while (!stopped) {
      for (const [toolCallId, request] of run.toolRequests) {
        if (handled.has(toolCallId) || request.status !== 'pending') continue;
        handled.add(toolCallId);
        const binding = { toolCallId, argsDigest: request.argsDigest, claimId: `claim-${toolCallId}` };
        assert.equal(claimRunRecoveryTool(run, binding), 'claimed', `recovery claim for ${request.toolName}`);
        assert.equal(claimToolRequest(run, binding), 'claimed', `browser claim for ${request.toolName}`);
        const outcome = reply(request.toolName);
        assert.equal(settleToolResult(run, outcome.error !== undefined
          ? { ...binding, error: outcome.error } : { ...binding, result: outcome.result }),
        'accepted', `settle ${request.toolName}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
  })();
  return async () => { stopped = true; await loop; };
}

async function newRalphRun(store: RunRecoveryStore, name: string, toolNames: readonly string[], ralphMaxIterations?: number) {
  resetRunRecoveryRuntimeForTest();
  resetServerRunStoreForTest();
  const projectId = `ralph-${name}`;
  const run = createRunWithCapability({ projectId, sessionGeneration: await prepareRunAdmission(projectId),
    backend: 'api', provider: 'openai', model: 'gpt-4.1' }).run;
  const key = runRecoveryKeyOf(run);
  const catalog = canonicalServerRunToolCatalog(false);
  const tools = toolNames.map((toolName) => {
    const tool = catalog.find((candidate) => candidate.name === toolName);
    assert.ok(tool, `missing catalog tool ${toolName}`);
    return tool;
  });
  const input: ServerRunInput = {
    messages: [{ role: 'user', content: `Run the ${name} workflow.` }],
    backend: 'api', provider: 'openai', model: 'gpt-4.1', openAiApiMode: 'chat', cacheMode: 'short',
    origin: 'http://127.0.0.1', tools, maxOutputTokens: 1_024, autonomousAcceptance: false,
    maxAcceptanceIterations: 3, ralphLoop: true,
    ...(ralphMaxIterations === undefined ? {} : { ralphMaxIterations }),
  };
  const { origin: _origin, tools: _tools, ...saved } = input;
  assert.equal(store.prepareAdmission({ ...key, backend: 'api', model: run.model, askOnly: false,
    admissionExpiresAt: Date.now() + 60_000,
    executionInput: { ...saved, toolNames: [...toolNames], references: [] } }), 'admitted');
  return { run, key, input };
}

function ralphEvents(run: ServerRun): Array<Record<string, unknown>> {
  return run.events.filter((event) => event.type === 'ralph')
    .map((event) => event.data as Record<string, unknown>);
}

async function exerciseRalph(store: RunRecoveryStore): Promise<void> {
  // --- pure decision contract ---------------------------------------------
  const disabled = createRalphLoop(false, 20);
  assert.equal(decideRalphAfterTurn(disabled, { text: 'STOP.', hasUnresolvedToolFailures: false }).action, 'finish');
  assert.equal(decideRalphAfterTurn(createRalphLoop(true, 20), { text: 'Just an answer.', hasUnresolvedToolFailures: false }).reason,
    'no-tool-progress', 'a turn without tool work never starts a blind loop');
  let state = recordRalphToolOutcome(createRalphLoop(true, 2), { name: 'read_timeline', success: true, result: { ok: true } });
  assert.ok(state);
  const continued = decideRalphAfterTurn(state, { text: 'Checked the timeline.', hasUnresolvedToolFailures: false });
  assert.equal(continued.action, 'continue');
  assert.equal(continued.state.iteration, 1);
  const continuedContent = continued.action === 'continue' ? String(continued.message.content) : '';
  assert.match(continuedContent, /<ralph_continue iteration="1" max="2">/);
  assert.match(ralphInstructions(state), /STOP\./);
  assert.equal(hasRalphStopMarker('All done.\nSTOP.'), true);
  assert.equal(hasRalphStopMarker('Video selesai. STOP.'), true, 'the issue example sentence-final marker also stops');
  assert.equal(hasRalphStopMarker('Do not stop here: STOP. is only for the end\nNext step follows.'), false);
  assert.equal(ralphConfirmationRequired({ needsConfirm: true }), true);
  assert.equal(ralphConfirmationRequired({ needs_confirmation: true }), true);
  const marked = recordRalphToolOutcome(continued.state, { name: 'edit_item', success: true, result: { applied: true } });
  assert.equal(decideRalphAfterTurn(marked!, { text: 'Done.\nSTOP.', hasUnresolvedToolFailures: false }).reason, 'stop-marker');
  const failed = recordRalphToolOutcome(createRalphLoop(true, 3), { name: 'edit_item', success: false, result: { error: 'denied' } });
  assert.equal(decideRalphAfterTurn(failed!, { text: 'The edit failed.', hasUnresolvedToolFailures: true }).reason, 'tool-failure');
  const confirm = recordRalphToolOutcome(createRalphLoop(true, 3), { name: 'delete_assets', success: true, result: { needsConfirm: true } });
  assert.equal(decideRalphAfterTurn(confirm!, { text: 'Please confirm.', hasUnresolvedToolFailures: false }).reason, 'confirmation-required');
  let capped = recordRalphToolOutcome(createRalphLoop(true, 1), { name: 'read_timeline', success: true, result: {} });
  const firstContinue = decideRalphAfterTurn(capped!, { text: 'Round one.', hasUnresolvedToolFailures: false });
  assert.equal(firstContinue.action, 'continue');
  capped = recordRalphToolOutcome(firstContinue.state, { name: 'read_timeline', success: true, result: {} });
  const cappedDecision = decideRalphAfterTurn(capped!, { text: 'Round two.', hasUnresolvedToolFailures: false });
  assert.equal(cappedDecision.action, 'finish');
  assert.equal(cappedDecision.reason, 'max-iterations');
  assert.equal(cappedDecision.state.iteration, 1, 'the cap counts injected continuations, not model requests');
  const pausedState = pauseRalphForUserInput(
    recordRalphToolOutcome(createRalphLoop(true, 3), { name: 'ask_followup_questions', success: true, result: { __followup: FOLLOWUP_WIDGET } })!,
    { tool: 'ask_followup_questions', text: FOLLOWUP_WIDGET, attemptNumber: 1 },
  );
  assert.equal(pausedState.status, 'awaiting-input');
  assert.equal(pausedState.pauseReason, 'ask-followup');
  assert.equal(pausedState.nextStep, 'await-user-answer');
  assert.equal(pausedState.toolCallsSinceDecision, 0);
  assert.equal(ralphResumedByAnswer(pausedState, 1), false);
  assert.equal(ralphResumedByAnswer(pausedState, 2), true);
  assert.equal(resumeRalphAfterUserInput(pausedState).status, 'running');
  assert.equal(resumeRalphAfterUserInput(pausedState).pendingInput, null);
  assert.equal(restoreRalphLoop(pausedState, true, 3).pendingInput?.text, FOLLOWUP_WIDGET);
  assert.equal(restoreRalphLoop(pausedState, false, 3).enabled, false);
  assert.equal(restoreRalphLoop({ iteration: 999, status: 'awaiting-input' }, true, 3).iteration, 3, 'restored counters are clamped');

  // --- tool success -> automatic continuation -> STOP. ends the loop ------
  {
    const { run, key, input } = await newRalphRun(store, 'continue-stop', ['read_timeline', 'edit_item']);
    const prompts: string[] = [];
    const model = scriptedModel([
      { call: { id: 'r1', name: 'read_timeline', args: {} } },
      { text: 'Checked the timeline.' },
      { call: { id: 'e1', name: 'edit_item', args: EDIT_ARGS } },
      { text: 'All done.\nSTOP.' },
    ], (index, prompt) => { prompts.push(`${index}:${JSON.stringify(prompt).replaceAll('\\"', '"')}`); });
    const stop = browserLoop(run, (name) => name === 'edit_item'
      ? { result: { applied: true, revision: 7 } } : { result: [{ itemId: 'clip-7' }] });
    try { await executeRun(run, input, { createApiModel: () => model }); } finally { await stop(); }
    await flushRunPersistence(run);
    assert.equal(model.doStreamCalls.length, 4, 'two tool rounds plus one automatic continuation');
    assert.equal(run.status, 'completed', run.error ?? '');
    const events = ralphEvents(run);
    assert.equal(events.filter((event) => event.event === 'continued').length, 1);
    assert.equal(events.find((event) => event.event === 'continued')?.iteration, 1);
    assert.equal(events.find((event) => event.event === 'continued')?.nextStep, 'auto-continue');
    const stopped = events.find((event) => event.event === 'stopped');
    assert.equal(stopped?.stopReason, 'stop-marker');
    assert.match(prompts[2]!, /<ralph_continue iteration="1" max="20">/,
      'the provider receives the server-injected continuation instruction');
    assert.equal((prompts[3]!.match(/<ralph_continue iteration=/g) ?? []).length, 1,
      'STOP. stops before another continuation (only the earlier injected instruction is history)');
    assert.equal(run.ralph?.iteration, 1);
    assert.equal(run.ralph?.status, 'stopped');
    assert.equal(run.events.filter((event) => event.type === 'done').length, 1);
    assert.equal(store.load(key)!.phase, 'finalized');
  }

  // --- tool failure ends the loop without another continuation ------------
  {
    const { run, input } = await newRalphRun(store, 'tool-failure', ['read_timeline']);
    const prompts: string[] = [];
    const model = scriptedModel([
      { call: { id: 'f1', name: 'read_timeline', args: {} } },
      { text: 'The read failed.' },
    ], (index, prompt) => { prompts.push(`${index}:${JSON.stringify(prompt).replaceAll('\\"', '"')}`); });
    const stop = browserLoop(run, () => ({ error: 'fixture tool failure' }));
    try { await executeRun(run, input, { createApiModel: () => model }); } finally { await stop(); }
    assert.equal(model.doStreamCalls.length, 2, 'a failed tool never injects continue');
    assert.equal(run.status, 'completed');
    const stopped = ralphEvents(run).find((event) => event.event === 'stopped');
    assert.equal(stopped?.stopReason, 'tool-failure');
    assert.equal(ralphEvents(run).some((event) => event.event === 'continued'), false);
    assert.doesNotMatch(prompts[1]!, /<ralph_continue iteration=/, 'no injected continuation');
  }

  // --- confirmation gate stops the loop -----------------------------------
  {
    const { run, input } = await newRalphRun(store, 'confirmation', ['read_timeline']);
    const model = scriptedModel([
      { call: { id: 'c1', name: 'read_timeline', args: {} } },
      { text: 'Please confirm the deletion.' },
    ]);
    const stop = browserLoop(run, () => ({ result: { needsConfirm: true, referencedBy: 2 } }));
    try { await executeRun(run, input, { createApiModel: () => model }); } finally { await stop(); }
    assert.equal(model.doStreamCalls.length, 2);
    assert.equal(ralphEvents(run).find((event) => event.event === 'stopped')?.stopReason, 'confirmation-required');
  }

  // --- iteration cap stops before another continuation --------------------
  {
    const { run, input } = await newRalphRun(store, 'max-iterations', ['read_timeline'], 1);
    const prompts: string[] = [];
    const model = scriptedModel([
      { call: { id: 'm1', name: 'read_timeline', args: {} } },
      { text: 'Round one.' },
      { call: { id: 'm2', name: 'read_timeline', args: {} } },
      { text: 'Round two.' },
      { call: { id: 'never', name: 'read_timeline', args: {} } },
    ], (index, prompt) => { prompts.push(`${index}:${JSON.stringify(prompt).replaceAll('\\"', '"')}`); });
    const stop = browserLoop(run, () => ({ result: [] }));
    try { await executeRun(run, input, { createApiModel: () => model }); } finally { await stop(); }
    assert.equal(model.doStreamCalls.length, 4, 'the cap prevents a fifth provider request');
    assert.match(prompts[2]!, /<ralph_continue iteration="1" max="1">/);
    assert.doesNotMatch(prompts[3]!, /<ralph_continue iteration="2"/, 'the cap injects no further continuation');
    assert.equal((prompts[3]!.match(/<ralph_continue iteration=/g) ?? []).length, 1);
    const stopped = ralphEvents(run).find((event) => event.event === 'stopped');
    assert.equal(stopped?.stopReason, 'max-iterations');
    assert.equal(run.ralph?.iteration, 1);
    assert.equal(run.status, 'completed');
  }

  // --- ask_followup_questions pauses durably; the answer resumes the run --
  {
    const { run, key, input } = await newRalphRun(store, 'ask-resume',
      ['read_timeline', 'edit_item', 'ask_followup_questions']);
    const model = scriptedModel([
      { call: { id: 'q1', name: 'ask_followup_questions', args: FOLLOWUP_ARGS } },
    ]);
    const stop = browserLoop(run, (name) => name === 'ask_followup_questions'
      ? { result: { __followup: FOLLOWUP_WIDGET, note: 'Follow-up form shown to the user.' } }
      : { result: { applied: true, revision: 8 } });
    try { await executeRun(run, input, { createApiModel: () => model }); } finally { await stop(); }
    await flushRunPersistence(run);
    assert.equal(model.doStreamCalls.length, 1, 'the loop pauses instead of calling the model again');
    assert.equal(run.status, 'paused', run.error ?? '');
    assert.match(run.error ?? '', /Ralph 循环已挂起/);
    assert.equal(run.events.some((event) => event.type === 'done'), false, 'the paused run keeps its checkpoint open');
    assert.equal(run.events.some((event) => event.type === 'run-paused'), true);
    assert.ok(run.events.some((event) => event.type === 'text-delta'
      && String((event.data as { text?: string }).text).includes('<widget>')));
    const pausedEvent = ralphEvents(run).find((event) => event.event === 'paused');
    assert.equal(pausedEvent?.status, 'awaiting-input');
    assert.equal(pausedEvent?.pauseReason, 'ask-followup');
    assert.equal(pausedEvent?.nextStep, 'await-user-answer');
    assert.equal((pausedEvent?.pendingInput as { tool?: string })?.tool, 'ask_followup_questions');
    const checkpoint = store.load(key)!;
    assert.equal(checkpoint.phase, 'paused');
    assert.equal(checkpoint.attemptNumber, 1);
    assert.equal(checkpoint.completion, null);
    assert.equal(checkpoint.messages?.at(-1)?.role, 'tool', 'the follow-up tool result stays in the checkpoint');
    const persistedRalph = checkpoint.executionState?.ralph as ReturnType<typeof createRalphLoop>;
    assert.equal(persistedRalph.status, 'awaiting-input');
    assert.equal(persistedRalph.pendingInput?.tool, 'ask_followup_questions');
    assert.equal(persistedRalph.pendingInput?.text, FOLLOWUP_WIDGET);
    assert.equal(persistedRalph.pendingInput?.attemptNumber, 1);
    assert.equal(run.ralph?.status, 'awaiting-input');
    const projection = readRunRecoveryProjection(key, run.events.at(-1)?.id ?? 0);
    assert.equal(projection?.state, 'paused');
    assert.equal(projection?.ralph?.status, 'awaiting-input', 'GET metadata exposes the persisted loop state');
    assert.equal(projection?.ralph?.pauseReason, 'ask-followup');
    assert.equal(projection?.ralph?.pendingInput?.text, FOLLOWUP_WIDGET);

    // The user submits the card: the same paused run is continued through the
    // real /start mode=continue path with their answer (never a new run).
    const ANSWER = 'English subtitles please.';
    const resumedPrompts: string[] = [];
    const resumedModel = scriptedModel([
      { call: { id: 'e1', name: 'edit_item', args: EDIT_ARGS } },
      { text: 'Applied with English subtitles.\nSTOP.' },
    ], (index, prompt) => { resumedPrompts.push(`${index}:${JSON.stringify(prompt).replaceAll('\\"', '"')}`); });
    const stopResumed = browserLoop(run, (name) => name === 'edit_item'
      ? { result: { applied: true, revision: 8 } } : { result: [] });
    const replies: Array<{ status: number; body: Record<string, unknown> }> = [];
    let executed: Promise<void> | null = null;
    try {
      continueServerRun(run, {
        continuationId: 'ralph-answer-1', message: ANSWER, expectedRevision: checkpoint.revision,
      }, 'http://127.0.0.1', {} as never, (_res, status, body) => {
        replies.push({ status, body: body as Record<string, unknown> });
      }, ((r, i, d) => {
        executed = executeRun(r, i, { ...d, createApiModel: () => resumedModel });
        return executed;
      }) as typeof executeRun);
      assert.ok(executed, 'the continuation route dispatches the resumed execution');
      await executed;
    } finally { await stopResumed(); }
    assert.equal(replies[0]?.status, 202, JSON.stringify(replies[0]?.body));
    assert.equal(replies[0]?.body.mode, 'continue');
    assert.equal(replies[0]?.body.outcome, 'started');
    assert.equal(replies[0]?.body.attemptNumber, 2);
    assert.equal(replies[0]?.body.continuationId, 'ralph-answer-1');
    const resumed = store.load(key)!;
    assert.equal(resumed.attemptNumber, 2);
    await flushRunPersistence(run);
    assert.equal(resumedModel.doStreamCalls.length, 2, 'the answer resumes the model without manual continue');
    assert.match(resumedPrompts[0]!, /English subtitles please\./, 'the user answer reaches the resumed provider request');
    assert.equal(run.status, 'completed', run.error ?? '');
    assert.equal(run.events.some((event) => event.type === 'run-paused'), true);
    assert.equal(ralphEvents(run).some((event) => event.event === 'resumed'), true);
    assert.equal(ralphEvents(run).find((event) => event.event === 'stopped')?.stopReason, 'stop-marker');
    assert.equal(run.events.filter((event) => event.type === 'done').length, 1);
    const finished = store.load(key)!;
    assert.equal(finished.attemptNumber, 2);
    assert.equal(finished.phase, 'finalized');
    assert.equal(finished.attempts[1]?.status, 'completed');
  }
  console.log('run-continuation-pause.verify: ralph loop decisions, stop markers, tool failure, confirmation, max iterations, ask pause and answer resume passed');
}

const store = new RunRecoveryStore(':memory:');
resetRunRecoveryStoreForTest(store);
try {
  const projectId = 'continuation-setup-failure';
  const run = createRunWithCapability({ projectId, sessionGeneration: await prepareRunAdmission(projectId),
    backend: 'api', provider: 'openai', model: 'gpt-4.1' }).run;
  const key = runRecoveryKeyOf(run);
  const input: ServerRunInput = { messages: [{ role: 'user', content: 'Make a trailer.' }],
    backend: 'api', provider: 'openai', model: 'gpt-4.1', openAiApiMode: 'chat', cacheMode: 'short',
    origin: 'http://127.0.0.1', tools: [], maxOutputTokens: 1_024, autonomousAcceptance: false, maxAcceptanceIterations: 1 };
  const { origin: _origin, tools: _tools, ...saved } = input;
  store.prepareAdmission({ ...key, backend: 'api', model: run.model, askOnly: false,
    admissionExpiresAt: Date.now() + 60_000, executionInput: { ...saved, toolNames: [], references: [] } });
  await executeRun(run, input, { createApiModel: () => { throw new Error('fixture credentials need correction'); } });
  await flushRunPersistence(run);
  const paused = store.load(key)!;
  assert.equal(run.status, 'paused');
  assert.equal(paused.phase, 'paused', 'a failure before the first provider request retains a durable pause');
  assert.equal(paused.attempts[0].status, 'paused');
  assert.equal(paused.ownerInstance, null, 'execution authority releases after the paused event is durable');
  assert.deepEqual(paused.executionInput?.messages, input.messages);
  assert.equal(paused.messages, null, 'no fabricated model turn is required to continue a configuration failure');
  assert.equal(run.events.some((event) => event.type === 'done'), false);
  assert.equal(run.events.filter((event) => event.type === 'run-paused').length, 1);
  assert.deepEqual(startResumedRun(run, { mode: 'resume', expectedRevision: paused.revision }, input.origin),
    { ok: false, status: 409, reason: 'send a new message to continue this paused task' });
  const owner = store.acquireOwnership(key, { instanceId: 'corrected-settings' });
  assert.equal(store.continueAttempt(key, { epoch: owner.epoch!, continuationId: 'fixed', message: 'Continue now.' }), 'accepted');
  assert.deepEqual(store.load(key)!.messages, [...input.messages, { role: 'user', content: 'Continue now.' }]);
  const resume = store.load(key)!;
  store.releaseOwnership(key, { instanceId: 'corrected-settings', epoch: owner.epoch! });
  let calls = 0;
  const corrected = new MockLanguageModelV3({ doStream: async ({ prompt }) => {
    calls++;
    const userText = prompt.filter((message) => message.role === 'user')
      .flatMap((message) => message.content).filter((part) => part.type === 'text').map((part) => part.text);
    assert(userText.includes('Make a trailer.'));
    assert(userText.includes('Continue now.'));
    return { warnings: [], stream: new ReadableStream({ start(controller) {
      controller.enqueue({ type: 'text-start', id: 'reply' });
      controller.enqueue({ type: 'text-delta', id: 'reply', delta: 'Done.' });
      controller.enqueue({ type: 'text-end', id: 'reply' });
      controller.enqueue({ type: 'finish', finishReason: { unified: 'stop', raw: 'stop' },
        usage: { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 2, text: 2, reasoning: 0 } } });
      controller.close();
    } }) };
  } });
  await executeRun(run, input, { resume, createApiModel: () => corrected });
  assert.equal(calls, 1, 'corrected configuration reaches the model once');
  assert.equal(run.status, 'completed', run.error ?? 'continued configuration failure must complete');
  assert.equal(store.load(key)!.attemptNumber, 2);
  assert.equal(store.load(key)!.attempts[1].status, 'completed');
  assert.equal(run.events.filter((event) => event.type === 'done').length, 1);
  assert.equal(run.events.some((event) => event.type === 'ralph'), false,
    'the Ralph loop is off by default and emits no loop events without an explicit request flag');
  // An output cutoff is an unfinished attempt, even though the provider returned normally.
  const limited = createRunWithCapability({ projectId, sessionGeneration: run.sessionGeneration,
    backend: 'api', provider: 'openai', model: input.model }).run;
  const limitedKey = runRecoveryKeyOf(limited);
  store.prepareAdmission({ ...limitedKey, backend: 'api', model: limited.model, askOnly: false,
    admissionExpiresAt: Date.now() + 60_000, executionInput: { ...saved, toolNames: [], references: [] } });
  const cutoff = new MockLanguageModelV3({ doStream: async () => ({ warnings: [], stream: new ReadableStream({ start(controller) {
    controller.enqueue({ type: 'text-start', id: 'cutoff' });
    controller.enqueue({ type: 'text-delta', id: 'cutoff', delta: 'Partial work.' });
    controller.enqueue({ type: 'text-end', id: 'cutoff' });
    controller.enqueue({ type: 'finish', finishReason: { unified: 'length', raw: 'length' },
      usage: { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 2, text: 2, reasoning: 0 } } });
    controller.close();
  } }) }) });
  await executeRun(limited, input, { createApiModel: () => cutoff });
  assert.equal(limited.status, 'paused');
  assert.equal(limited.events.some((event) => event.type === 'done'), false);
  const limitedCheckpoint = store.load(limitedKey)!;
  assert.equal(limitedCheckpoint.requestState, 'pending');
  assert.equal(limitedCheckpoint.messages!.at(-1)!.role, 'assistant');
  assert.match(JSON.stringify(limitedCheckpoint.messages!.at(-1)), /Partial work/);
  await exerciseRalph(store);
  console.log('run-continuation-pause.verify: configuration failure pauses durably, releases authority, blocks auto-resume completes after configuration correction, and retains output-cutoff tasks');
} finally {
  resetRunRecoveryRuntimeForTest();
  resetServerRunStoreForTest();
  resetRunRecoveryStoreForTest(null);
}
