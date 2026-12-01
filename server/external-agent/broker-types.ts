export interface ExternalToolSchema {
  name: string;
  description?: string;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
  input_schema: {
    type: 'object';
    properties?: Record<string, unknown>;
    required?: string[];
    [key: string]: unknown;
  };
}

export interface EditorBinding {
  projectId: string;
  editorInstanceId: string;
  baseRevision: string;
  ownershipEpoch?: number;
}

export type ExternalCallTerminalOutcome =
  | 'applied'
  | 'rejected'
  | 'cancelled'
  | 'stale'
  | 'failed';

export class ExternalEditorCallError extends Error {
  readonly outcome: Exclude<ExternalCallTerminalOutcome, 'applied'>;

  constructor(outcome: Exclude<ExternalCallTerminalOutcome, 'applied'>, message: string) {
    super(message);
    this.name = 'ExternalEditorCallError';
    this.outcome = outcome;
  }
}

export interface QueuedCall {
  id: string;
  ownerId: string;
  binding: EditorBinding;
  name: string;
  arguments: Record<string, unknown>;
  state: 'queued' | 'in_flight';
  allowRevisionDrift: boolean;
  deadline: number;
  /** When the editor took the call off the queue. */
  dispatchedAt?: number;
  resolve: (value: unknown) => void;
  reject: (error: ExternalEditorCallError) => void;
  timer: ReturnType<typeof setTimeout>;
}

export interface ExternalEditorCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  binding: EditorBinding;
}

export interface ExternalEditorCancellation {
  id: string;
  outcome: Exclude<ExternalCallTerminalOutcome, 'applied'>;
  message: string;
  /** Legacy field accepted by older editors. New brokers preserve orphaned drafts for recovery. */
  ownerGone?: string[];
}
