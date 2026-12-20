import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import type { AgentContext } from '../../agent/context';
import type { TimelineState } from '../../editor/types';
import { trackAlias } from '../../editor/types';
import type { EditorDragPayload } from '../../editor/editorDrag';
import { preloadAgentRuntime, type DisplayMessage } from '../../agent/agent-session';
import type { AgentController } from '../../agent/useAgent';
import { useExternalAgentBridge, type ExternalProposalController } from '../../agent/useExternalAgentBridge';
import { getAgentModelSnapshot, isAgentModelReady } from '../../agent/model-selection';
import { refPromptToken, onSelectionRef, setSelectionRefMode } from '../../agent/selection-refs';
import { setAgentAutoApply } from '../../agent/approval-mode';
import type { AgentSettings } from '../../agent/settings/agentSettings';
import { loadAgentSettings, saveAgentSettings } from '../../agent/settings/agentSettings';
import { useT } from '../../i18n/locale';
import {
  clearComposerDraft,
  loadChatAutoApply,
  loadChatMode,
  loadComposerDraft,
  saveChatAutoApply,
  saveChatMode,
  saveComposerDraft,
} from '../../persist/sessionPrefs';
import { createChatAttachmentImporter, type ChatMediaImporter } from './chatAttachmentImport';
import type { ChatMode, RefItem } from './ChatComposer';
import { editorDragReferences } from './editorDragReference';
import { readProjectAssetDocuments } from '../../media/projectFile';
import { VIDEO_STYLES } from '../../library/videoStyleCatalog';
import { getStyleDirective } from '../../library/styleDirectives';
import {
  cancelChatAttachmentImportByReference,
  createChatAttachmentLifecycleState,
  pendingChatAttachmentCount,
  removeChatAttachmentReference,
  referencesAfterComposerTextEdit,
  resetChatAttachmentLifecycle,
  upsertChatAttachmentReference,
  type ChatAttachmentLifecycleState,
} from './chatAttachmentLifecycle';
import { useChatAgentController } from './useChatAgentController';
import {
  useChatAutoScroll,
  useChatScrollController,
  type ChatScrollController,
} from './useChatScrollController';

export type { ChatScrollController } from './useChatScrollController';

const MESSAGE_WINDOW_SIZE = 40;
/** Hard cap on mounted messages in a live session. New messages append at the
 *  bottom without unmounting the top of the window (that unmount is what made
 *  the reading position jump when the agent streamed); the start only slides
 *  down past this cap, with scroll anchoring compensation. */
const MESSAGE_WINDOW_CAP = 300;
type Translate = (key: string, params?: Record<string, string | number>) => string;
type StateSetter<T> = Dispatch<SetStateAction<T>>;
interface MutableValue<T> { current: T }

export interface ChatPanelProps {
  ctx: AgentContext;
  projectId: string;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onPreviewState: (state: TimelineState | null) => void;
  seed?: { text: string; nonce: number; references?: RefItem[] } | null;
  creativeMode: string | null;
  onCreativeModeChange: (id: string | null) => void;
  onImportMedia: ChatMediaImporter;
  /** Open the settings dialog, optionally on a specific vendor page (capability-gap banner, missing-pack button). */
  onOpenSettings?: (route?: string) => void;
  /** Insert a freshly generated style video (server MP4 URL) into the pool + timeline. */
  onGeneratedVideo?: (src: string, name: string) => Promise<void> | void;
}

