// Settings → 本地模型 → 本地转写：模型选择 + 按需下载管理。
// Models are NOT bundled — users pick and download them on demand through the
// local hf-proxy (multi-source accelerated download into the disk cache).
// Whisper is OpenAI's open-source model, so the official OpenAI mark is used.
import { useCallback, useEffect, useRef, useState } from 'react';
import { theme } from '../../theme';
import { useT } from '../../i18n/locale';
import { warmUpLocalAsr } from '../../transcript/local-asr';
import { asrBackendPreference } from '../../transcript/deviceProfile';
import {
  anyLocalAsrReady,
  LOCAL_ASR_MODELS_CHANGE_EVENT,
  parseLocalAsrCustomGgml,
  type LocalAsrCustomGgmlStatus,
} from '../../transcript/local-asr-readiness';
import { applyLocalTranscriptionReady } from '../../agent/capabilities';
import { VendorIcon } from './vendorIcons';
import type { AsrDownloadStatus } from '../../../shared/asr-models';
import { ASR_INFERENCE_CONTRACT } from '../../../shared/asr-inference-contract';
import type { LocalAsrEngine } from '../../transcript/local-asr-readiness';
import { localAsrModelRowState, type LocalAsrModelRowState } from './localAsrModelRow';
import { FieldRow, type FieldCtx } from './settingsVendorPane';
import type { SettingsField } from './settingsSchema';
import { mutateLocalAsrModel } from './local-asr-model-mutation';
import {
  clearCustomGgmlModel,
  customGgmlErrorText,
  saveCustomGgmlModel,
} from '../../transcript/local-asr-custom';
import {
  desktopNativeInferenceEnabled,
  setDesktopNativeInferenceEnabled,
} from '../../transcript/desktop-inference-preference';
import {
  setVadSilenceRemovalPreference,
  vadSilenceRemovalEnabled,
} from '../../audio/vadPreference';

interface AsrModelState {
  id: string;
  modelId: string;
  label: string;
  sizeLabel: string;
  language: string;
  downloaded: boolean;
  onnxDownloaded?: boolean;
  ggmlDownloaded?: boolean;
  bytes: number;
  task?: {
    status: AsrDownloadStatus;
    bytesDone?: number;
    bytesTotal?: number;
    filesDone?: number;
    filesTotal?: number;
    error?: string;
  };
}

const POLL_MS = 1500;

function modelSizeText(bytes: number): string {
  if (bytes <= 0) return '';
  const mb = bytes / 1024 / 1024;
  return mb >= 1024 ? ` · ${(mb / 1024).toFixed(1)}GB` : ` · ${Math.round(mb)}MB`;
}

