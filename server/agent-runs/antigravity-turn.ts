import type { ModelMessage } from 'ai';
import { runServerAntigravityTurn } from '../plugins/antigravity-agent';
import type { AntigravityTurnRequest, AntigravityTurnStreamEvent } from '../../shared/antigravity-agent';
import {
  estimateTextTokens,
  prepareContext,
  serializeMessagesForPrompt,
  type AgentContextUsage,
} from '../../src/agent/context-compaction';
import { summarizeConversation } from '../../src/agent/context-summary';
import { compactToolResultForModel } from '../../src/agent/tool-result-compaction';
import type { AgentToolSchema } from '../../src/agent/tool-schema';
import { codexToolHistoryEntry } from '../../src/agent/codex/tool-history';
import {
  persistServerCheckpoint,
  pushRunEvent,
  recordServerContextUsage,
  type ServerRun,
} from './store';
import { digestToolArgs } from './store-values';
import { flushTextEvents, flushThinkingEvents, serverRunTextMetadata, type ActivationState } from './executor';
import {
  antigravitySessionKey,
  forgetAntigravitySession,
  recallAntigravitySession,
  rememberAntigravitySession,
} from '../antigravity/resume-store.ts';

const ANTIGRAVITY_TURN_TIMEOUT_MS = 600_000;

export interface ServerAntigravityTurnInput {
  readonly run: ServerRun;
  readonly messages: readonly ModelMessage[];
  readonly instructions: string;
  readonly schemas: readonly AgentToolSchema[];
  readonly model: string;
  readonly reasoningEffort?: string | null;
  readonly askOnly: boolean;
  readonly projectId: string;
  readonly maxInputTokens: number;
  readonly maxOutputTokens: number;
  readonly contextWindowTokens: number;
  readonly contextWindowEstimated: boolean;
  readonly signal: AbortSignal;
  readonly activation: ActivationState;
  readonly requestIndex: number;
  readonly approvalMode?: 'manual' | 'auto';
}

function usageFromAntigravityEvent(
  event: Extract<AntigravityTurnStreamEvent, { type: 'context-usage' }>,
  prepared: { usage: AgentContextUsage },
  requestIndex: number,
): AgentContextUsage {
  return {
    ...prepared.usage,
    inputTokens: event.inputTokens,
    outputTokens: event.outputTokens,
    cacheReadTokens: event.cacheReadTokens,
    requestIndex,
    attemptIndex: 0,
    isEstimated: event.inputTokens === undefined || event.outputTokens === undefined,
  };
}

async function summarizeWithAntigravity(
  input: ServerAntigravityTurnInput,
  prompt: string,
  maxOutputTokens: number,
  systemPrompt: string,
): Promise<string> {
  const requestId = `summary-${input.run.id}-${input.requestIndex}-${crypto.randomUUID().slice(0, 8)}`;
  let text = '';
  await runServerAntigravityTurn(
    {
      requestId,
      system: systemPrompt,
      prompt,
      projectId: input.projectId,
      ...(input.model ? { model: input.model } : {}),
    },
    (event) => {
      if (event.type === 'text-delta') text += event.delta;
    },
    input.signal,
  );
  if (!text.trim()) throw new Error('Antigravity context summary returned no text.');
  return text.slice(0, maxOutputTokens * 4);
}

function latestUserPrompt(messages: readonly ModelMessage[]): string {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index].role === 'user') return serializeMessagesForPrompt([messages[index]]);
  }
  return serializeMessagesForPrompt([...messages]);
}

export function antigravityMessageSeparator(tail: string): string {
  if (!tail) return '';
  if (tail.endsWith('\n\n')) return '';
  return tail.endsWith('\n') ? '\n' : '\n\n';
}

async function prepareAntigravityContext(
  input: ServerAntigravityTurnInput,
): Promise<Awaited<ReturnType<typeof prepareContext>>> {
  const prepared = await prepareContext({
    messages: [...input.messages],
    system: input.instructions,
    modelId: input.model,
    contextWindowTokens: input.contextWindowTokens,
    contextWindowEstimated: input.contextWindowEstimated,
    maxInputTokens: input.maxInputTokens,
    maxOutputTokens: input.maxOutputTokens,
    requestOverheadTokens: estimateTextTokens(JSON.stringify(input.schemas)),
    summarize: (messages) => summarizeConversation(
      messages,
      input.contextWindowTokens,
      input.maxInputTokens,
      input.maxOutputTokens,
      (prompt: string, maxOutputTokens: number, systemPrompt?: string) => {
        if (!systemPrompt) throw new Error('Context summary system prompt is unavailable.');
        return summarizeWithAntigravity(input, prompt, maxOutputTokens, systemPrompt);
      },
    ),
  });
  if (prepared.checkpoint) {
    await persistServerCheckpoint(input.run, prepared.checkpoint);
  }
  return prepared;
}

export interface ServerAntigravityTurnDeps {
  /** Overridable for verification; defaults to the real server Antigravity runner. */
  readonly runTurn?: (
    request: AntigravityTurnRequest,
    emit: (event: AntigravityTurnStreamEvent) => void,
    signal: AbortSignal,
  ) => Promise<void>;
}

/**
 * Runs one Agent turn through the server-side Antigravity ACP executor.
 * Tool execution happens inside `agy acp` via OpenChatCut's loopback HTTP MCP
 * server, so `tool-start` / `tool-end` events here are display-only and NEVER
 * emit `tool-request` events for the browser to claim.
 */