export interface ChatComposerController {
  input: string;
  setInput: StateSetter<string>;
  mode: ChatMode;
  setMode: StateSetter<ChatMode>;
  autoApply: boolean;
  setAutoApply: StateSetter<boolean>;
  agentSettings: AgentSettings;
  patchAgent: (patch: Partial<AgentSettings>) => void;
  enhancing: boolean;
  setEnhancing: StateSetter<boolean>;
  selectedRefs: RefItem[];
  selectedRefsRef: MutableValue<RefItem[]>;
  commitSelectedRefs: (references: RefItem[]) => void;
  attachmentLifecycle: ChatAttachmentLifecycleState;
  attachmentLifecycleRef: MutableValue<ChatAttachmentLifecycleState>;
  commitAttachmentLifecycle: (state: ChatAttachmentLifecycleState) => void;
  invalidateAttachmentDraft: () => void;
  pendingAttachmentCount: number;
  selecting: boolean;
  setSelecting: StateSetter<boolean>;
  pasteError: string | null;
  setPasteError: StateSetter<string | null>;
  windowStart: number;
  setWindowStart: StateSetter<number>;
  taRef: MutableValue<HTMLTextAreaElement | null>;
}

export interface ChatPanelActions {
  submit: () => void;
  runEnhance: () => Promise<void>;
  insertRef: (reference: RefItem) => void;
  removeRef: (id: string) => void;
  onComposerChange: (value: string) => void;
  importPastedFiles: (files: File[]) => Promise<void>;
  onDropEditorItem: (payload: EditorDragPayload) => void;
}

export interface ChatPanelController {
  props: ChatPanelProps;
  t: Translate;
  agent: AgentController;
  externalProposal: ExternalProposalController;
  composer: ChatComposerController;
  scroll: ChatScrollController;
  actions: ChatPanelActions;
  references: RefItem[];
  visibleFrom: number;
  visibleMessages: DisplayMessage[];
  streamingThinking: boolean;
  runSeed: number;
  changeLogSlot: HTMLElement | null;
}

function useComposerState(projectId: string): ChatComposerController {
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<ChatMode>('agent');
  const [autoApply, setAutoApply] = useState(() => loadChatAutoApply(projectId));
  // Keep the mode-aware system prompt aligned with the persisted composer preference.
  useEffect(() => { setAgentAutoApply(autoApply); }, [autoApply]);
  const [agentSettings, setAgentSettingsState] = useState<AgentSettings>(() => loadAgentSettings());
  const patchAgent = useCallback((patch: Partial<AgentSettings>) => {
    setAgentSettingsState((prev) => {
      const next = { ...prev, ...patch };
      saveAgentSettings(next);
      return next;
    });
  }, []);
  const [enhancing, setEnhancing] = useState(false);
  const [selectedRefs, setSelectedRefs] = useState<RefItem[]>([]);
  const selectedRefsRef = useRef<RefItem[]>([]);
  const [attachmentLifecycle, setAttachmentLifecycle] = useState(createChatAttachmentLifecycleState);
  const attachmentLifecycleRef = useRef(attachmentLifecycle);
  const [selecting, setSelecting] = useState(false);
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [windowStart, setWindowStart] = useState(0);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const commitSelectedRefs = useCallback((references: RefItem[]) => {
    selectedRefsRef.current = references;
    setSelectedRefs(references);
  }, []);
  const commitAttachmentLifecycle = useCallback((next: ChatAttachmentLifecycleState) => {
    if (attachmentLifecycleRef.current === next) return;
    attachmentLifecycleRef.current = next;
    setAttachmentLifecycle(next);
  }, []);
  const invalidateAttachmentDraft = useCallback(() => {
    commitAttachmentLifecycle(resetChatAttachmentLifecycle(attachmentLifecycleRef.current));
  }, [commitAttachmentLifecycle]);
  return {
    input, setInput, mode, setMode, autoApply, setAutoApply, agentSettings, patchAgent,
    enhancing, setEnhancing,
    selectedRefs, selectedRefsRef, commitSelectedRefs, attachmentLifecycle,
    attachmentLifecycleRef, commitAttachmentLifecycle, invalidateAttachmentDraft,
    pendingAttachmentCount: pendingChatAttachmentCount(attachmentLifecycle), selecting,
    setSelecting, pasteError, setPasteError, windowStart, setWindowStart, taRef,
  };
}

