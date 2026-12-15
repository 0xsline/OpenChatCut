// Browser-side helpers for the desktop-only custom GGML model setting.
import type { CustomGgmlModelStatus } from '../../shared/asr-models-custom';
import { t } from '../i18n/locale';
import { parseLocalAsrCustomGgml } from './local-asr-readiness';

/** Actionable UI copy for a server/validator error code. */
export function customGgmlErrorText(code: string | undefined, fallback?: string): string {
  switch (code) {
    case 'path-empty':
      return t('请先选择自定义 GGML 文件。');
    case 'path-too-long':
      return t('模型路径过长，请把模型移到更短的路径后重试。');
    case 'path-invalid':
      return t('模型路径包含无效字符，请重新选择文件。');
    case 'path-not-absolute':
      return t('请提供模型的完整绝对路径。');
    case 'not-found':
      return t('所选文件不存在或已被移动，请重新选择自定义 GGML 文件。');
    case 'not-readable':
      return t('所选文件无法读取（权限不足），请检查文件权限后重试。');
    case 'not-a-file':
      return t('所选路径不是普通文件，请选择 ggml-*.bin 模型文件。');
    case 'too-small':
      return t('模型文件太小，不像完整的 Whisper GGML 模型，请重新下载或选择其他文件。');
    case 'too-large':
      return t('模型文件过大，请确认选择的是 Whisper GGML 模型。');
    case 'truncated':
      return t('模型文件不完整或不是 Whisper GGML 模型，请重新选择文件。');
    case 'gguf-unsupported':
      return t('检测到 GGUF 格式；当前 whisper.cpp 需要 GGML 格式的 .bin 文件（例如 ggml-*.bin）。');
    case 'invalid-magic':
      return t('所选文件不是 whisper.cpp GGML 模型（文件头校验失败），请选择 voicebox 等工具下载的 ggml-*.bin 文件。');
    case 'invalid-header':
      return t('所选文件不是 Whisper GGML 模型（模型参数校验失败），请重新选择文件。');
    case 'config-invalid':
      return t('已保存的自定义模型设置已损坏，请重新选择文件或清除设置。');
    case 'write-failed':
      return t('保存自定义模型设置失败，请检查磁盘权限后重试。');
    default:
      return fallback && fallback.trim().length > 0
        ? fallback
        : t('自定义模型校验失败：{err}', { err: code ?? '' });
  }
}

export interface CustomGgmlSaveResult {
  readonly ok: boolean;
  readonly customGgml?: CustomGgmlModelStatus | null;
  readonly code?: string;
  readonly message?: string;
}

/** Validate + persist the custom GGML selection through the local server. */
export async function saveCustomGgmlModel(path: string): Promise<CustomGgmlSaveResult> {
  const response = await fetch('/api/asr-models/custom', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path }),
  });
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    return {
      ok: false,
      code: typeof body.error === 'string' ? body.error : undefined,
      message: typeof body.message === 'string' ? body.message : undefined,
    };
  }
  return { ok: true, customGgml: parseLocalAsrCustomGgml(body.customGgml) };
}

/** Forget the saved custom GGML selection (the model file itself is untouched). */
export async function clearCustomGgmlModel(): Promise<CustomGgmlSaveResult> {
  const response = await fetch('/api/asr-models/custom/clear', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    return {
      ok: false,
      code: typeof body.error === 'string' ? body.error : undefined,
      message: typeof body.message === 'string' ? body.message : undefined,
    };
  }
  return { ok: true, customGgml: parseLocalAsrCustomGgml(body.customGgml) };
}
