// Per-engine readiness of the local ASR tiers, read from GET /api/asr-models.
//
// The two local engines load different files: desktop whisper.cpp reads only a
// tier's GGML companion, the browser (transformers.js) worker only its ONNX
// export. Requiring both before either could run blocked an installed desktop
// model behind a browser download it never reads (#168), and blocked every
// browser-only install once its tier gained a companion.
import { asrModelEntry } from '../../shared/asr-models';
import type {
  CustomGgmlErrorCode,
  CustomGgmlModelStatus,
} from '../../shared/asr-models-custom';
import { t } from '../i18n/locale';
import { TranscriptionError } from './assemblyai';
import { selectedAsrTier } from './deviceProfile';
import { desktopNativeInferenceEnabled } from './desktop-inference-preference';
import type { AsrConfig } from './local-asr-types';

export type LocalAsrEngine = 'native' | 'browser';
export type LocalAsrCustomGgmlStatus = CustomGgmlModelStatus;

/** The part of a GET /api/asr-models row that readiness depends on. */
export interface LocalAsrModelStatus {
  readonly modelId: string;
  readonly label?: string;
  /** Every file of the tier (ONNX export and companion). */
  readonly downloaded?: boolean;
  readonly onnxDownloaded?: boolean;
  readonly ggmlDownloaded?: boolean;
}

export interface LocalAsrCatalogState {
  readonly models: readonly LocalAsrModelStatus[];
  readonly customGgml: LocalAsrCustomGgmlStatus | null;
}

/** Whether `engine` can load the tier: whisper.cpp needs the companion, the browser the ONNX export. */
export function asrEngineReady(model: LocalAsrModelStatus, engine: LocalAsrEngine): boolean {
  const ready = engine === 'native' ? model.ggmlDownloaded : model.onnxDownloaded;
  // A server that predates per-engine readiness only reports the complete pack.
  return ready ?? model.downloaded === true;
}

/** Whether the tier the runtime will actually load can run here. */
export function anyLocalAsrReady(
  models: readonly LocalAsrModelStatus[],
  customGgml: LocalAsrCustomGgmlStatus | null | undefined = lastCustomGgml,
): boolean {
  if (customGgmlReadyForNative(customGgml)) return true;
  // The runtime loads one tier (selectedAsrTier) and one engine. Counting any
  // tier/engine made the banner claim readiness the run did not have: only
  // Small installed with Base selected, or a GGML-only tier in a browser.
  const tier = selectedAsrTier(models);
  const status = models.find((model) => model.modelId === asrModelEntry(tier)?.modelId);
  if (!status) return false;
  return asrEngineReady(status, 'browser')
    || (desktopNativeInferenceEnabled() && asrEngineReady(status, 'native'));
}

/**
 * A custom GGML file is only usable by desktop whisper.cpp, and only while the
 * desktop bridge and native inference are enabled. Browsers ignore the setting
 * even if the profile carries one from a desktop session.
 */
export function customGgmlReadyForNative(
  customGgml: LocalAsrCustomGgmlStatus | null | undefined,
): boolean {
  return customGgml?.configured === true && customGgml.valid === true
    && desktopNativeInferenceEnabled()
    && typeof window !== 'undefined'
    && Boolean(window.openChatCutDesktop?.inference);
}

/** Fired after a Settings download/delete so readers re-check readiness. */
export const LOCAL_ASR_MODELS_CHANGE_EVENT = 'openchatcut:local-asr-models-change';

function optionalBoolean(record: Record<string, unknown>, key: string): boolean | undefined {
  const value = record[key];
  return typeof value === 'boolean' ? value : undefined;
}

function parseModelStatus(value: unknown): LocalAsrModelStatus | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.modelId !== 'string') return null;
  return {
    modelId: record.modelId,
    label: typeof record.label === 'string' ? record.label : undefined,
    downloaded: optionalBoolean(record, 'downloaded'),
    onnxDownloaded: optionalBoolean(record, 'onnxDownloaded'),
    ggmlDownloaded: optionalBoolean(record, 'ggmlDownloaded'),
  };
}