function useComposerProject(composer: ChatComposerController, projectId: string): void {
  const {
    invalidateAttachmentDraft,
    setInput,
    setMode,
    commitSelectedRefs,
    setPasteError,
    setWindowStart,
    input,
    mode,
    autoApply,
  } = composer;
  useEffect(() => {
    invalidateAttachmentDraft();
    setInput(loadComposerDraft(projectId));
    setMode(loadChatMode(projectId));
    commitSelectedRefs([]);
    setPasteError(null);
    setWindowStart(0);
  }, [
    commitSelectedRefs,
    invalidateAttachmentDraft,
    projectId,
    setInput,
    setMode,
    setPasteError,
    setWindowStart,
  ]);
  useEffect(() => {
    const id = window.setTimeout(() => saveComposerDraft(projectId, input), 350);
    return () => window.clearTimeout(id);
  }, [input, projectId]);
  useEffect(() => saveChatMode(projectId, mode), [mode, projectId]);
  useEffect(() => saveChatAutoApply(projectId, autoApply), [autoApply, projectId]);
}

function useComposerSeed(
  composer: ChatComposerController,
  seed: ChatPanelProps['seed'],
  collapsed: boolean,
): void {
  useEffect(() => {
    if (!seed) return;
    composer.invalidateAttachmentDraft();
    composer.setPasteError(null);
    composer.setInput(seed.text);
    composer.commitSelectedRefs(seed.references ?? []);
    if (!collapsed) composer.taRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed?.nonce]);
}


function useReferenceSelection(
  insertRef: (reference: RefItem) => void,
  composer: ChatComposerController,
  collapsed: boolean,
): void {
  const { selecting, setSelecting } = composer;
  const insertRefRef = useRef(insertRef);
  insertRefRef.current = insertRef;
  useEffect(() => {
    setSelectionRefMode(selecting && !collapsed);
    return () => setSelectionRefMode(false);
  }, [collapsed, selecting]);
  useEffect(() => { if (collapsed) setSelecting(false); }, [collapsed, setSelecting]);
  useEffect(() => onSelectionRef((reference) => insertRefRef.current(reference)), []);
}

