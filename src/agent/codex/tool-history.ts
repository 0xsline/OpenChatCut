import { mediaDisplayName, publicToolArgs } from '../../../shared/codex-media';
import type { ModelMessage } from 'ai';
import { activatedToolNamesFromResult, activationProviderOptions } from '../tool-activation';
import { compactToolResultForModel } from '../tool-result-compaction';

interface ToolEvent {
  readonly name: string;
  readonly args: unknown;
}

interface ToolExecution {
  readonly success: boolean;
  readonly result: unknown;
}

export function codexToolInput(value: unknown): string {
  try {
    return JSON.stringify(publicToolArgs(value) ?? null);
  } catch {
    return '[unserializable tool input]';
  }
}

function resultForHistory(result: unknown): unknown {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return result;
  const record = result as Record<string, unknown>;
  if (!Array.isArray(record.__images)) return result;
  const { __images, ...rest } = record;
  return { ...rest, __images: `[${__images.length} image payloads omitted]` };
}
function resultForModelHistory(event: ToolEvent, execution: ToolExecution): unknown {
  const result = resultForHistory(execution.result);
  return event.name === 'load_skill' ? result : compactToolResultForModel(result);
}


export function codexToolHistoryEntry(
  event: ToolEvent,
  execution: ToolExecution,
): ModelMessage {
  const name = mediaDisplayName(event.name, event.args);
  const text = [
    `[tool call: ${name}] ${codexToolInput(event.args)}`,
    `[tool result: ${name}; success=${execution.success}] ${codexToolInput(resultForModelHistory(event, execution))}`,
  ].join('\n');
  const providerOptions = event.name === 'ToolSearch'
    ? activationProviderOptions(activatedToolNamesFromResult(execution.result))
    : undefined;
  return providerOptions
    ? { role: 'assistant', content: [{ type: 'text', text, providerOptions }] }
    : { role: 'assistant', content: text };
}
