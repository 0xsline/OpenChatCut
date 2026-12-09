import { useCallback, useEffect, useId, useRef, type FormEvent, type ReactNode } from 'react';
import { useT } from '../i18n/locale';
import { Icon } from '../components/icons';
import { useFocusReturn } from '../hooks/useFocusReturn';
import { useEscapeKey } from '../hooks/useEscapeKey';

export interface MediaPromptState {
  title: string;
  initialValue: string;
  rejectSlash?: boolean;
  onSubmit: (value: string) => void;
}

export interface MediaFolderDeleteState {
  id: string;
  name: string;
  parentId?: string;
}

export interface MediaAssetDeleteState {
  ids: string[];
  names: string[];
  usedCount: number;
}

interface MediaPoolDialogsProps {
  prompt: MediaPromptState | null;
  promptValue: string;
  folderDelete: MediaFolderDeleteState | null;
  assetDelete: MediaAssetDeleteState | null;
  onPromptValue: (value: string) => void;
  onSubmitPrompt: () => void;
  onClosePrompt: () => void;
  onDeleteFolder: (state: MediaFolderDeleteState) => void;
  onCloseFolderDelete: () => void;
  onDeleteAssets: (ids: string[]) => void;
  onCloseAssetDelete: () => void;
}

// oxlint-disable-next-line react/only-export-components -- Keep the dialog focus lifecycle beside its consumers.
export function useMediaListDialogFocus(
  setAssetDeleteState: (state: MediaAssetDeleteState | null) => void,
  setShowRelinkAll: (open: boolean) => void,
) {
  const modalFocus = useFocusReturn();
  const { remember: rememberModalFocus, restore: restoreModalFocus } = modalFocus;
  const poolRef = useRef<HTMLDivElement>(null);
  const rememberMediaDialogFocus = useCallback(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    rememberModalFocus(() => {
      const target = opener?.isConnected && opener !== document.body ? opener : poolRef.current;
      target?.focus({ preventScroll: true });
    });
  }, [rememberModalFocus]);
  const closeAssetDelete = () => { setAssetDeleteState(null); restoreModalFocus(); };
  const closeRelinkAll = () => { setShowRelinkAll(false); restoreModalFocus(); };
  return { modalFocus, poolRef, rememberMediaDialogFocus, closeAssetDelete, closeRelinkAll };
}

/** Bind only while a media list dialog is mounted; native inputs keep their default keys. */
function bindMediaListDialog(dialog: HTMLDivElement, onClose: () => void) {
  const controls = () => Array.from(dialog.querySelectorAll<HTMLElement>(
    'button:not(:disabled), [href], input:not(:disabled):not([hidden]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
  )).filter((control) => !control.closest('[hidden], [inert]'));
  const focusFirst = () => (controls()[0] ?? dialog).focus({ preventScroll: true });
  const containFocus = (event: FocusEvent) => {
    if (!dialog.contains(event.target as Node)) focusFirst();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    // Clicking a non-focusable label/scrollbar can leave focus on document.body.
    // Recover before a pool or window shortcut can see that key.
    if (!dialog.contains(event.target as Node)) {
      event.preventDefault();
      event.stopPropagation();
      focusFirst();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = controls();
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (index < 0 || (event.shiftKey ? index === 0 : index === items.length - 1)) {
      event.preventDefault();
      (event.shiftKey ? items.at(-1) ?? dialog : items[0] ?? dialog).focus({ preventScroll: true });
    }
  };
  if (!dialog.contains(document.activeElement)) focusFirst();
  document.addEventListener('focusin', containFocus, true);
  window.addEventListener('keydown', onKey, true);
  return () => {
    document.removeEventListener('focusin', containFocus, true);
    window.removeEventListener('keydown', onKey, true);
  };
}

/** Shared only by the relink and asset-delete list dialogs. */
export function MediaListDialog({ title, detail, detailClassName = 'cc-media-list-dialog-detail', onClose, children }: {
  title: string;
  detail: ReactNode;
  detailClassName?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const t = useT();
  const id = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const backdropDown = useRef(false);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog) return bindMediaListDialog(dialog, onClose);
  }, [onClose]);
  return <div className="cc-modal-backdrop"
    onPointerDown={(event) => { backdropDown.current = event.target === event.currentTarget; }}
    onPointerCancel={() => { backdropDown.current = false; }}
    onClick={(event) => {
      event.stopPropagation();
      const dismiss = backdropDown.current && event.target === event.currentTarget;
      backdropDown.current = false;
      if (dismiss) onClose();
    }}
    onKeyDown={(event) => event.stopPropagation()}>
    <div ref={dialogRef} className="cc-modal cc-media-list-dialog" tabIndex={-1}
      role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={`${id}-detail`}>
      <header className="cc-media-list-dialog-header">
        <strong id={`${id}-title`}>{title}</strong>
        <button type="button" className="cc-media-list-dialog-close" autoFocus aria-label={t('关闭')} onClick={onClose}><Icon name="x" size={18} /></button>
      </header>
      <p id={`${id}-detail`} className={detailClassName}>{detail}</p>
      {children}
    </div>
  </div>;
}