export async function executeServerAntigravityTurn(
  input: ServerAntigravityTurnInput,
  deps: ServerAntigravityTurnDeps = {},
): Promise<{
  messages: ModelMessage[];
  text: string;
  continued: boolean;
  followupText: string | null;
  hitMaxTokens: boolean;
}> {
  const prepared = await prepareAntigravityContext(input);
  const activeSchemas = input.activation.current.schemas();
  const requestId = `run-${input.run.id}-${input.requestIndex}`;
  pushRunEvent(input.run, 'text-start', {});
  let text = '';
  let pending = '';
  let pendingThinking = '';
  let thinkingTail = '';
  let done = false;
  let errorMessage: string | null = null;
  const toolHistory: ModelMessage[] = [];
  const pendingArgs = new Map<string, unknown>();
  let acpSessionId: string | null = null;
  const resumeKey = antigravitySessionKey({
    projectId: input.projectId,
    sessionGeneration: input.run.sessionGeneration,
    model: input.model,
  });
  if (prepared.usage.compacted) forgetAntigravitySession(resumeKey);
  const resumeSessionId = prepared.usage.compacted ? null : recallAntigravitySession(resumeKey);

  const emit = (event: AntigravityTurnStreamEvent): void => {
    switch (event.type) {
      case 'text-delta': {
        const delta = event.startsMessage
          ? antigravityMessageSeparator(text) + event.delta
          : event.delta;
        text += delta;
        pending = flushTextEvents(input.run, pending + delta, false);
        break;
      }
      case 'thinking-delta': {
        const delta = event.startsMessage
          ? antigravityMessageSeparator(thinkingTail) + event.delta
          : event.delta;
        thinkingTail = (thinkingTail + delta).slice(-2);
        pendingThinking = flushThinkingEvents(input.run, pendingThinking + delta, false);
        break;
      }
      case 'tool-start':
        pendingArgs.set(event.callId, event.args);
        break;
      case 'tool-end': {
        const args = pendingArgs.get(event.callId) ?? event.args;
        pendingArgs.delete(event.callId);
        toolHistory.push(codexToolHistoryEntry(
          { name: event.name, args },
          { success: event.success, result: event.result },
        ));
        pushRunEvent(input.run, 'tool-result', {
          toolCallId: event.callId,
          toolName: event.name,
          argsDigest: digestToolArgs((args ?? {}) as Record<string, unknown>),
          ...(event.success
            ? { result: compactToolResultForModel(event.result) }
            : { error: 'Antigravity tool call failed.' }),
        });
        break;
      }
      case 'context-usage':
        recordServerContextUsage(
          input.run,
          usageFromAntigravityEvent(event, prepared, input.requestIndex),
          activeSchemas.length,
          JSON.stringify(activeSchemas).length,
        );
        break;
      case 'error':
        errorMessage = event.message;
        break;
      case 'done':
        done = true;
        break;
      case 'session':
        acpSessionId = event.sessionId;
        break;
      default:
        break;
    }
  };

  let turnError: unknown = null;
  const runTurn = deps.runTurn ?? runServerAntigravityTurn;
  const attempt = async (sessionId: string | null): Promise<void> => {
    const controller = new AbortController();
    const forwardAbort = () => controller.abort();
    input.signal.addEventListener('abort', forwardAbort, { once: true });
    try {
      await withTimeout(runTurn(
        {
          requestId,
          system: input.instructions,
          prompt: sessionId
            ? latestUserPrompt(prepared.messages)
            : serializeMessagesForPrompt([...prepared.messages]),
          projectId: input.projectId,
          ...(input.model ? { model: input.model } : {}),
          ...(input.reasoningEffort ? { reasoningEffort: input.reasoningEffort } : {}),
          ...(input.approvalMode ? { approvalMode: input.approvalMode } : {}),
          ...(sessionId ? { sessionId } : {}),
        },
        emit,
        controller.signal,
      ), ANTIGRAVITY_TURN_TIMEOUT_MS, () => controller.abort());
    } catch (error) {
      turnError = error;
    } finally {
      input.signal.removeEventListener('abort', forwardAbort);
    }
  };

  await attempt(resumeSessionId);
  if (resumeSessionId && !input.signal.aborted && !text && !toolHistory.length && (!done || errorMessage !== null)) {
    forgetAntigravitySession(resumeKey);
    turnError = null;
    errorMessage = null;
    done = false;
    acpSessionId = null;
    pendingArgs.clear();
    await attempt(null);
  }
  if (turnError || errorMessage || !done) forgetAntigravitySession(resumeKey);
  else if (acpSessionId) rememberAntigravitySession(resumeKey, acpSessionId);

  flushTextEvents(input.run, pending, true);
  flushThinkingEvents(input.run, pendingThinking, true);
  pushRunEvent(input.run, 'text-end', serverRunTextMetadata(text));
  if (turnError) throw turnError;
  if (errorMessage) throw new Error(errorMessage);
  if (!done) throw new Error('Antigravity turn ended without a terminal event.');

  const messages: ModelMessage[] = [
    ...prepared.messages,
    ...(text ? [{ role: 'assistant', content: text } as ModelMessage] : []),
    ...toolHistory,
  ];
  return {
    messages,
    text,
    continued: false,
    followupText: input.activation.followupText,
    hitMaxTokens: false,
  };
}

function withTimeout(promise: Promise<void>, timeoutMs: number, onTimeout: () => void): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      onTimeout();
      reject(new Error(`Antigravity turn timed out after ${Math.round(timeoutMs / 1000)}s.`));
    }, timeoutMs);
    promise.then(
      () => { clearTimeout(timer); resolve(); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}
