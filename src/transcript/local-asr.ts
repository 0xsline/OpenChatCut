// On-device ASR transcriber (whisper via transformers.js in a WebWorker).
// Reuses the shared audio-extract pipeline (/api/extract-audio → 16 kHz mono);
// the worker picks backend + model tier per device profile (WebGPU on
// Metal/D3D12/Vulkan, wasm fallback). No uploads, no API key, offline-capable.
import type { TranscriptResult } from './types';
import type { AsrConfig, AsrResult, AsrDevice, LocalAsrWorkerResponse } from './local-asr-types';
import { chooseAsrConfig, detectDeviceProfile, markAsrWebgpuBroken } from './deviceProfile';
import {
  TranscriptionError, transcriptionSourceForPath,
  type AssemblyAiCheckpointWriter, type AssemblyAiResumeCheckpoint, type TranscribeOptions,
} from './assemblyai';
import { downsampleMono, hasTranscribableSignal } from './client-asr-extract';
import { stripDegenerateSegments } from './asr-output';
import { transcribeInBatches } from './local-asr-batches';
import { ASR_INFERENCE_CONTRACT } from '../../shared/asr-inference-contract';
import { ASR_MODELS } from '../../shared/asr-models';
import { getLocale, t } from '../i18n/locale';
import { tryDesktopNativeAsr, warmUpDesktopNativeAsr } from './desktop-native-asr';
import { desktopNativeInferenceEnabled } from './desktop-inference-preference';
import {
  asrEngineReady,
  assertBrowserAsrReady,
  fetchLocalAsrCatalogState,
  type LocalAsrCustomGgmlStatus,
} from './local-asr-readiness';
import { assertAnyLocalAsrInstalled } from './local-asr-tier';
import type { LocalAsrModelStatus } from './local-asr-readiness';

const TARGET_SR = ASR_INFERENCE_CONTRACT.sampleRate;
/** WebGPU load can hang on software renderers (headless/SwiftShader); force-fail
 *  so ensureLoaded falls back to wasm instead of stalling transcription forever. */
const WASM_LOAD_TIMEOUT_MS = 120_000;
const WEBGPU_LOAD_TIMEOUT_MS = 90_000;

type Pending = {
  resolve: (result: AsrResult) => void;
  reject: (reason?: unknown) => void;
};

type ProgressListener = (progress?: number, file?: string) => void;

/** Local checkpoint reuses the cloud shape; uploadUrl is simply never written. */
type LocalAsrCheckpoint = AssemblyAiResumeCheckpoint;
type LocalAsrCheckpointWriter = AssemblyAiCheckpointWriter;

type ClientAsrRequest =
  | { type: 'load'; device: AsrDevice; modelId: string; revision: string }
  | { type: 'transcribe'; samples: Float32Array; language: string };

let sharedClient: LocalAsrClient | null = null;

/**
 * onnxruntime-web runs in a 32-bit wasm heap that medium and large tiers can
 * exhaust. The worker only reports that it happened; say it in the UI language
 * with the ways out that apply here: a smaller tier, or whisper.cpp, which the
 * desktop app runs natively without that limit.
 */
function wasmOutOfMemoryMessage(modelId: string): string {
  const model = ASR_MODELS.find((entry) => entry.modelId === modelId)?.label ?? modelId;
  return typeof window !== 'undefined' && window.openChatCutDesktop?.inference
    ? t('本地转写模型 {model} 超出了浏览器引擎（wasm）的内存上限。请到 设置 → 本地模型 → 本地转写 改选更小的模型（Base / Small），或开启「桌面原生推理加速」并下载该模型，改由没有此限制的 whisper.cpp 运行。', { model })
    : t('本地转写模型 {model} 超出了浏览器引擎（wasm）的内存上限。请到 设置 → 本地模型 → 本地转写 改选更小的模型（Base / Small），或改用桌面版，由没有此限制的 whisper.cpp 原生运行。', { model });
}