const CUSTOM_GGML_ERROR_CODES: readonly CustomGgmlErrorCode[] = [
  'path-empty', 'path-too-long', 'path-invalid', 'path-not-absolute',
  'not-found', 'not-readable', 'not-a-file', 'too-small', 'too-large',
  'truncated', 'invalid-magic', 'gguf-unsupported', 'invalid-header',
  'config-invalid', 'write-failed',
];

/** Parse the optional `customGgml` block; malformed/absent data means no custom model. */
export function parseLocalAsrCustomGgml(value: unknown): LocalAsrCustomGgmlStatus | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.configured !== 'boolean') return null;
  const errorCode = CUSTOM_GGML_ERROR_CODES.find((code) => code === record.errorCode);
  return {
    configured: record.configured,
    valid: record.valid === true,
    path: typeof record.path === 'string' ? record.path : undefined,
    fileName: typeof record.fileName === 'string' ? record.fileName : undefined,
    sizeBytes: typeof record.sizeBytes === 'number' && Number.isFinite(record.sizeBytes)
      ? record.sizeBytes : undefined,
    errorCode,
    error: typeof record.error === 'string' ? record.error : undefined,
  };
}

let lastCustomGgml: LocalAsrCustomGgmlStatus | null = null;

/** The catalog rows, or null when the catalog cannot be read. */
export async function fetchLocalAsrCatalog(): Promise<LocalAsrModelStatus[] | null> {
  const state = await fetchLocalAsrCatalogState();
  return state ? [...state.models] : null;
}

/** The catalog rows plus the optional desktop custom GGML selection. */
export async function fetchLocalAsrCatalogState(): Promise<LocalAsrCatalogState | null> {
  try {
    const response = await fetch('/api/asr-models', { cache: 'no-store' });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    if (typeof body !== 'object' || body === null || !('models' in body)
      || !Array.isArray(body.models)) return null;
    const models = body.models.flatMap((model: unknown) => {
      const status = parseModelStatus(model);
      return status ? [status] : [];
    });
    const customGgml = parseLocalAsrCustomGgml(
      typeof body === 'object' && body !== null && 'customGgml' in body
        ? (body as { customGgml?: unknown }).customGgml
        : undefined,
    );
    lastCustomGgml = customGgml;
    return { models, customGgml };
  } catch {
    return null;
  }
}

/** The catalog row of `modelId`, or null when unknown (catalog unreadable or tier not listed). */
export async function fetchLocalAsrModelStatus(modelId: string): Promise<LocalAsrModelStatus | null> {
  return (await fetchLocalAsrCatalog())?.find((model) => model.modelId === modelId) ?? null;
}

function browserEngineMissingDetail(
  model: string,
  status: LocalAsrModelStatus,
  native: { readonly enabled: boolean; readonly failure?: Error },
): string {
  if (native.failure) {
    return t('桌面原生推理（whisper.cpp）未能完成转写：{reason}。回退到浏览器引擎需要 {model} 的 ONNX 模型文件，但尚未下载完整。请到 设置 → 本地模型 → 本地转写 下载该模型后重试。', {
      reason: native.failure.message, model,
    });
  }
  if (native.enabled && !asrEngineReady(status, 'native')) {
    return t('本地转写模型 {model} 尚未下载：桌面引擎需要的 whisper.cpp 模型文件（GGML）和浏览器引擎需要的 ONNX 模型文件都未就绪。请到 设置 → 本地模型 → 本地转写 下载该模型后再试。', { model });
  }
  return t('本地转写模型 {model} 的浏览器引擎文件（ONNX）未下载完整或校验失败。请到 设置 → 本地模型 → 本地转写 下载该模型后再试。', { model });
}

/**
 * Refuse to start the browser engine when the catalog says its ONNX export is
 * missing or failed verification: a partially downloaded model can load into a
 * broken state and produce hallucinated repeated text instead of failing.
 * Unknown readiness (catalog unreachable, tier not listed) does not block; the
 * worker still surfaces real load errors.
 */
export function assertBrowserAsrReady(
  config: AsrConfig,
  status: LocalAsrModelStatus | null,
  native: { readonly enabled: boolean; readonly failure?: Error },
): void {
  if (!status || asrEngineReady(status, 'browser')) return;
  const detail = browserEngineMissingDetail(status.label || config.modelId, status, native);
  throw new TranscriptionError('service-unavailable', detail);
}
