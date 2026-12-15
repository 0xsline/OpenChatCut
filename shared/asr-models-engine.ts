// Local ASR engine boundary — reserved extension point for engines beyond
// Whisper ONNX / whisper.cpp GGML, including Cohere Transcribe 2 Nano.
//
// This file intentionally contains contracts and documentation only. Adding an
// engine must not overload built-in Whisper tiers in shared/asr-models.ts or
// change the existing desktop/browser fallback order.
//
// Integration checklist for a new engine (e.g. Cohere Transcribe 2 Nano):
//   1. Register its descriptor below with status 'planned' → 'available'.
//   2. Add an engine-owned model descriptor/validator (desktop: read-only
//      open, size and format-header checks; never write to the model path).
//   3. Implement a runtime adapter (separate utility-process worker for native
//      engines) that maps its output into the existing AsrResult/chunk contract
//      with millisecond word timestamps.
//   4. Add per-engine readiness to GET /api/asr-models and a separate settings
//      option; keep built-in Whisper tier resolution/fallback unchanged.
//   5. Add verify coverage for target resolution, failed validation, and the
//      built-in engine-order/fallback tests.
export type LocalAsrEngineId = 'whisper-cpp' | 'cohere-transcribe-2-nano';

export type LocalAsrEngineStatus = 'available' | 'planned';

export type LocalAsrModelFormat =
  | 'whisper-ggml'
  | 'gguf'
  | 'onnx'
  | 'external-model-file';

export interface LocalAsrEngineDescriptor {
  readonly id: LocalAsrEngineId;
  readonly displayName: string;
  readonly status: LocalAsrEngineStatus;
  /** Formats this engine can load; GGUF is listed only where actually supported. */
  readonly formats: readonly LocalAsrModelFormat[];
  /** Existing implementation seam or the planned integration point. */
  readonly entryPoint: string;
  readonly notes: string;
}

export const LOCAL_ASR_ENGINES: readonly LocalAsrEngineDescriptor[] = [
  {
    id: 'whisper-cpp',
    displayName: 'Whisper (whisper.cpp GGML)',
    status: 'available',
    formats: ['whisper-ggml'],
    entryPoint: 'desktop/native-asr-worker.ts',
    notes: 'Desktop native engine. Loads a verified built-in GGML companion or an explicitly selected read-only custom GGML path.',
  },
  {
    id: 'cohere-transcribe-2-nano',
    displayName: 'Cohere Transcribe 2 Nano',
    status: 'planned',
    formats: ['external-model-file'],
    entryPoint: 'reserved: add a dedicated native worker + adapter following LocalAsrEngineAdapter',
    notes: 'Not implemented yet. Needs its own model validator, readiness endpoint field, settings option, and runtime adapter; it must not be wired into the Whisper GGML tier list or alter existing fallback behavior.',
  },
];

/** A model chosen for one engine run; paths are desktop-local, read-only inputs. */
export interface LocalAsrEngineModel {
  readonly engineId: LocalAsrEngineId;
  readonly source: 'builtin' | 'external-file';
  readonly format: LocalAsrModelFormat;
  /** Present for external-file selections; validated before use. */
  readonly path?: string;
  readonly modelId?: string;
  readonly revision?: string;
}

export interface LocalAsrModelValidation {
  readonly ok: boolean;
  readonly code?: string;
  readonly message?: string;
}

/** Runtime adapter contract a future engine (e.g. Cohere Transcribe 2 Nano) implements. */
export interface LocalAsrEngineAdapter<Request, Result> {
  readonly id: LocalAsrEngineId;
  validateModel(model: LocalAsrEngineModel): Promise<LocalAsrModelValidation>;
  preload?(model: LocalAsrEngineModel): Promise<void>;
  transcribe(model: LocalAsrEngineModel, request: Request): Promise<Result>;
}