export class LocalAsrClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  /** Requested load key; the actual backend may be wasm after a WebGPU fallback. */
  private config: AsrConfig | null = null;
  private loading: Promise<void> | null = null;
  private onProgress: ProgressListener = () => {};

  attachProgress(listener: ProgressListener): void {
    this.onProgress = listener;
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    this.worker = new Worker(new URL('./local-asr.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (event: MessageEvent<LocalAsrWorkerResponse>) => {
      const message = event.data;
      if (message.type === 'progress') {
        this.onProgress(message.progress, message.file);
        return;
      }
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.type === 'error') {
        pending.reject(new Error(message.failure === 'wasm-out-of-memory'
          ? wasmOutOfMemoryMessage(this.config?.modelId ?? '')
          : message.message));
      } else if (message.type === 'result') {
        pending.resolve(message.result);
      }
      // progress messages carry no id-specific result; ignored here.
    };
    this.worker.onerror = (event) => {
      for (const pending of this.pending.values()) pending.reject(new Error(event.message || 'Local ASR worker crashed'));
      this.pending.clear();
      this.worker?.terminate();
      this.worker = null;
    };
    return this.worker;
  }

  private request(request: ClientAsrRequest, timeoutMs?: number): Promise<AsrResult> {
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<AsrResult>((resolve, reject) => {
      const timer = timeoutMs
        ? setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(`Local ASR ${request.type} timed out after ${Math.round(timeoutMs / 1000)}s`));
        }, timeoutMs)
        : null;
      const settle = (fn: () => void): void => {
        if (timer) clearTimeout(timer);
        fn();
      };
      this.pending.set(id, {
        resolve: (result) => settle(() => resolve(result)),
        reject: (reason) => settle(() => reject(reason)),
      });
      worker.postMessage({ ...request, id });
    });
  }

  /** Load the requested model after any in-flight warm-up finishes. */
  async ensureLoaded(config: AsrConfig): Promise<void> {
    while (this.loading) await this.loading;
    if (this.config?.device === config.device
      && this.config.modelId === config.modelId
      && this.config.revision === config.revision) return;
    if (this.worker) this.dispose();

    const loading = (async () => {
      try {
        await this.request(
          {
            type: 'load',
            device: config.device,
            modelId: config.modelId,
            revision: config.revision,
          },
          config.device === 'webgpu' ? WEBGPU_LOAD_TIMEOUT_MS
            : config.device === 'wasm' ? WASM_LOAD_TIMEOUT_MS : undefined,
        );
        this.config = config;
      } catch (webgpuError) {
        if (config.device !== 'webgpu') throw webgpuError;
        // A half-initialized WebGPU session can corrupt the wasm fallback.
        this.dispose();
        const fallback: AsrConfig = { ...config, device: 'wasm' };
        await this.request({
          type: 'load',
          device: 'wasm',
          modelId: fallback.modelId,
          revision: fallback.revision,
        }, WASM_LOAD_TIMEOUT_MS);
        this.config = config;
      }
    })();
    this.loading = loading;
    try {
      await loading;
    } finally {
      if (this.loading === loading) this.loading = null;
    }
  }

  async transcribe(samples: Float32Array, language: string): Promise<AsrResult> {
    let result: AsrResult;
    try {
      result = await this.request({ type: 'transcribe', samples, language });
    } catch (error) {
      // The worker drops its pipeline when a run fails (an exhausted wasm heap
      // leaves the session unusable), so forget the cached load key as well or
      // the next attempt short-circuits ensureLoaded and finds no model.
      this.config = null;
      throw error;
    }
    // A WebGPU session that yields an empty transcript is silently broken
    // (measured: encoder fp16 on Metal/WebGPU); remember it and retry on wasm
    // once so the user still gets their transcript this run.
    if (this.config?.device === 'webgpu' && !result.text && result.chunks.length === 0) {
      markAsrWebgpuBroken();
      const fallback: AsrConfig = { ...this.config, device: 'wasm' };
      this.dispose();
      await this.ensureLoaded(fallback);
      return this.request({ type: 'transcribe', samples, language });
    }
    return result;
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.config = null;
    for (const pending of this.pending.values()) {
      pending.reject(new Error('Local ASR worker disposed'));
    }
    this.pending.clear();
  }
}

function getSharedClient(): LocalAsrClient {
  if (!sharedClient) sharedClient = new LocalAsrClient();
  return sharedClient;
}

/** Fetch a same-origin media path as 16 kHz mono Float32 samples. */
async function decodeSourceToSamples(path: string): Promise<Float32Array> {
  let response: Response;
  try {
    // no-store: transcription must read the latest bytes on disk; a stale http
    // cache entry would transcribe an outdated version of the source.
    response = await fetch(path, { cache: 'no-store' });
  } catch (error) {
    throw new TranscriptionError('source-unavailable', error instanceof Error ? error.message : String(error));
  }
  if (!response.ok) throw new TranscriptionError('source-unavailable', `HTTP ${response.status}`);
  const AC = typeof AudioContext !== 'undefined'
    ? AudioContext
    : (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) throw new TranscriptionError('service-unavailable', 'WebAudio is unavailable');
  // Decode at the model rate rather than expanding a long 16 kHz track
  // to the hardware rate, only to mix it back to 16 kHz.
  let context: AudioContext;
  try {
    context = new AC({ sampleRate: TARGET_SR });
  } catch {
    context = new AC();
  }
  try {
    const decoded = await context.decodeAudioData(await response.arrayBuffer());
    return downsampleMono(decoded, TARGET_SR);
  } finally {
    void context.close().catch(() => undefined);
  }
}

