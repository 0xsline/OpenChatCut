import type { AgentLocalTextRequest, AgentLocalTextResult } from '../shared/agent-local-text';
export {};
import type {
  ProjectStoreRequest,
  ProjectStoreResponse,
} from '../shared/project-store-transport';
import type { AgentPathImportRequest, AgentPathImportResult } from '../shared/directory-import';
import type { EditorBootstrapInfo } from '../shared/editor-auth-transport';
import type {
  DesktopUpdateCheckSource,
  DesktopUpdateState,
} from '../shared/desktop-update';
import type {
  DesktopAsrPreloadRequest,
  DesktopAsrRequest,
  DesktopAsrResponse,
  DesktopClapRequest,
  DesktopClapResponse,
  DesktopInferenceCapabilities,
  DesktopInferenceProgress,
  DesktopModelLoadResponse,
  DesktopSemanticRequest,
  DesktopSemanticResponse,
  DesktopRhythmRequest,
  DesktopRhythmResponse,
} from '../shared/desktop-inference';
import type {
  DirectoryImportDisposition,
  DirectoryImportEvent,
  DirectoryWatchStartResult,
  DirectoryWatchProgressEvent,
} from '../shared/directory-import';
import type { TranscriptWindowPayload } from '../shared/transcript-window';
interface DesktopExportDirectoryGrant {
  readonly grantId: string;
  readonly label: string;
}
interface DesktopExportFileGrant extends DesktopExportDirectoryGrant {
  readonly filename: string;
}

interface DesktopUpdateApi {
  getState(): Promise<DesktopUpdateState>;
  check(source: DesktopUpdateCheckSource): Promise<DesktopUpdateState>;
  download(): Promise<DesktopUpdateState>;
  install(): Promise<DesktopUpdateState>;
  subscribe(listener: (state: DesktopUpdateState) => void): () => void;
}
interface DesktopInferenceApi {
  getCapabilities(): Promise<DesktopInferenceCapabilities>;
  setEnabled(enabled: boolean): Promise<void>;
  preloadAsr(request: DesktopAsrPreloadRequest): Promise<DesktopModelLoadResponse>;
  transcribe(request: DesktopAsrRequest): Promise<DesktopAsrResponse>;
  semantic(request: DesktopSemanticRequest): Promise<DesktopSemanticResponse>;
  clap(request: DesktopClapRequest): Promise<DesktopClapResponse>;
  rhythm(request: DesktopRhythmRequest): Promise<DesktopRhythmResponse>;
  cancel(requestId: string): Promise<void>;
  subscribeProgress(listener: (progress: DesktopInferenceProgress) => void): () => void;
}

declare global {
  interface Window {
    openChatCutDesktop?: {
      getPathForFile(file: File): string | undefined;
      platform: NodeJS.Platform;
      selectDirectory(defaultPath?: string): Promise<string | null>;
      selectExportDirectory(): Promise<DesktopExportDirectoryGrant | null>;
      selectExportFile(suggestedFilename: string): Promise<DesktopExportFileGrant | null>;
      restoreExportDirectory(): Promise<DesktopExportDirectoryGrant | null>;
      importLocalMedia(file: File): Promise<{ src: string; storedName: string; contentHash: string } | null>;
      prepareTransparentMovProxy(storedName: string): Promise<{ src: string } | null>;
      startImportDirectoryWatch(
        projectId: string,
        existingContentHashes: readonly string[],
      ): Promise<DirectoryWatchStartResult | null>;
      activateImportDirectoryWatch(watchId: string): Promise<void>;
      acknowledgeImportDirectoryFile(
        watchId: string,
        importId: string,
        disposition: DirectoryImportDisposition,
      ): Promise<void>;
      stopImportDirectoryWatch(watchId: string): Promise<void>;
      cancelImportDirectoryWatchStart(projectId: string): Promise<void>;
      subscribeImportDirectoryProgress(listener: (event: DirectoryWatchProgressEvent) => void): () => void;
      importAgentPaths(request: AgentPathImportRequest): Promise<AgentPathImportResult>;
      readLocalTextFile(request: AgentLocalTextRequest): Promise<AgentLocalTextResult>;
      subscribeImportDirectory(listener: (event: DirectoryImportEvent) => void): () => void;
      windowAction(action: 'close' | 'minimize' | 'toggle-maximize' | 'apply-ui-scale' | 'restart-storage'): Promise<void>;
      zoomStep(step: number | 'reset'): Promise<void>;
      subscribeUiScale(listener: (scale: number) => void): () => void;
      openTranscriptWindow(payload: TranscriptWindowPayload): Promise<void>;
      subscribeTranscriptWindow(listener: (payload: TranscriptWindowPayload) => void): () => void;
      requestTranscriptWindowPayload(): Promise<TranscriptWindowPayload | null>;
      revealExport(destinationId: string, filename: string): Promise<void>;
      projectStore(request: ProjectStoreRequest): Promise<ProjectStoreResponse>;
      editorCredentials(): Promise<EditorBootstrapInfo>;
      updates: DesktopUpdateApi;
      inference: DesktopInferenceApi;
    };
  }
}
