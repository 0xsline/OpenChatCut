export interface AntigravityAccountSummary {
  readonly loggedIn: boolean;
  readonly email: string | null;
  readonly authMethod: string | null;
}

export interface AntigravityAgentStatus {
  readonly installed: boolean;
  readonly version: string | null;
  readonly account: AntigravityAccountSummary | null;
  readonly error?: string;
}

export interface AntigravityAgentModel {
  readonly id: string;
  readonly label: string;
  readonly isDefault: boolean;
  readonly reasoningEfforts?: readonly string[];
  readonly defaultReasoningEffort?: string;
}

export interface AntigravityAgentModelsResponse {
  readonly models: readonly AntigravityAgentModel[];
  readonly error?: string;
}

export interface AntigravityTurnRequest {
  readonly requestId: string;
  readonly system: string;
  readonly prompt: string;
  readonly projectId: string;
  readonly model?: string;
  readonly reasoningEffort?: string;
  readonly sessionId?: string;
  /**
   * The composer's auto-apply (YOLO) state for this run. Declared to the
   * turn's own MCP server so begin_edit_session cannot fall back to "manual"
   * when the model omits the argument.
   */
  readonly approvalMode?: 'manual' | 'auto';
}

/**
 * Antigravity's ACP server calls OpenChatCut's loopback HTTP MCP server
 * directly and executes editor tools itself — these events are for chat-UI
 * display and history reconstruction only, never for OpenChatCut to act on.
 */
export type AntigravityTurnStreamEvent =
  | { readonly type: 'session'; readonly sessionId: string }
  | { readonly type: 'text-delta'; readonly delta: string; readonly startsMessage?: true }
  | { readonly type: 'thinking-delta'; readonly delta: string; readonly startsMessage?: true }
  | {
      readonly type: 'tool-start';
      readonly callId: string;
      readonly name: string;
      readonly args: unknown;
    }
  | {
      readonly type: 'tool-end';
      readonly callId: string;
      readonly name: string;
      readonly args: unknown;
      readonly result: unknown;
      readonly success: boolean;
    }
  | {
      readonly type: 'context-usage';
      readonly inputTokens: number;
      readonly contextWindowTokens?: number;
      readonly outputTokens?: number;
      readonly cacheReadTokens?: number;
    }
  | { readonly type: 'error'; readonly message: string }
  | { readonly type: 'done' };
