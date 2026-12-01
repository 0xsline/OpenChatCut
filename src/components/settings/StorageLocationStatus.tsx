import { useState } from 'react';
import type { KeyStatusResponse } from './settingsFields';
import { flushBeforeStorageRelocation } from '../../persist/storageRelocation';
import { theme } from '../../theme';
import { useT } from '../../i18n/locale';
import { storageErrorMessage } from './storageErrorMessage';

export function StorageLocationStatus({ status, refresh }: { status: KeyStatusResponse | null; refresh: () => Promise<void> }) {
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const storage = status?.storage;
  if (!storage) return null;
  const restart = async () => {
    setBusy(true); setError(null);
    try {
      if (!window.openChatCutDesktop) throw new Error('STORAGE_DESKTOP_REQUIRED');
      await flushBeforeStorageRelocation();
      await window.openChatCutDesktop.windowAction('restart-storage');
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError(message.includes('STORAGE_RESTART_CANCELLED')
        ? t('程序取消了退出。请保存工程后重试；已停止的文件夹监听需要重新启动。')
        : message.includes('STORAGE_RESTART_BUSY') ? t('存储迁移重启正在进行，请稍候。')
          : message.includes('STORAGE_RESTART_NOT_QUEUED') ? t('没有待执行的存储迁移任务。')
            : message.includes('STORAGE_DESKTOP_REQUIRED') ? t('请在桌面应用中重启迁移。')
              : t('无法安全重启迁移。请确认工程和聊天已保存，媒体处理及发布任务已完成后重试。'));
    }
    finally { setBusy(false); }
  };
  const cancel = async () => {
    setBusy(true); setError(null);
    try {
      const response = await fetch('/api/keys/storage/cancel', { method: 'POST' });
      if (!response.ok) {
        const body = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(storageErrorMessage(body.error || t('取消迁移失败')));
      }
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  return <div style={{ fontSize: 12, lineHeight: 1.6, overflowWrap: 'anywhere' }}>
    <div>{t('当前工程目录')}：{storage.dataDir}</div>
    <div>{t('当前媒体目录')}：{storage.mediaDir}</div>
    {storage.availableBytes !== null && <div>{t('媒体磁盘剩余空间')}：{(storage.availableBytes / 2 ** 30).toFixed(2)} GiB</div>}
    {storage.pending && <div role="status" style={{ marginTop: 10 }}>
      <div>{t('待迁移工程目录')}：{storage.pending.destination}</div>
      <div>{t('待迁移媒体目录')}：{storage.pending.destinationMedia}</div>
      <p>{t('迁移将在程序退出后、工程库重新打开前执行。原目录保留，校验成功后才切换。')}</p>
      {storage.pending.error && <p style={{ color: theme.danger }}>{storageErrorMessage(storage.pending.error)}</p>}
      {storage.desktop && storage.pending.state === 'queued' && <button type="button" disabled={busy} onClick={() => { void restart(); }}>{t('关闭工程库并重启迁移')}</button>}
      <button type="button" disabled={busy || storage.pending.state === 'committing'} onClick={() => { void cancel(); }}>{t('取消迁移任务')}</button>
    </div>}
    {error && <p role="alert" style={{ color: theme.danger }}>{error}</p>}
  </div>;
}
