import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import type { DisplayMessage } from '../../agent/agent-session';
import type { AgentController } from '../../agent/useAgent';
import { resolveChatScrollTarget, type ChatScrollTarget } from './chatScrollNavigation';
import { selectChatMessageContents, shouldHandleChatTextSelection } from './chatTextSelection';

const CHAT_SCROLL_NAV_IDLE_MS = 900;
/** Scrolling out of this many px from the bottom means the user left the latest
 *  content, so streaming new replies should not yank the view back to bottom. */
const CHAT_AUTO_FOLLOW_MARGIN = 48;
const CHAT_SCROLL_SAVE_MS = 300;
interface MutableValue<T> { current: T }

function chatScrollKey(projectId: string): string {
  return `cc.chatScroll.${projectId}`;
}

function loadSavedChatScrollRatio(projectId: string): number | null {
  try {
    const raw = window.localStorage.getItem(chatScrollKey(projectId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ratio?: unknown };
    if (typeof parsed.ratio === 'number' && Number.isFinite(parsed.ratio)) {
      return Math.min(1, Math.max(0, parsed.ratio));
    }
  } catch { /* best effort */ }
  return null;
}

function saveChatScrollRatio(projectId: string, ratio: number): void {
  try {
    window.localStorage.setItem(
      chatScrollKey(projectId),
      JSON.stringify({ ratio, ts: Date.now() }),
    );
  } catch { /* best effort */ }
}

export interface ChatScrollController {
  scrollRef: MutableValue<HTMLDivElement | null>;
  /** React state mirror of the scroll element (for effects that must attach
   *  observers when the node mounts/unmounts, e.g. mobile pane toggles). */
  scrollNode: HTMLDivElement | null;
  setScrollNode: (node: HTMLDivElement | null) => void;
  target: ChatScrollTarget | null;
  onScroll: () => void;
  scrollTo: (target: ChatScrollTarget) => void;
  /** Finger/mouse is currently down on the chat: programmatic scrolling must
   *  not fight the user's drag (iOS cancels momentum on scrollTo mid-touch). */
  beginTouch: () => void;
  /** Pointer released: pin to the bottom once if the user was following it,
   *  then persist where the finger actually ended up. */
  endTouchPin: () => void;
  touchActiveRef: MutableValue<boolean>;
  /** A bottom-pin was deferred while touching (new content streamed in or the
   *  content grew) and should be applied when the finger lifts. */
  pendingPinRef: MutableValue<boolean>;
  /** Touch start position (scrollTop + remaining) for drag-up detection. */
  touchStartRef: MutableValue<{ top: number; remaining: number } | null>;
  onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void;
  hide: () => void;
  sampleRef: MutableValue<{ top: number; time: number }>;
  suppressUntilRef: MutableValue<number>;
  timerRef: MutableValue<number | null>;
  /** Whether the view should keep auto-following the newest reply. Disabled while
   *  the user scrolls away from the bottom, re-enabled once they return to it. */
  autoFollowRef: MutableValue<boolean>;
  /** Saved reading position (0..1 of the scrollable range) for this project,
   *  waiting to be applied once messages render. Null when nothing is saved. */
  pendingRestoreRef: MutableValue<number | null>;
}

export function useChatScrollController(projectId: string): ChatScrollController {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollNode, setScrollNodeState] = useState<HTMLDivElement | null>(null);
  const setScrollNode = useCallback((node: HTMLDivElement | null) => {
    scrollRef.current = node;
    setScrollNodeState(node);
  }, []);
  const [target, setTarget] = useState<ChatScrollTarget | null>(null);
  const sampleRef = useRef({ top: 0, time: 0 });
  const timerRef = useRef<number | null>(null);
  const suppressUntilRef = useRef(0);
  const autoFollowRef = useRef(true);
  const pendingRestoreRef = useRef<number | null>(null);
  const lastRatioRef = useRef<number | null>(null);
  const lastSaveRef = useRef(0);
  const touchActiveRef = useRef(false);
  const pendingPinRef = useRef(false);
  const touchStartRef = useRef<{ top: number; remaining: number } | null>(null);

  // Per-project reading position: load the saved ratio for the new project and
  // flush the outgoing project's latest ratio on switch/unmount/page hide, so
  // reopening a conversation returns to where the user left it instead of
  // always snapping to an arbitrary spot.
  useEffect(() => {
    pendingRestoreRef.current = loadSavedChatScrollRatio(projectId);
    autoFollowRef.current = true;
    sampleRef.current = { top: 0, time: 0 };
    lastRatioRef.current = null;
    lastSaveRef.current = 0;
    const flush = () => {
      if (lastRatioRef.current !== null) saveChatScrollRatio(projectId, lastRatioRef.current);
    };
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [projectId]);

  const hide = useCallback(() => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    setTarget(null);
  }, []);
  // Remember where the user is reading (ratio survives viewport changes),
  // throttled so scrolling itself never pays for a storage write each frame.
  const rememberPosition = useCallback((node: HTMLDivElement, force = false) => {
    const maxTop = node.scrollHeight - node.clientHeight;
    lastRatioRef.current = maxTop > 0 ? node.scrollTop / maxTop : 1;
    const now = performance.now();
    if (force || now - lastSaveRef.current >= CHAT_SCROLL_SAVE_MS) {
      lastSaveRef.current = now;
      saveChatScrollRatio(projectId, lastRatioRef.current);
    }
  }, [projectId]);
  const beginTouch = useCallback(() => {
    touchActiveRef.current = true;
    const node = scrollRef.current;
    touchStartRef.current = node
      ? { top: node.scrollTop, remaining: node.scrollHeight - node.clientHeight - node.scrollTop }
      : null;
  }, []);
  const endTouchPin = useCallback(() => {
    touchActiveRef.current = false;
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const node = scrollRef.current;
    if (!node) {
      pendingPinRef.current = false;
      return;
    }
    const remaining = node.scrollHeight - node.clientHeight - node.scrollTop;
    const atBottomNow = remaining <= CHAT_AUTO_FOLLOW_MARGIN;
    // The user dragged UP during this touch (scrollTop fell) — never pin over
    // that, even if content grew meanwhile and left a pin pending.
    const draggedUp = start !== null && node.scrollTop < start.top - CHAT_AUTO_FOLLOW_MARGIN;
    if (draggedUp) {
      autoFollowRef.current = false;
    } else if (atBottomNow) {
      autoFollowRef.current = true;
    }
    if (autoFollowRef.current && !draggedUp && (atBottomNow || pendingPinRef.current)) {
      suppressUntilRef.current = performance.now() + 120;
      node.scrollTop = node.scrollHeight;
    }
    pendingPinRef.current = false;
    // iOS fires few scroll events during a touch drag — persist where the
    // finger actually ended up instead of the last throttled sample.
    rememberPosition(node, true);
  }, [rememberPosition]);
  const onScroll = useCallback(() => {
    const node = scrollRef.current;
    if (!node) return;
    const current = { top: node.scrollTop, time: performance.now() };
    const next = resolveChatScrollTarget({
      previous: sampleRef.current, current, scrollHeight: node.scrollHeight,
      clientHeight: node.clientHeight, suppressUntil: suppressUntilRef.current,
    });
    sampleRef.current = current;
    // Re-evaluate whether the user is still viewing the newest content: if they
    // have scrolled up past the bottom margin (e.g. to read history while the
    // agent streams), stop auto-following so new replies don't yank the view back.
    const remainingBottom = node.scrollHeight - node.clientHeight - node.scrollTop;
    if (autoFollowRef.current && remainingBottom > CHAT_AUTO_FOLLOW_MARGIN) {
      autoFollowRef.current = false;
    } else if (!autoFollowRef.current && remainingBottom <= CHAT_AUTO_FOLLOW_MARGIN) {
      autoFollowRef.current = true;
    }
    rememberPosition(node);
    if (!next) return;
    setTarget(next);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setTarget(null);
    }, CHAT_SCROLL_NAV_IDLE_MS);
  }, [rememberPosition]);
  const scrollTo = useCallback((next: ChatScrollTarget) => {
    const node = scrollRef.current;
    if (!node) return;
    suppressUntilRef.current = performance.now() + 1200;
    if (next === 'bottom') autoFollowRef.current = true;
    hide();
    node.scrollTo({ top: next === 'top' ? 0 : node.scrollHeight, behavior: 'smooth' });
  }, [hide]);
  const onKeyDown = useCallback((event: ReactKeyboardEvent<HTMLElement>) => {
    if (!(event.target instanceof HTMLElement)) return;
    if (!shouldHandleChatTextSelection(event, event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    selectChatMessageContents(scrollRef.current);
  }, []);
  return {
    scrollRef,
    scrollNode,
    setScrollNode,
    target,
    onScroll,
    scrollTo,
    beginTouch,
    endTouchPin,
    touchActiveRef,
    pendingPinRef,
    touchStartRef,
    onKeyDown,
    hide,
    sampleRef,
    suppressUntilRef,
    timerRef,
    autoFollowRef,
    pendingRestoreRef,
  };
}

export function useChatAutoScroll(
  scroll: ChatScrollController,
  messages: DisplayMessage[],
  running: boolean,
  proposal: AgentController['proposal'],
): void {
  const {
    scrollRef,
    scrollNode,
    suppressUntilRef,
    hide,
    sampleRef,
    timerRef,
    autoFollowRef,
    pendingRestoreRef,
    touchActiveRef,
    pendingPinRef,
    touchStartRef,
  } = scroll;
  // visualViewport resize handler (keyboard, address bar) — re-pin if following bottom
  const vvResizeRef = useRef<() => void>(null);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const vv = window.visualViewport;
    if (!vv) return;
    const handler = () => {
      const node = scrollNode;
      if (!node) return;
      if (pendingRestoreRef.current !== null) return;
      // If finger is down: only defer pin if user dragged UP away from bottom.
      // Holding at bottom to stop iOS momentum scroll should NOT block pinning.
      if (touchActiveRef.current) {
        // Use touchStartRef.remaining (position WHEN finger went down) to decide
        // if user was at bottom. Growth after that must not disqualify them.
        const wasAtBottom = touchStartRef.current !== null && touchStartRef.current.remaining <= CHAT_AUTO_FOLLOW_MARGIN;
        const draggedUp = touchStartRef.current !== null && node.scrollTop < touchStartRef.current.top - CHAT_AUTO_FOLLOW_MARGIN;
        if (wasAtBottom && !draggedUp && autoFollowRef.current) {
          // User was at bottom when they touched — pin immediately, don't defer.
          node.scrollTop = node.scrollHeight;
        } else if (autoFollowRef.current) {
          pendingPinRef.current = true;
        }
        return;
      }
      if (!autoFollowRef.current) return;
      const remaining = node.scrollHeight - node.clientHeight - node.scrollTop;
      if (remaining > 0) node.scrollTop = node.scrollHeight;
    };
    vvResizeRef.current = handler;
    vv.addEventListener('resize', handler);
    vv.addEventListener('scroll', handler);
    return () => {
      vv.removeEventListener('resize', handler);
      vv.removeEventListener('scroll', handler);
    };
  }, [scrollNode, autoFollowRef, pendingRestoreRef, touchActiveRef, pendingPinRef, touchStartRef]);
  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    // First render with content for this project: return to the saved reading
    // position (if any) instead of the bottom, and only resume auto-following
    // when that saved spot is (still) the newest content.
    if (pendingRestoreRef.current !== null && messages.length > 0) {
      const ratio = pendingRestoreRef.current;
      pendingRestoreRef.current = null;
      suppressUntilRef.current = performance.now() + 120;
      hide();
      const maxTop = Math.max(0, node.scrollHeight - node.clientHeight);
      node.scrollTop = ratio * maxTop;
      const remainingBottom = node.scrollHeight - node.clientHeight - node.scrollTop;
      autoFollowRef.current = remainingBottom <= CHAT_AUTO_FOLLOW_MARGIN;
      const frame = requestAnimationFrame(() => {
        sampleRef.current = { top: node.scrollTop, time: performance.now() };
      });
      return () => cancelAnimationFrame(frame);
    }
    // Only keep following the newest reply if the user hasn't scrolled up to read
    // history. If they have (autoFollowRef === false), leave the view where it is.
    if (!autoFollowRef.current) return;
    // Never yank the view while the user's finger is down mid-drag (iOS cancels
    // momentum scrolling on a programmatic scrollTo) — defer the pin to the
    // moment they lift it (endTouchPin).
    if (touchActiveRef.current) {
      pendingPinRef.current = true;
      return;
    }
    suppressUntilRef.current = performance.now() + 120;
    hide();
    node.scrollTo({ top: node.scrollHeight });
    const frame = requestAnimationFrame(() => {
      sampleRef.current = { top: node.scrollTop, time: performance.now() };
    });
    return () => cancelAnimationFrame(frame);
  }, [hide, messages, proposal, running, sampleRef, scrollRef, suppressUntilRef, autoFollowRef, pendingRestoreRef, touchActiveRef, pendingPinRef]);
  // Bottom pin against pure layout growth. When an existing message grows
  // (a late-loading image, a run card expanding, markdown reflowing) no React
  // state changes, so the effect above never runs — and on iOS Safari, which
  // has no scroll anchoring, scrollTop stays pixel-fixed and the user at the
  // bottom is suddenly stranded above the newest content ("it jumped up").
  // Watch every direct child's size plus the container's own height (keyboard
  // / toolbar changes) and re-pin instantly whenever the layout moved while
  // the user was following the bottom.
  useEffect(() => {
    const node = scrollNode;
    if (!node) return;
    const pinIfFollowing = () => {
      if (node.clientHeight === 0) return; // hidden pane — sizes are meaningless
      if (pendingRestoreRef.current !== null) return; // restore will place the view
      // If finger is down: only defer pin if user dragged UP away from bottom.
      // Holding at bottom to stop iOS momentum scroll should NOT block pinning.
      if (touchActiveRef.current) {
        // Use touchStartRef.remaining (position WHEN finger went down) to decide
        // if user was at bottom. Growth after that must not disqualify them.
        const wasAtBottom = touchStartRef.current !== null && touchStartRef.current.remaining <= CHAT_AUTO_FOLLOW_MARGIN;
        const draggedUp = touchStartRef.current !== null && node.scrollTop < touchStartRef.current.top - CHAT_AUTO_FOLLOW_MARGIN;
        if (wasAtBottom && !draggedUp && autoFollowRef.current) {
          // User was at bottom when they touched — pin immediately, don't defer.
          node.scrollTop = node.scrollHeight;
        } else if (autoFollowRef.current) {
          pendingPinRef.current = true;
        }
        return;
      }
      if (!autoFollowRef.current) return;
      const remaining = node.scrollHeight - node.clientHeight - node.scrollTop;
      if (remaining > 0) node.scrollTop = node.scrollHeight;
    };
    const observer = new ResizeObserver(pinIfFollowing);
    // border-box, not the default content-box: growth via padding/border must
    // also re-pin (content-box alone misses padding-only growth entirely).
    observer.observe(node, { box: 'border-box' });
    const watched = new Set<Element>();
    const watchChildren = () => {
      for (const child of Array.from(node.children)) {
        if (!watched.has(child)) {
          watched.add(child);
          observer.observe(child, { box: 'border-box' });
        }
      }
    };
    watchChildren();
    const mutation = new MutationObserver(watchChildren);
    mutation.observe(node, { childList: true });
    return () => {
      observer.disconnect();
      mutation.disconnect();
    };
  }, [scrollNode, autoFollowRef, pendingRestoreRef, touchActiveRef, pendingPinRef]);
  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, [timerRef]);
}