function toTranscriptResult(result: AsrResult): TranscriptResult {
  // A whisper engine invents captions on non-speech audio; degenerate output
  // (one character, or a short run, repeated) is never speech and must not
  // become a cue. Everything else is projected unchanged.
  const kept = stripDegenerateSegments(result.chunks, result.text);
  const words = kept.segments.map((chunk) => ({
    text: chunk.text,
    start: chunk.start,
    end: Math.max(chunk.start + 1, chunk.end),
    speaker: null,
  }));
  const text = kept.dropped ? kept.text : (result.text || words.map((word) => word.text).join(''));
  const utterances = words.length
    ? [{ speaker: 'A', text, start: words[0]!.start, end: words[words.length - 1]!.end, words }]
    : [];
  return { text, words, utterances };
}

/**
 * Whether the decoded clip contains speech, per the bundled Silero VAD. `null`
 * when the model cannot run (no page — the wasm session needs the browser —
 * unavailable backend, blocked wasm): unknown evidence must not block
 * transcription; the degenerate-output filter in `toTranscriptResult` is then
 * the only guard.
 */
async function clipHasSpeech(samples: Float32Array): Promise<boolean | null> {
  if (typeof document === 'undefined') return null;
  try {
    const { hasSpeechInClip } = await import('../audio/silero-vad');
    return await hasSpeechInClip(samples, TARGET_SR);
  } catch {
    return null;
  }
}

function reportModelProgress(
  onWait: ((note?: string) => void) | undefined,
  progress?: number,
  file?: string,
): void {
  if (progress != null) onWait?.(`模型下载 ${Math.min(100, Math.round(progress))}%`);
  else if (file) onWait?.(`加载模型 ${file.split('/').pop() ?? ''}`);
}

async function runTranscriptionStage<T>(stage: string, operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof TranscriptionError) throw error;
    const detail = error instanceof Error ? error.message : String(error);
    throw new TranscriptionError('service-unavailable', t('{stage}失败：{detail}', { stage, detail }));
  }
}

/**
 * The language the engines transcribe in: the caller's explicit choice, else
 * the app locale. It used to be a hard-coded `zh`, which made English audio
 * "auto-detect" as Chinese unless the user changed a setting first.
 */
function asrLanguage(languageCode: string | undefined): string {
  const explicit = languageCode?.trim();
  return explicit && explicit.length > 0 ? explicit : getLocale();
}

/**
 * Run the desktop whisper.cpp engine unless the catalog says its GGML companion
 * is missing. Returns the result, or why the engine could not produce one.
 */
async function tryNativeEngine(
  path: string,
  opts: TranscribeOptions,
  config: AsrConfig,
  status: LocalAsrModelStatus | null,
  customGgmlRequested: boolean,
  onWait?: (note?: string) => void,
): Promise<{ readonly result?: AsrResult; readonly failure?: Error }> {
  if (!customGgmlRequested && status && !asrEngineReady(status, 'native')) {
    onWait?.(t('桌面引擎的模型文件未下载，本次使用浏览器引擎'));
    return {};
  }
  if (customGgmlRequested) onWait?.(t('使用自定义 GGML 模型'));
  let failure: Error | undefined;
  const native = await tryDesktopNativeAsr({
    sourcePath: await transcriptionSourceForPath(path, opts),
    config,
    language: asrLanguage(opts.languageCode),
    onProgress: (progress, file) => reportModelProgress(onWait, progress, file),
    onFallback: (reason) => {
      failure = reason;
      onWait?.(t('桌面原生推理不可用，已回退浏览器引擎'));
    },
  });
  return native ? { result: native.result } : { failure };
}

