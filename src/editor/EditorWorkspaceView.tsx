import { Suspense, useEffect, useState, type ComponentProps } from 'react';
import { theme } from '../theme';
import { TopBar } from '../components/TopBar';
import { ChatPanel } from '../components/chat/ChatPanel';
import { LibraryPanel } from '../library/LibraryPanel';
import { ResultsPanel } from '../library/ResultsPanel';
import { PreviewPanel } from '../components/PreviewPanel';
import { InspectorPanel } from '../components/InspectorPanel';
import { Timeline } from '../components/timeline/Timeline';
import { TimelineTabs } from '../components/timeline/TimelineTabs';
import { Divider } from '../components/Divider';
import { AppToastHost } from '../ui/AppToastHost';
// Opened on demand, so they load on demand — see workspaceDialogs.tsx.
import {
  DesignStylePanel, ExportDialog, SettingsDialog, ShortcutsDialog, VersionHistory,
} from './workspaceDialogs';
import { useWorkspaceDialogPrefetch } from './workspaceDialogLoaders';
import { useT } from '../i18n/locale';

export interface EditorWorkspaceViewProps {
  gridTemplateColumns: string;
  gridTemplateRows: string;
  topBar: ComponentProps<typeof TopBar>;
  exportDialog: ComponentProps<typeof ExportDialog> | null;
  designStylePanel: ComponentProps<typeof DesignStylePanel> | null;
  versionHistory: ComponentProps<typeof VersionHistory> | null;
  shortcutsDialog: ComponentProps<typeof ShortcutsDialog> | null;
  settingsDialog: ComponentProps<typeof SettingsDialog> | null;
  chatPanel: ComponentProps<typeof ChatPanel>;
  chatCollapsed: boolean;
  onResizeChat: ComponentProps<typeof Divider>['onResize'];
  libraryPanel: ComponentProps<typeof LibraryPanel>;
  onResizeLibrary: ComponentProps<typeof Divider>['onResize'];
  previewPanel: ComponentProps<typeof PreviewPanel>;
  inspectorPanel: ComponentProps<typeof InspectorPanel> | null;
  onResizeTimeline: ComponentProps<typeof Divider>['onResize'];
  timelineTabs: ComponentProps<typeof TimelineTabs>;
  timeline: ComponentProps<typeof Timeline>;
  resultsPanel: ComponentProps<typeof ResultsPanel>;
}


function renderLibrary(props: EditorWorkspaceViewProps) {
  return (
    <div className="cc-mobile-pane" data-mobile-pane="media" style={{ gridColumn: 3, gridRow: 2, minHeight: 0, minWidth: 0, overflow: 'hidden' }}>
      <LibraryPanel {...props.libraryPanel} />
    </div>
  );
}

function renderPreview(props: EditorWorkspaceViewProps) {
  return (
    <div className="cc-preview-workspace cc-mobile-pane" data-mobile-pane="preview" style={{ gridColumn: 5, gridRow: 2 }}>
      <PreviewPanel {...props.previewPanel} />
    </div>
  );
}