function useMessageActions(
  agent: AgentController,
  composer: ChatComposerController,
  projectId: string,
) {
  const submit = useCallback(() => {
    if (!composer.input.trim() || agent.running) return;
    if (!isAgentModelReady(getAgentModelSnapshot()) || pendingChatAttachmentCount(composer.attachmentLifecycleRef.current) > 0) return;
    const references = composer.selectedRefsRef.current;
    composer.invalidateAttachmentDraft();
    const tokens = references.map((reference) => refPromptToken(reference)).join(' ');
    const workflowRaw = window.localStorage.getItem(`bao.openmontage.selection:${projectId}`);
    const visualStyleRaw = window.localStorage.getItem(`bao.video-style.selection:${projectId}`);
    let workflow = null;
    try { workflow = workflowRaw ? JSON.parse(workflowRaw) : null; } catch { workflow = null; }
    let visualStyle = null;
    try {
      const selected = visualStyleRaw ? JSON.parse(visualStyleRaw) : null;
      visualStyle = VIDEO_STYLES.find((item) => item.id === selected?.visualStyleId) ?? null;
    } catch { visualStyle = null; }
    const visualStyleContext = visualStyle
      ? `\n\n[BAO_VIDEO_STYLE_SELECTION: ${visualStyle.id}]
<<<<<<< HEAD
Selected visual style: ${visualStyle.name}. Source group: ${"sourceGroup" in visualStyle ? visualStyle.sourceGroup : "99style"}. Visual direction: ${visualStyle.look}. Repository recipe details: ${"sourceDetails" in visualStyle ? JSON.stringify(visualStyle.sourceDetails) : "Use the original Bao Studio style definition."}
${getStyleDirective(visualStyle.id).agentPrompt}
Before tool calls, silently compare three narrative treatments and choose the clearest for the topic. Use a hook, purposeful progression, and a useful close; keep factual claims grounded. For a finished video, call create_styled_video_scenes with the exact selected style ID and source group, then submit_styled_video_render with the exact styleId, sourceGroup, and scenes returned by the first tool. Include a concrete visualDirection and style-specific material treatment for each scene, short titles/captions, narration in the user's language, an appropriate illustration and optional soundCue, plus durationSeconds; scene durations must sum exactly to the requested duration. This creates a plan only and never reads or changes the timeline. It renders locally using the selected source engine when supported on this VPS, saves a verified MP4 to My Media and Results, and returns the renderer name, duration and URL. If the selected engine cannot run on this server, report the exact limitation; do not silently substitute another renderer. Do not call paid voice/music/video/image providers, WanGP, or generic timeline export tools for this style flow. Report success only after the tool confirms the MP4 is complete.
=======
Selected visual style: ${visualStyle.name}. Source group: ${"sourceRepo" in visualStyle ? visualStyle.sourceRepo : "Bao Studio · 99 Video Styles"}. Source package: ${"sourceRepositoryPath" in visualStyle ? visualStyle.sourceRepositoryPath : "built-in Bao Studio"}. Source rules: ${"sourceDocUrl" in visualStyle ? visualStyle.sourceDocUrl : "built-in style definition"}. Visual direction: ${visualStyle.look}. Repository recipe details: ${"sourceDetails" in visualStyle ? JSON.stringify(visualStyle.sourceDetails) : "Use the original Bao Studio style definition."}
For a finished video, call create_styled_video_scenes with the exact selected style ID and an ordered, topic-specific scenes array. Write short titles and captions in the user's language, choose the closest semantically accurate illustration from the supported scene library, and include durationSeconds (the exact requested duration, or 20 when omitted) and make the scene durations sum to it exactly. This creates a plan only and never reads or changes the timeline. Then call submit_styled_video_render with the exact styleId and scenes returned by the first tool. It renders locally with code, saves the verified MP4 to My Media and Results, and returns the real duration and URL. Never call video, image, voice, music, WanGP, GPU, or generic timeline export tools for this 99 Style flow. Report success only after the tool confirms the MP4 is complete.`
>>>>>>> 1e9fa343 (Bundle four upstream video style packs)
      : '';
    const pipelineContext = workflow?.mode === 'pipeline' && workflow?.pipeline && workflow?.style
      ? `\n\n[OpenMontage workflow selection: pipeline=${workflow.pipeline}; playbook=${workflow.style}. Follow this selected pipeline manifest for this request.]`
      : '';
    const workflowContext = visualStyleContext + pipelineContext;
    const ideaText = composer.input.trim();
    if (pipelineContext && ideaText) {
      window.localStorage.setItem('bao.openmontage.idea', JSON.stringify({ text: ideaText, pipeline: workflow.pipeline, style: workflow.style, createdAt: Date.now() }));
      window.dispatchEvent(new CustomEvent('bao-openmontage-chat-idea', { detail: { text: ideaText, pipeline: workflow.pipeline, style: workflow.style } }));
    }
    const baseText = `${composer.input}${workflowContext}`;
    const sendText = references.length
      ? `${baseText}${baseText.endsWith(' ') ? '' : ' '}${tokens}`
      : baseText;
    void agent.send(sendText, { askOnly: composer.mode === 'ask', references });
    composer.setInput('');
    composer.commitSelectedRefs([]);
    clearComposerDraft(projectId);
  }, [agent, composer, projectId]);
  const runEnhance = useCallback(async () => {
    if (!composer.input.trim() || composer.enhancing || agent.running) return;
    if (!isAgentModelReady(getAgentModelSnapshot()) || pendingChatAttachmentCount(composer.attachmentLifecycleRef.current) > 0) return;
    composer.setEnhancing(true);
    try {
      composer.setInput(await agent.enhance(composer.input));
      composer.taRef.current?.focus();
    } finally {
      composer.setEnhancing(false);
    }
  }, [agent, composer]);
  return { submit, runEnhance };
}

