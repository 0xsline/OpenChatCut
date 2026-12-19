import { useEffect, useRef, useState } from 'react';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { useT } from '../i18n/locale';
import { Icon } from '../components/icons';
import { downloadCloudMedia } from './cloudMedia';
import './mobile-upload.css';
import './network-import.css';

interface Props {
  close: () => void;
  pick: (files: File[]) => void;
  directory?: () => void;
  receive: (file: File) => void;
}

export function NetworkImportDialog({ close, pick, directory, receive }: Props) {
  const t = useT();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const cancel = () => { active.current?.abort(); close(); };
  useEscapeKey(cancel);
  const download = async () => {
    if (active.current || !url.trim()) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError(false);
    try {
      const file = await downloadCloudMedia(url, controller.signal);
      if (controller.signal.aborted) return;
      receive(file);
      close();
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      active.current = null;
      setBusy(false);
    }
  };
  return <div className="cc-modal-backdrop" role="dialog" aria-modal="true" aria-label={t('NAS、SMB 与云盘')} onClick={cancel}>
    <div className="cc-mobile-upload-dialog" onClick={(event) => event.stopPropagation()}>
      <header><strong>{t('NAS、SMB 与云盘')}</strong>
        <button type="button" onClick={cancel} aria-label={t('关闭')}><Icon name="x" size={18} /></button>
      </header>
      <div className="cc-network-import">
        <p>{t('先在系统中连接 NAS 或 SMB 共享，或将云盘文件同步到本机。然后在文件选择器中找到该位置。')}</p>
        <div>
          <input type="file" hidden multiple ref={input} onChange={event => {
            const files = Array.from(event.target.files ?? []);
            if (files.length) { pick(files); close(); }
          }} />
          <button type="button" autoFocus disabled={busy} onClick={() => input.current?.click()}>{t('选择文件')}</button>
          {directory && <button type="button" disabled={busy} onClick={() => { directory(); close(); }}>{t('导入文件夹…')}</button>}
        </div>
        <form onSubmit={(event) => { event.preventDefault(); void download(); }}>
          <label htmlFor="cc-cloud-url">{t('云盘媒体直链')}</label>
          <input id="cc-cloud-url" type="url" placeholder="https://…" autoComplete="off" spellCheck={false}
            value={url} onChange={event => setUrl(event.target.value)} disabled={busy} />
          <p>{t('使用允许跨域读取的 HTTPS 媒体直链，单个文件最多 512 MB。')}</p>
          {error && <p role="alert">{t('无法读取文件。请检查直链、格式和大小，或改从同步文件夹导入。')}</p>}
          <button type="submit" disabled={busy || !url.trim()}>{busy ? t('正在下载…') : t('下载并导入')}</button>
        </form>
      </div>
    </div>
  </div>;
}