function PromptDialog(props: Pick<MediaPoolDialogsProps,
'prompt' | 'promptValue' | 'onPromptValue' | 'onSubmitPrompt' | 'onClosePrompt'>) {
  const t = useT();
  // Escape cancels, the way it does in every other rename/confirm box.
  useEscapeKey(props.onClosePrompt, !!props.prompt);
  if (!props.prompt) return null;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    props.onSubmitPrompt();
  };
  return <div className="cc-modal-backdrop" role="dialog" aria-modal="true" aria-label={t(props.prompt.title)}>
    <form className="cc-modal" onSubmit={submit}>
      <strong>{t(props.prompt.title)}</strong>
      <input autoFocus aria-label={t(props.prompt.title)} value={props.promptValue} onChange={(event) => props.onPromptValue(event.target.value)} />
      <div><button type="button" onClick={props.onClosePrompt}>{t('取消')}</button><button type="submit" className="primary">{t('确定')}</button></div>
    </form>
  </div>;
}

function FolderDeleteDialog(props: Pick<MediaPoolDialogsProps,
'folderDelete' | 'onDeleteFolder' | 'onCloseFolderDelete'>) {
  const t = useT();
  const state = props.folderDelete;
  useEscapeKey(props.onCloseFolderDelete, !!state);
  if (!state) return null;
  return <div className="cc-modal-backdrop" role="dialog" aria-modal="true" aria-label={t('删除空文件夹')}>
    <div className="cc-modal">
      <strong>{t('删除空文件夹「{name}」？', { name: state.name })}</strong>
      <div><button onClick={props.onCloseFolderDelete}>{t('取消')}</button><button className="danger" onClick={() => props.onDeleteFolder(state)}>{t('删除')}</button></div>
    </div>
  </div>;
}

function AssetDeleteDialog(props: Pick<MediaPoolDialogsProps,
'assetDelete' | 'onDeleteAssets' | 'onCloseAssetDelete'>) {
  const t = useT();
  const state = props.assetDelete;
  if (!state) return null;
  const title = state.usedCount > 0
    ? t(state.ids.length === 1 ? '此素材正在剪辑中，确定删除吗？' : '所选素材中有正在剪辑的内容，确定删除吗？')
    : t('确定删除所选素材吗？');
  const detail = state.usedCount > 0
    ? t('将删除 {count} 个素材，并从所有时间线移除其中 {used} 个素材对应的片段。', { count: state.ids.length, used: state.usedCount })
    : t('将从素材池删除 {count} 个素材。', { count: state.ids.length });
  return <MediaListDialog title={title} detail={detail} detailClassName="cc-asset-delete-detail" onClose={props.onCloseAssetDelete}>
      <div className="cc-media-list-dialog-list" tabIndex={0} role="region" aria-label={title}>
        <ul className="cc-media-delete-names">{state.names.map((name, index) => <li key={state.ids[index]}>{name}</li>)}</ul>
      </div>
      <footer className="cc-media-list-dialog-footer"><button type="button" onClick={props.onCloseAssetDelete}>{t('取消')}</button><button type="button" className="danger" onClick={() => props.onDeleteAssets(state.ids)}>{t('确认删除')}</button></footer>
  </MediaListDialog>;
}

export function MediaPoolDialogs(props: MediaPoolDialogsProps) {
  return <>
    <PromptDialog {...props} />
    <FolderDeleteDialog {...props} />
    <AssetDeleteDialog {...props} />
  </>;
}