function useReferenceActions(ctx: AgentContext, composer: ChatComposerController) {
  const insertRef = useCallback((reference: RefItem) => {
    composer.commitSelectedRefs(upsertChatAttachmentReference(composer.selectedRefsRef.current, reference));
  }, [composer]);
  const removeRef = useCallback((id: string) => {
    const found = composer.selectedRefsRef.current.some((reference) => reference.id === id);
    if (!found) return;
    composer.commitAttachmentLifecycle(
      cancelChatAttachmentImportByReference(composer.attachmentLifecycleRef.current, id),
    );
    composer.commitSelectedRefs(removeChatAttachmentReference(composer.selectedRefsRef.current, id));
  }, [composer]);
  const onComposerChange = useCallback((value: string) => {
    composer.setInput(value);
    const current = composer.selectedRefsRef.current;
    const next = referencesAfterComposerTextEdit(current, composer.input, value);
    let lifecycle = composer.attachmentLifecycleRef.current;
    current.forEach((reference) => {
      if (!next.some((candidate) => candidate.id === reference.id)) {
        lifecycle = cancelChatAttachmentImportByReference(lifecycle, reference.id);
      }
    });
    composer.commitAttachmentLifecycle(lifecycle);
    composer.commitSelectedRefs(next);
  }, [composer]);
  const onDropEditorItem = useCallback((payload: EditorDragPayload) => {
    const assets = ctx.getDoc().assets ?? [];
    const existingIds = new Set(composer.selectedRefsRef.current.map((reference) => reference.id));
    const references = editorDragReferences(payload, assets);
    references.forEach(insertRef);
    const documents = assets.filter((asset) => !existingIds.has(asset.id)
      && references.some((reference) => reference.id === asset.id) && asset.kind === 'document');
    if (!documents.length) return;
    void readProjectAssetDocuments(documents).then((result) => {
      if (result.blocks.length) composer.setInput((value) => (
        value.trim() ? `${value}\n${result.blocks.join('\n')}` : result.blocks.join('\n')
      ));
      composer.setPasteError(result.errors[0] ?? null);
    });
  }, [composer, ctx, insertRef]);
  return { insertRef, removeRef, onComposerChange, onDropEditorItem };
}

function useChatActions(
  props: ChatPanelProps,
  t: Translate,
  agent: AgentController,
  composer: ChatComposerController,
): ChatPanelActions {
  const messages = useMessageActions(agent, composer, props.projectId);
  const references = useReferenceActions(props.ctx, composer);
  useReferenceSelection(references.insertRef, composer, props.collapsed);
  const importPastedFiles = createChatAttachmentImporter({
    t,
    onImportMedia: props.onImportMedia,
    lifecycle: () => composer.attachmentLifecycleRef.current,
    references: () => composer.selectedRefsRef.current,
    commitLifecycle: composer.commitAttachmentLifecycle,
    commitReferences: composer.commitSelectedRefs,
    updateInput: composer.setInput,
    setError: composer.setPasteError,
  });
  return { ...messages, ...references, importPastedFiles };
}

function chatReferences(ctx: AgentContext): RefItem[] {
  const doc = ctx.getDoc();
  const state = ctx.getState();
  return [
    ...doc.assets.map((asset) => ({ id: asset.id, name: asset.name, kind: asset.kind })),
    ...ctx.templates.slice(0, 40).map((template) => ({
      id: template.id, name: template.name, kind: 'template' as const,
    })),
    ...state.items.map((item) => ({
      id: item.id,
      name: item.name,
      kind: 'item' as const,
      metadata: {
        fps: state.fps,
        timelineId: doc.activeTimelineId,
        itemId: item.id,
        itemKind: item.kind,
        trackId: item.track,
        trackAlias: trackAlias(state, item.track),
        timelineFrameStart: item.startFrame,
        timelineFrameEnd: item.startFrame + item.durationInFrames,
      },
    })),
  ];
}

function useRunPresentation(messages: DisplayMessage[], running: boolean) {
  const runSeedRef = useRef(0);
  if (running && runSeedRef.current === 0) runSeedRef.current = messages.length + 1;
  if (!running) runSeedRef.current = 0;
  const last = messages[messages.length - 1];
  const streamingThinking = running && last?.role === 'assistant' && !!last.thinking && !last.text;
  return { runSeed: runSeedRef.current, streamingThinking };
}