/** Transcribe a same-origin media path with the on-device model. */
export async function localTranscribePathResumable(
  path: string,
  resume: LocalAsrCheckpoint = {},
  onCheckpoint: LocalAsrCheckpointWriter = () => {},
  onWait?: (note?: string) => void,
  opts: TranscribeOptions = {},
): Promise<TranscriptResult> {
  const providerJobId = resume.providerJobId ?? `local:${Date.now().toString(36)}`;
  const checkpoint: LocalAsrCheckpoint = { ...resume, providerJobId, providerStatus: 'processing' };
  await onCheckpoint(checkpoint);
  onWait?.();

  const profile = await detectDeviceProfile();
  // Read the catalog first: `auto` resolves against what is installed, so a
  // user who downloaded only `small` runs `small` instead of being sent to the
  // un-downloaded default tier. One request serves both the resolution and the
  // per-engine readiness check below.
  const catalogState = await fetchLocalAsrCatalogState();
  const catalog = catalogState?.models ?? null;
  const nativeEnabled = desktopNativeInferenceEnabled();
  const desktopBridge = typeof window !== 'undefined' && Boolean(window.openChatCutDesktop?.inference);
  // A configured custom GGML file (valid or not) is an explicit user choice:
  // let the desktop service validate/use it instead of gating on the built-in
  // GGML companion. Browsers and disabled native inference keep the existing
  // built-in path untouched.
  const customGgmlRequested = nativeEnabled && desktopBridge
    && catalogState?.customGgml?.configured === true;
  if (!customGgmlRequested) assertAnyLocalAsrInstalled(catalog ?? undefined);
  const config = chooseAsrConfig(profile, catalog ?? undefined);
  // Each engine needs only its own files (#168), so readiness is checked per
  // engine right before it runs: the companion for whisper.cpp, then the ONNX
  // export for the browser fallback.
  const status = catalog?.find((model) => model.modelId === config.modelId) ?? null;
  const native = nativeEnabled
    ? await tryNativeEngine(path, opts, config, status, customGgmlRequested, onWait)
    : {};
  if (native.result) {
    await onCheckpoint({ ...checkpoint, providerStatus: 'completed' });
    return toTranscriptResult(native.result);
  }
  assertBrowserAsrReady(config, status, { enabled: nativeEnabled, failure: native.failure });
  const source = await runTranscriptionStage(t('音轨准备'), () => transcriptionSourceForPath(path, opts, true));
  const samples = await runTranscriptionStage(t('音频解码'), () => decodeSourceToSamples(source));
  if (!hasTranscribableSignal(samples, TARGET_SR)) {
    await onCheckpoint({ ...checkpoint, providerStatus: 'completed' });
    return toTranscriptResult({ text: '', chunks: [] });
  }
  // Energy alone cannot tell a tone, a bell or music from speech, and whisper
  // responds to those with fluent captions instead of nothing: measured on a
  // 5 s 440 Hz tone, the browser engine returned one 445-character "!!!!…"
  // chunk. Silero VAD (bundled) is the speech evidence — with no speech window
  // the clip has nothing to transcribe, so skip inference and produce no cue.
  if (await clipHasSpeech(samples) === false) {
    await onCheckpoint({ ...checkpoint, providerStatus: 'completed' });
    return toTranscriptResult({ text: '', chunks: [] });
  }
  const client = getSharedClient();
  client.attachProgress((progress, file) => reportModelProgress(onWait, progress, file));
  await runTranscriptionStage(t('模型加载'), () => client.ensureLoaded(config));
  await onCheckpoint({ ...checkpoint, providerStatus: 'processing' });
  const language = asrLanguage(opts.languageCode);
  const result = await runTranscriptionStage(t('模型推理'), () => transcribeInBatches(
    samples,
    async (part) => {
      // A concurrent model change between batches must not switch this run's tier.
      await client.ensureLoaded(config);
      return client.transcribe(part, language);
    },
    (done, total) => onWait?.(`${t('模型推理')} ${Math.floor(done * 100 / total)}%`),
  ));
  await onCheckpoint({ ...checkpoint, providerStatus: 'completed' });
  return toTranscriptResult(result);
}

export async function localTranscribePath(
  path: string,
  onWait?: () => void,
  opts: TranscribeOptions = {},
): Promise<TranscriptResult> {
  return localTranscribePathResumable(path, {}, () => {}, onWait, opts);
}

/** Test seam: drop the shared worker (used by checks; not part of the app flow). */
export function __resetLocalAsrClient(): void {
  sharedClient?.dispose();
  sharedClient = null;
}

/**
 * Initialize the configured model in the desktop utility process or browser
 * worker, each only when its own engine files are verified. `catalog` reuses a
 * GET /api/asr-models snapshot the caller already holds. Failures stay silent;
 * a real transcription reports them.
 */
export async function warmUpLocalAsr(
  catalog?: readonly LocalAsrModelStatus[],
  customGgml?: LocalAsrCustomGgmlStatus | null,
): Promise<void> {
  try {
    const profile = await detectDeviceProfile();
    let models: readonly LocalAsrModelStatus[];
    let custom = customGgml ?? null;
    if (catalog) {
      models = catalog;
    } else {
      const state = await fetchLocalAsrCatalogState();
      models = state?.models ?? [];
      custom = state?.customGgml ?? null;
    }
    const config = chooseAsrConfig(profile, models);
    const status = models.find((model) => model.modelId === config.modelId);
    const customRequested = custom?.configured === true && desktopNativeInferenceEnabled()
      && typeof window !== 'undefined' && Boolean(window.openChatCutDesktop?.inference);
    if (!status && !customRequested) return;
    if ((customRequested || (status && asrEngineReady(status, 'native')))
      && await warmUpDesktopNativeAsr(config)) return;
    if (status && asrEngineReady(status, 'browser')) await getSharedClient().ensureLoaded(config);
  } catch {
    // Best-effort only.
  }
}
