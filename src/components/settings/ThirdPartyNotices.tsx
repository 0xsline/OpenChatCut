import { useEffect, useRef, useState } from 'react';
import { useT } from '../../i18n/locale';
import { btnGhost, licenseLink } from './SettingsDialog.styles';

// Same-origin links with target="_blank" are intentionally blocked on desktop.
// Keep this reader offline and only display literal text from packaged files.
export function ThirdPartyNotices() {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const [path, setPath] = useState('');
  const [text, setText] = useState('');
  const files = [
    ['/legal/NOTICE.md', t('许可与署名')],
    ['/legal/agent-skills.txt', t('技能源码与修改记录')],
    ['/legal/COPYING.GPL-3.0.txt', 'GNU GPL 3.0'],
    ['/legal/COPYING.AGPL-3.0.txt', 'GNU AGPL 3.0'],
    ['/legal/FFmpeg-License.md', 'FFmpeg'],
    ...(typeof window !== 'undefined' && window.openChatCutDesktop && import.meta.env?.PROD
      ? [['/legal/FFmpeg-build.txt', 'FFmpeg · desktop'] as const] : []),
    ['/legal/COPYING.GPL-2.0.txt', 'GNU GPL 2.0'],
    ['/legal/COPYING.LGPL-2.1.txt', 'GNU LGPL 2.1'],
    ['/legal/Remotion-License.md', 'Remotion'],
    ['/legal/Copilot-CLI-License.md', 'GitHub Copilot CLI'],
    ['/fonts/LICENSES.md', t('第三方字体许可')],
    ['/fonts/OFL-1.1.txt', 'SIL Open Font License 1.1'],
    ['/fonts/noto-sans-sc/Noto-Sans-SC-License.txt', 'Noto Sans SC'],
    ['/fonts/mashanzheng/OFL.txt', 'Ma Shan Zheng'],
    ['/fonts/zcoolkuaile/OFL.txt', 'ZCOOL KuaiLe'],
    ['/fonts/zcoolqingkehuangyou/OFL.txt', 'ZCOOL QingKe HuangYou'],
    ['/fonts/zcoolxiaowei/OFL.txt', 'ZCOOL XiaoWei'],
    ['/fonts/zhimangxing/OFL.txt', 'Zhi Mang Xing'],
  ] as const;

  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const { signal } = controller;
    void fetch(path, { signal }).then(async (response) => {
      if (!response.ok || response.headers.get('Content-Type')?.includes('text/html')) {
        throw new Error('Missing license');
      }
      const body = await response.text();
      if (!signal.aborted) setText(body);
    }).catch(() => {
      if (!signal.aborted) setText(t('无法读取本地许可文件'));
    });
    return () => controller.abort();
  }, [path, t]);

  function showFile(next: string) {
    if (path === next) return;
    setText('');
    setPath(next);
  }

  return (
    <>
      <button type="button" style={licenseLink} onClick={() => {
        showFile(files[0][0]);
        dialog.current?.showModal();
      }}>{t('许可与署名')}</button>
      <dialog ref={dialog} className="cc-legal" aria-label={t('许可与署名')}
        onKeyDown={(event) => event.stopPropagation()} onClose={() => showFile('')}>
        <header>
          <select value={path} aria-label={t('许可与署名')} onChange={(event) => showFile(event.target.value)}>
            {files.map(([file, label]) => <option key={file} value={file}>{label}</option>)}
          </select>
          <button type="button" style={btnGhost} onClick={() => dialog.current?.close()}>{t('关闭')}</button>
        </header>
        <pre key={path} tabIndex={0}>{text || '…'}</pre>
      </dialog>
    </>
  );
}