function renderTimeline(props: EditorWorkspaceViewProps) {
  return (
    <div className="cc-mobile-pane" data-mobile-pane="timeline" style={{ gridColumn: '3 / -1', gridRow: 4, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
      <TimelineTabs {...props.timelineTabs} />
      <Timeline {...props.timeline} />
    </div>
  );
}

export function EditorWorkspaceView(props: EditorWorkspaceViewProps) {
  useWorkspaceDialogPrefetch();
  const t = useT();
  const [activeMobilePane, setActiveMobilePane] = useState<'chat' | 'preview' | 'media' | 'timeline' | 'results'>('chat');
  const [resultsOpen, setResultsOpen] = useState(false);
  const [propertiesOpen, setPropertiesOpen] = useState(false);
  const selectedInspectorItemId = props.inspectorPanel?.selectedItem?.id;
  const selectedInspectorCaptionId = props.inspectorPanel?.selectedCaption?.target.cue.id;
  // Mobile: selecting a clip must NOT pop the properties sheet over the
  // timeline. The sheet opens only from the compact action bar's ⚙ button;
  // clearing the selection closes it.
  useEffect(() => {
    if (!selectedInspectorItemId && !selectedInspectorCaptionId) setPropertiesOpen(false);
  }, [selectedInspectorItemId, selectedInspectorCaptionId]);
  const mobileInspector = props.inspectorPanel
    ? { ...props.inspectorPanel, collapsed: false, onCollapsedChange: () => setPropertiesOpen(false) }
    : null;
  const tlCommands = props.timeline.commands;
  const selectedItem = selectedInspectorItemId
    ? props.timeline.state.items.find((it) => it.id === selectedInspectorItemId) ?? null
    : null;
  const cycleItemVolume = () => {
    if (!selectedItem) return;
    const cur = selectedItem.volume ?? 1;
    const next = cur >= 0.99 ? 0.5 : cur >= 0.49 ? 0 : 1;
    tlCommands.setItemVolume(selectedItem.id, next);
  };
  const splitSelectedItem = () => {
    if (!selectedItem || selectedItem.durationInFrames < 2) return;
    tlCommands.splitItem(selectedItem.id, selectedItem.startFrame + Math.floor(selectedItem.durationInFrames / 2));
  };
  return (
    <div
      className="cc-editor-shell"
      data-active-mobile-pane={activeMobilePane}
      style={{
        display: 'grid',
        gridTemplateColumns: props.gridTemplateColumns,
        gridTemplateRows: props.gridTemplateRows,
        height: '100vh',
        overflow: 'hidden',
        background: theme.bg,
        color: theme.text,
        fontFamily: 'Geist, system-ui, -apple-system, sans-serif',
      }}
    >
      <TopBar {...props.topBar} resultsOpen={resultsOpen} onToggleResults={() => setResultsOpen((v) => !v)} />
      {/* No fallback: an overlay that is still loading shows nothing, exactly as
          it did before it was opened. The idle prefetch keeps that window tiny. */}
      <Suspense fallback={null}>
        {props.exportDialog && <ExportDialog {...props.exportDialog} />}
        {props.settingsDialog && <SettingsDialog {...props.settingsDialog} />}
        {props.designStylePanel && <DesignStylePanel {...props.designStylePanel} />}
        {props.versionHistory && <VersionHistory {...props.versionHistory} />}
        {props.shortcutsDialog && <ShortcutsDialog {...props.shortcutsDialog} />}
      </Suspense>
      <div className="cc-mobile-pane" data-mobile-pane="chat" style={{ gridColumn: 1, gridRow: '2 / 5', minHeight: 0, minWidth: 0, height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <ChatPanel {...props.chatPanel} />
      </div>
      <div className="cc-desktop-divider" style={{ gridColumn: 2, gridRow: '2 / 5' }}>
        {!props.chatCollapsed && <Divider onResize={props.onResizeChat} />}
      </div>
      {renderLibrary(props)}
      <div className="cc-desktop-divider" style={{ gridColumn: 4, gridRow: 2 }}>
        <Divider onResize={props.onResizeLibrary} />
      </div>
      {renderPreview(props)}
      <div className="cc-desktop-divider" style={{ gridColumn: '3 / -1', gridRow: 3 }}>
        <Divider orientation="horizontal" onResize={props.onResizeTimeline} />
      </div>
      {renderTimeline(props)}
      <div className="cc-mobile-pane cc-results-mobile-pane" data-mobile-pane="results" style={{ gridColumn: 1, gridRow: '2 / 5', minHeight: 0, minWidth: 0, height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <ResultsPanel {...props.resultsPanel} active={activeMobilePane === 'results'} />
      </div>
      {resultsOpen && (
        <div className="cc-results-overlay" role="dialog" aria-label="Kết quả OpenMontage">
          <ResultsPanel {...props.resultsPanel} active onClose={() => setResultsOpen(false)} />
        </div>
      )}
      {props.inspectorPanel && !props.inspectorPanel.collapsed && !propertiesOpen && (
        <div className="cc-inspector-host" style={{ gridColumn: 5, gridRow: 2 }}>
          <InspectorPanel {...props.inspectorPanel} />
        </div>
      )}
      {propertiesOpen && mobileInspector && (
        <>
          <button type="button" className="cc-mobile-sheet-backdrop" aria-label="Close clip properties" onClick={() => setPropertiesOpen(false)} />
          <div className="cc-inspector-host cc-inspector-host-mobile" style={{ gridColumn: 5, gridRow: 2 }}>
            <button type="button" className="cc-inspector-close-btn" aria-label={t('Đóng thuộc tính clip')} onClick={() => setPropertiesOpen(false)}>✕</button>
            <InspectorPanel {...mobileInspector} />
          </div>
        </>
      )}
      {activeMobilePane === 'timeline' && (
        <button type="button" className="cc-timeline-exit-btn" aria-label={t('Thoát chế độ toàn màn hình Timeline')} onClick={() => setActiveMobilePane('preview')}>✕</button>
      )}
      {selectedItem && !propertiesOpen && (
        <div className="cc-compact-action-bar" role="toolbar" aria-label={t('Thao tác nhanh clip')}>
          <button type="button" onClick={splitSelectedItem} disabled={selectedItem.durationInFrames < 2}>✂️ {t('Cắt')}</button>
          <button type="button" onClick={cycleItemVolume}>🔊 {t('Âm lượng')}</button>
          <button type="button" onClick={() => tlCommands.removeItem(selectedItem.id)}>🗑️ {t('Xóa')}</button>
          <button type="button" onClick={() => setPropertiesOpen(true)}>⚙️ {t('Thuộc tính')}</button>
        </div>
      )}
      <nav className="cc-mobile-bottom-bar" aria-label="Editor panels">
        {([['chat', t('聊天')], ['preview', t('预览')], ['media', t('媒体')], ['timeline', t('时间线')], ['results', 'Kết quả']] as const).map(([pane, label]) => (
          <button key={pane} type="button" aria-pressed={activeMobilePane === pane} data-active={activeMobilePane === pane} onClick={() => setActiveMobilePane(pane)}>{label}</button>
        ))}
      </nav>
      <AppToastHost />
    </div>
  );
}