export function LocalAsrPane({ fields, ctx }: { fields: readonly SettingsField[]; ctx: FieldCtx }) {
  const t = useT();
  const [models, setModels] = useState<AsrModelState[] | null>(null);
  const [customGgml, setCustomGgml] = useState<LocalAsrCustomGgmlStatus | null>(null);
  const [customBusy, setCustomBusy] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);
  const customFileInput = useRef<HTMLInputElement>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const hasDesktopInference = Boolean(window.openChatCutDesktop?.inference);
  const [nativeInference, setNativeInference] = useState(desktopNativeInferenceEnabled);
  const [desktopInferenceSupported, setDesktopInferenceSupported] = useState(false);
  const [nativeAsrAvailable, setNativeAsrAvailable] = useState(false);
  const [webgpuAccel, setWebgpuAccel] = useState(() => asrBackendPreference() === 'webgpu');
  const [vadSilence, setVadSilence] = useState(vadSilenceRemovalEnabled);
  useEffect(() => {
    let active = true;
    const inference = window.openChatCutDesktop?.inference;
    if (inference) {
      void inference.getCapabilities()
        .then((capabilities) => {
          if (active) {
            setDesktopInferenceSupported(
              capabilities.platform === 'darwin' || capabilities.platform === 'win32'
                || capabilities.platform === 'linux',
            );
            setNativeAsrAvailable(capabilities.asr.available
              && capabilities.asr.contractId === ASR_INFERENCE_CONTRACT.id);
          }
        })
        .catch(() => undefined);
    }
    return () => { active = false; };
  }, []);
  // "Downloaded" means ready for the engine this client runs first: whisper.cpp
  // needs only the GGML companion, the browser engine only the ONNX export.
  const engine: LocalAsrEngine = nativeInference && nativeAsrAvailable ? 'native' : 'browser';
  const toggleNativeInference = useCallback((enabled: boolean) => {
    void setDesktopNativeInferenceEnabled(enabled)
      .then(() => setNativeInference(enabled))
      .catch((error: unknown) => {
        setLoadError(error instanceof Error ? error.message : String(error));
      });
  }, []);
  const toggleWebgpuAccel = useCallback((enabled: boolean) => {
    try {
      if (enabled) {
        localStorage.setItem('cc.asrBackend', 'webgpu');
        // Re-allow WebGPU attempts when the user re-enables the toggle.
        localStorage.removeItem('cc.asrWebgpuBroken');
      } else {
        localStorage.removeItem('cc.asrBackend');
      }
    } catch {
      // Best-effort preference persistence.
    }
    setWebgpuAccel(enabled);
  }, []);
  const toggleVadSilence = useCallback((enabled: boolean) => {
    setVadSilenceRemovalPreference(enabled);
    setVadSilence(enabled);
  }, []);

  const downloadingRef = useRef<ReadonlySet<string>>(new Set());
  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/asr-models', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { models?: AsrModelState[]; customGgml?: unknown };
      const models = Array.isArray(body.models) ? body.models : [];
      const custom = parseLocalAsrCustomGgml(body.customGgml);
      setModels(models);
      setCustomGgml(custom);
      setLoadError(null);
      // The free local engine is a real transcription path: keep the capability
      // banner honest as tiers are downloaded or deleted.
      applyLocalTranscriptionReady(anyLocalAsrReady(models, custom));
      const current = new Set(models.filter((m) => m.task?.status === 'downloading').map((m) => m.id));
      // A download just finished: warm the configured model with this catalog
      // snapshot, avoiding a duplicate API request.
      if (downloadingRef.current.size > 0 && current.size === 0) {
        void warmUpLocalAsr(models, custom);
        window.dispatchEvent(new Event(LOCAL_ASR_MODELS_CHANGE_EVENT));
      }
      downloadingRef.current = current;
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const anyDownloading = (models ?? []).some((m) => m.task?.status === 'downloading');
  useEffect(() => {
    if (!anyDownloading) return;
    const timer = setInterval(() => { void refresh(); }, POLL_MS);
    return () => clearInterval(timer);
  }, [anyDownloading, refresh]);

  const startDownload = useCallback(async (id: string) => {
    setBusyId(id);
    try {
      await mutateLocalAsrModel('download', id);
      await refresh();
    } finally {
      setBusyId(null);
    }
  }, [refresh]);

  const deleteModel = useCallback(async (id: string) => {
    setBusyId(id);
    try {
      await mutateLocalAsrModel('delete', id);
      await refresh();
      window.dispatchEvent(new Event(LOCAL_ASR_MODELS_CHANGE_EVENT));
    } finally {
      setBusyId(null);
    }
  }, [refresh]);

  const applyCustomGgml = useCallback(async (operation: () => Promise<{
    ok: boolean; code?: string; message?: string;
  }>) => {
    setCustomBusy(true);
    setCustomError(null);
    try {
      const result = await operation();
      if (!result.ok) {
        setCustomError(customGgmlErrorText(result.code, result.message));
        return;
      }
      await refresh();
      window.dispatchEvent(new Event(LOCAL_ASR_MODELS_CHANGE_EVENT));
      void warmUpLocalAsr();
    } catch (error) {
      setCustomError(error instanceof Error ? error.message : String(error));
    } finally {
      setCustomBusy(false);
    }
  }, [refresh]);

  const chooseCustomGgml = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const path = window.openChatCutDesktop?.getPathForFile(file);
    if (!path) {
      setCustomError(t('所选文件路径不可用。'));
      return;
    }
    void applyCustomGgml(() => saveCustomGgmlModel(path));
  }, [applyCustomGgml, t]);

  const removeCustomGgml = useCallback(() => {
    void applyCustomGgml(() => clearCustomGgmlModel());
  }, [applyCustomGgml]);

  const statusLabel = (m: AsrModelState, row: LocalAsrModelRowState): { text: string; color: string } => {
    const task = m.task;
    if (task?.status === 'downloading') {
      // Byte totals are unknown before a file finishes; file-level progress
      // advances reliably (configs first, then the big ONNX weights).
      const pct = (task.filesTotal ?? 0) > 0
        ? Math.min(100, Math.round((task.filesDone ?? 0) / (task.filesTotal ?? 1) * 100))
        : 0;
      return { text: t('下载中 {pct}%', { pct }), color: theme.accent };
    }
    if (task?.status === 'error') return { text: t('下载失败'), color: theme.danger };
    if (row.ready) return { text: t('已下载'), color: theme.success };
    return { text: t('未下载'), color: theme.textDim };
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <VendorIcon vendor="openai" size={16} />
        <span style={{ fontSize: 12, fontWeight: 600 }}>{t('默认模型')}</span>
      </div>
      {fields.map((field) => <FieldRow key={field.name} field={field} ctx={ctx} />)}
      {hasDesktopInference && desktopInferenceSupported && (
        <div style={{
          display: 'flex', flexDirection: 'column', gap: 6, padding: '8px 10px',
          border: `0.5px solid ${theme.border}`, borderRadius: 8, background: theme.panel,
        }}>
          <div style={{ fontSize: 12, fontWeight: 600 }}>{t('自定义 GGML 模型（桌面端）')}</div>
          <div style={{ fontSize: 11, color: theme.textDim, lineHeight: 1.45 }}>
            {t('选择本机已有的 whisper.cpp GGML 模型文件（例如 voicebox 下载的 ggml-*.bin）。仅桌面原生推理使用，内置模型与浏览器回退保持原样；选择或清除后，下一次转写生效。')}
          </div>
          {customGgml?.configured && (
            <div style={{ fontSize: 11.5, lineHeight: 1.45, wordBreak: 'break-all' }}>
              <span style={{ color: customGgml.valid ? theme.success : theme.danger }}>
                {customGgml.valid
                  ? t('已启用自定义模型：{name}', { name: customGgml.fileName ?? customGgml.path ?? '' })
                  : t('自定义模型不可用：{err}', {
                    err: customGgmlErrorText(customGgml.errorCode, customGgml.error),
                  })}
              </span>
              <div style={{ fontSize: 10.5, color: theme.textDim }}>{customGgml.path}</div>
            </div>
          )}
          {nativeInference && !nativeAsrAvailable && (
            <div style={{ fontSize: 11, color: theme.danger }}>
              {t('当前桌面环境无法使用原生 whisper.cpp，自定义模型暂不生效。')}
            </div>
          )}
          {!nativeInference && (
            <div style={{ fontSize: 11, color: theme.textDim }}>
              {t('自定义模型仅在开启「桌面原生推理加速」时生效。')}
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              ref={customFileInput}
              type="file"
              accept=".bin,application/octet-stream"
              style={{ display: 'none' }}
              onChange={chooseCustomGgml}
            />
            <button
              type="button"
              disabled={customBusy}
              onClick={() => customFileInput.current?.click()}
              style={smallBtn}
            >
              {t('选择自定义 GGML 文件…')}
            </button>
            {customGgml?.configured && (
              <button
                type="button"
                disabled={customBusy}
                onClick={removeCustomGgml}
                style={smallBtn}
              >
                {t('清除')}
              </button>
            )}
          </div>
          {customError && (
            <div style={{ fontSize: 11, color: theme.danger }}>{customError}</div>
          )}
        </div>
      )}
      {hasDesktopInference && desktopInferenceSupported && (
        <label style={{
          display: 'flex', alignItems: 'flex-start', gap: 8, padding: '8px 10px',
          border: `0.5px solid ${theme.border}`, borderRadius: 8, background: theme.panel,
        }}>
          <input
            type="checkbox"
            checked={nativeInference}
            onChange={(event) => toggleNativeInference(event.target.checked)}
            style={{ marginTop: 2 }}
          />
          <span style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <span style={{ fontSize: 12, fontWeight: 600 }}>{t('桌面原生推理加速')}</span>
            <span style={{ fontSize: 11, color: theme.textDim, lineHeight: 1.45 }}>
              {t('启用后，转写使用 macOS Metal 或原生 CPU；画面语义、节拍与音乐语义模型自动选择 Windows DirectML、Linux CUDA、macOS CoreML 或浏览器 WebGPU；失败时回退 CPU 或浏览器引擎。')}
            </span>
          </span>
        </label>
      )}
      <label style={{
        display: 'flex', alignItems: 'flex-start', gap: 8, padding: '8px 10px',
        border: `0.5px solid ${theme.border}`, borderRadius: 8, background: theme.panel,
      }}>
        <input
          type="checkbox"
          checked={webgpuAccel}
          onChange={(event) => toggleWebgpuAccel(event.target.checked)}
          style={{ marginTop: 2 }}
        />
        <span style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <span style={{ fontSize: 12, fontWeight: 600 }}>{t('WebGPU 转写加速')}</span>
        </span>
      </label>
      <label style={{
        display: 'flex', alignItems: 'flex-start', gap: 8, padding: '8px 10px',
        border: `0.5px solid ${theme.border}`, borderRadius: 8, background: theme.panel,
      }}>
        <input
          type="checkbox"
          checked={vadSilence}
          onChange={(event) => toggleVadSilence(event.target.checked)}
          style={{ marginTop: 2 }}
        />
        <span style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <span style={{ fontSize: 12, fontWeight: 600 }}>{t('删除静音（本地 VAD）')}</span>
          <span style={{ fontSize: 11, color: theme.textDim, lineHeight: 1.45 }}>
            {t('启用后，Agent 的删除静音用本机 Silero VAD 判定语音区间，只删除确认无人说话的片段；关闭时不执行删除。模型随应用内置，无需下载。')}
          </span>
        </span>
      </label>
      <div style={{ fontSize: 11.5, color: theme.textDim }}>
        {t('模型按需下载到本机，不随应用打包。首次使用或下载模型时自动加速下载。')}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
        {loadError && <div style={{ fontSize: 11.5, color: theme.danger }}>{t('无法读取模型列表：{err}', { err: loadError })}</div>}
        {!loadError && !models && <div style={{ fontSize: 11.5, color: theme.textDim }}>{t('读取中…')}</div>}
        {(models ?? []).map((m) => {
          const row = localAsrModelRowState(m, engine);
          const status = statusLabel(m, row);
          const downloading = m.task?.status === 'downloading';
          const busy = busyId === m.id;
          return (
            <div key={m.id} style={{
              display: 'flex', alignItems: 'center', gap: 10,
              padding: '8px 10px', borderRadius: 8,
              border: `0.5px solid ${theme.border}`, background: theme.panel,
            }}>
              <VendorIcon vendor="openai" size={18} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{m.label}</div>
                <div style={{ fontSize: 11, color: theme.textDim }}>
                  {m.language}{m.sizeLabel ? ` · ${m.sizeLabel}` : ''}{modelSizeText(m.bytes)}
                </div>
              </div>
              <span style={{ fontSize: 11, color: status.color, whiteSpace: 'nowrap' }}>{status.text}</span>
              {downloading ? (
                <span style={{ fontSize: 11, color: theme.textDim }}>…</span>
              ) : (
                <>
                  {row.canDownload && (
                    <button type="button" disabled={busy} onClick={() => void startDownload(m.id)}
                      title={row.ready ? t('桌面引擎已就绪；补全浏览器引擎文件，供桌面推理失败时回退') : undefined}
                      style={row.ready ? smallBtn : { ...smallBtn, ...primaryBtn }}>
                      {row.ready ? t('补全') : t('下载')}
                    </button>
                  )}
                  {row.ready && (
                    <button type="button" disabled={busy} onClick={() => void deleteModel(m.id)}
                      style={smallBtn}>{t('删除')}</button>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const smallBtn: React.CSSProperties = {
  fontSize: 11.5, padding: '3px 10px', borderRadius: 6,
  border: `0.5px solid ${theme.border}`, background: 'transparent',
  color: theme.text, cursor: 'pointer', whiteSpace: 'nowrap',
};
const primaryBtn: React.CSSProperties = {
  borderColor: theme.accent, color: theme.accent,
};
