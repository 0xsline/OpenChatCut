import { useEffect, useState } from 'react';
import type { MediaAsset } from '../editor/types';
import { useT } from '../i18n/locale';
import { MediaListDialog } from './MediaPoolDialogs';
import { AssetExportButton } from './AssetExportButton';
import type { MediaLocation } from '../../shared/media-location';

export function MediaLocationDialog({ asset, fps, onClose }: { asset?: MediaAsset; fps: number; onClose: () => void }) {
  const t = useT();
  const [location, setLocation] = useState<MediaLocation | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const endpoint = '/api/media-location' + (asset?.src ? `?src=${encodeURIComponent(asset.src)}` : '');
  useEffect(() => {
    let alive = true;
    void fetch(endpoint).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || '无法读取素材保存位置');
      if (alive) setLocation(body);
    }).catch((reason: unknown) => { if (alive) setError(reason instanceof Error ? reason.message : String(reason)); });
    return () => { alive = false; };
  }, [endpoint]);
  const path = location?.path ?? location?.directory ?? '';
  const run = async (action: 'copy' | 'reveal') => {
    setError(''); setBusy(true);
    try {
      if (action === 'copy') { await navigator.clipboard.writeText(path); setCopied(true); }
      else {
        const response = await fetch(endpoint, { method: 'POST' });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || '无法打开文件夹');
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { setBusy(false); }
  };
  return <MediaListDialog title={t(asset ? '查看文件位置' : '素材保存目录')} onClose={onClose} detail={asset?.name ?? t('生成和导入的文件保存在这里。')}>
    {asset?.kind === 'motion-graphic' && <p>{t('此素材是保存在工程里的动效代码，尚未生成独立视频文件。请先导出 MOV，或导出完整时间线视频。')}</p>}
    {location && <>
      <label>{t(location.kind === 'file' ? '文件位置' : '素材保存目录')}
        <input readOnly value={path} aria-label={t('文件位置')} style={{ display: 'block', width: '100%', boxSizing: 'border-box', margin: '8px 0', padding: 8 }} onFocus={(event) => event.target.select()} />
      </label>
      {location.kind === 'external' && <p>{t('此素材尚未保存在本机目录，请先下载原文件。')}</p>}
      {!location.canReveal && <p>{t('这是运行 OpenChatCut 的电脑上的目录。远程访问时，请下载文件到当前设备。')}</p>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" disabled={!path || busy} onClick={() => { void run('copy'); }}>{t(copied ? '已复制' : '复制路径')}</button>
        {location.canReveal && location.exists && <button type="button" disabled={busy} onClick={() => { void run('reveal'); }}>{t(location.kind === 'file' ? '在文件夹中显示' : '打开文件夹')}</button>}
        {asset && <AssetExportButton asset={asset} fps={fps} onError={setError} />}
      </div>
    </>}
    {error && <p role="alert" style={{ color: '#fca5a5' }}>{t(error)}</p>}
  </MediaListDialog>;
}
