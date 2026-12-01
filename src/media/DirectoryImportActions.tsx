import { Icon } from '../components/icons';
import { useT } from '../i18n/locale';

interface DirectoryImportActionsProps {
  onPickFolder?: () => void;
  onWatchFolder?: () => void;
  onStopWatch: () => void;
  watchingFolder: string | null;
  watchBusy: boolean;
  run: (action: () => void) => void;
}

export function DirectoryImportActions(props: DirectoryImportActionsProps) {
  const t = useT();
  const pickFolder = props.onPickFolder;
  const watchFolder = props.onWatchFolder;
  return <>
    {pickFolder && <button title={typeof window !== 'undefined' && window.openChatCutDesktop?.importLocalMedia
      ? t('桌面端优先引用本地文件；这是一次性导入，不会监听后续变化。')
      : t('一次性导入文件夹，不会监听后续变化。')} onClick={() => props.run(pickFolder)}>
      <Icon name="folderPlus" size={16} />{t('导入文件夹…')}
    </button>}
    {watchFolder && (props.watchingFolder || props.watchBusy
      ? <button onClick={() => props.run(props.onStopWatch)}>
        <Icon name="x" size={15} />{props.watchBusy
          ? t('取消准备监听文件夹')
          : t('停止监听文件夹「{dir}」', { dir: props.watchingFolder ?? '' })}
      </button>
      : <button disabled={props.watchBusy} onClick={() => props.run(watchFolder)}>
        <Icon name="folder" size={15} />{props.watchBusy
          ? t('正在选择监听文件夹…')
          : t('监听文件夹（自动导入新素材）…')}
      </button>)}
  </>;
}