function usePanelEffects(props: ChatPanelProps, agent: AgentController, composer: ChatComposerController): void {
  const { collapsed, onPreviewState } = props;
  const { proposal, applyProposal } = agent;
  useEffect(() => {
    if (!collapsed) void preloadAgentRuntime().catch(() => undefined);
  }, [collapsed]);
  useEffect(() => {
    if (!proposal) onPreviewState(null);
  }, [onPreviewState, proposal]);
  useEffect(() => {
    if (!proposal || !composer.autoApply) return;
    if (!composer.autoApply) return;
    const all = new Set(proposal.options[0].operations.map((_, index) => index));
    applyProposal(all);
  }, [applyProposal, composer.autoApply, proposal]);
}

function useChangeLogSlot(): HTMLElement | null {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById('cc-agent-change-log-slot')), []);
  return slot;
}

export function useChatPanelController(props: ChatPanelProps): ChatPanelController {
  const t = useT();
  const composer = useComposerState(props.projectId);
  const agent = useChatAgentController(
    props.ctx,
    props.projectId,
    composer.agentSettings.serverRun,
  );
  const externalProposal = useExternalAgentBridge(props.ctx, props.projectId);
  const scroll = useChatScrollController(props.projectId);
  useComposerProject(composer, props.projectId);
  useComposerSeed(composer, props.seed, props.collapsed);
  useChatAutoScroll(scroll, agent.messages, agent.running, agent.proposal);
  usePanelEffects(props, agent, composer);
  const actions = useChatActions(props, t, agent, composer);
  const references = chatReferences(props.ctx);
  const run = useRunPresentation(agent.messages, agent.running);
  const changeLogSlot = useChangeLogSlot();
  const { windowStart, setWindowStart } = composer;
  const messageCount = agent.messages.length;
  const windowInitializedForRef = useRef<string | null>(null);
  const anchorRef = useRef<{ prevHeight: number; prevTop: number } | null>(null);
  const visibleFrom = windowInitializedForRef.current === props.projectId
    ? Math.min(windowStart, Math.max(0, messageCount - MESSAGE_WINDOW_SIZE))
    : Math.max(0, messageCount - MESSAGE_WINDOW_SIZE);
  // Anchor the initially rendered window (latest messages) once per project.
  // After that the window start stays put while new messages append at the
  // bottom, so scrollable height only grows downward and the reading
  // position never jumps while the agent streams. The start moves up only
  // when the user asks for earlier messages, or slides down past the safety
  // cap (with scroll anchoring compensation).
  useEffect(() => {
    if (windowInitializedForRef.current === props.projectId || messageCount === 0) return;
    windowInitializedForRef.current = props.projectId;
    setWindowStart(Math.max(0, messageCount - MESSAGE_WINDOW_SIZE));
  }, [messageCount, props.projectId, setWindowStart]);
  useEffect(() => {
    if (windowInitializedForRef.current !== props.projectId) return;
    if (messageCount - visibleFrom <= MESSAGE_WINDOW_CAP) return;
    const node = scroll.scrollRef.current;
    if (node) anchorRef.current = { prevHeight: node.scrollHeight, prevTop: node.scrollTop };
    setWindowStart(messageCount - MESSAGE_WINDOW_CAP);
  }, [messageCount, props.projectId, scroll, setWindowStart, visibleFrom]);
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const node = scroll.scrollRef.current;
    if (!anchor || !node) return;
    anchorRef.current = null;
    const removed = anchor.prevHeight - node.scrollHeight;
    if (removed > 0) node.scrollTop = Math.max(0, anchor.prevTop - removed);
  });
  return {
    props,
    t,
    agent,
    externalProposal,
    composer,
    scroll,
    actions,
    references,
    visibleFrom,
    visibleMessages: agent.messages.slice(visibleFrom),
    ...run,
    changeLogSlot,
  };
}
