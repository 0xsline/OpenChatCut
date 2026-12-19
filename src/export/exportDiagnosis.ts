import { exportFailureFrom, type ExportFailure } from './exportFailure';

export function diagnoseExport(message: string, failure?: ExportFailure | null) {
  if (failure?.stage === 'cancel' || /AbortError|cancel(?:led|ed)|已取消/i.test(message)) return 'cancelled';
  if (/ENOSPC|disk full|no space left|QuotaExceeded|磁盘空间不足|存储空间不足/i.test(message)) return 'space';
  if (failure?.stage === 'destination' || /EACCES|EPERM|permission denied|read.only file system|NotAllowedError|拒绝访问/i.test(message)) return 'destination';
  if (failure?.mediaIssues?.length || /missing (?:source|media)|source (?:file )?not found|素材.*(丢失|离线|不存在|无法读取)|源文件不存在/i.test(message)) return 'source';
  if (failure?.stage === 'preflight' || failure?.stage === 'upload' || failure?.stage === 'cleanup') return 'input';
  if (failure?.stage === 'encode' || /(?:video|hardware) ?encoder|encoder failure|VideoToolbox|NVENC|prefer-hardware|编码器/i.test(message)) return 'encoder';
  return 'unknown';
}

/** Changing renderers cannot recover a broken destination, project or source. */
export function maySwitchRenderer(error: unknown) {
  const failure = exportFailureFrom(error);
  if (failure && (!failure.retryable || failure.cleanupStatus === 'failed')) return false;
  const reason = diagnoseExport(error instanceof Error ? error.message : String(error), failure);
  return reason === 'unknown' || reason === 'encoder';
}
