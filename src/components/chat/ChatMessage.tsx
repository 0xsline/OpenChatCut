import { mediaDisplayName, mediaReceiptLabel, publicToolArgs } from '../../../shared/listening';
import { useState } from 'react';
import { theme } from '../../theme';
import { Icon } from '../icons';
import { useT } from '../../i18n/locale';
import type { AgentRetry, DisplayMessage } from '../../agent/agent-session';
import { parseWidgets } from './widget-parse';
import { WidgetCard } from './WidgetCard';
import { Markdown } from './Markdown';

const GREEN = theme.success;

// Take the "most distinguishable" one from the tool parameters to make an in-line summary - sort by identification: first identify it specifically
// (query/itemId/name...), then generalize (action/target...). Make multiple calls with the same name identifiable at a glance and no longer look like repetitions.
const SUMMARY_KEYS = ['query', 'itemId', 'templateName', 'audioName', 'name', 'from', 'to', 'templateId', 'category', 'ratio', 'action', 'format', 'target', 'track', 'renderId'];
function toolArgSummary(args: unknown): string {
  if (!args || typeof args !== 'object') return '';
  const a = args as Record<string, unknown>;
  for (const k of SUMMARY_KEYS) {
    const v = a[k];
    if (v === undefined || v === null || v === '') continue;
    let s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (k === 'itemId' || k === 'templateId' || k === 'renderId') s = s.slice(0, 8); // uuid only takes the first 8
    if (s.length > 26) s = s.slice(0, 24) + '…';
    return s;
  }
  return '';
}

// Collapsed "Thinking Process" block — native thinking flow and inline <thinking> extractions go here
// (Both are folded into thinking blocks, folded by default).
function ThinkingBlock({ text }: { text: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <div style={{ marginBottom: 6 }}>
      <button onClick={() => setOpen((v) => !v)} title={open ? t('收起思考过程') : t('展开思考过程')}
        style={{ background: 'none', border: 'none', cursor: 'pointer', color: theme.textDim, fontSize: 11.5, padding: 0, display: 'flex', alignItems: 'center', gap: 4 }}>
        <span style={{ display: 'inline-flex', transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}>▸</span>
        {t('思考过程')}
      </button>
      {open && (
        <Markdown text={text} style={{ marginTop: 4, maxHeight: 180, overflowY: 'auto', padding: '6px 8px', fontFamily: 'Geist Mono, ui-monospace, SFMono-Regular, Menlo, monospace', fontStyle: 'italic', fontSize: 11.5, lineHeight: 1.55, color: theme.textDim, whiteSpace: 'pre-wrap', background: theme.panelAlt, border: `0.5px solid ${theme.border}`, borderRadius: 4 }} />
      )}
    </div>
  );
}

interface ChatMessageProps {
  msg: DisplayMessage;
  /** the actively-streaming assistant turn hides the copy button until done */
  streaming?: boolean;
  /** true while any agent run is in flight; disables the retry button */
  running?: boolean;
  /** A resend action for this user turn, shown below the user's message. */
  retry?: AgentRetry;
  onRetry?: ((retry: AgentRetry) => void) | null;
  /** After the user fills out the <widget> form card and submits it, the assembled answer text is returned.*/
  onWidgetSubmit?: (answer: string) => void;
  widgetSubmitted?: boolean;
  /** maxTurns pauses the card "continue"; only the last continue card can be clicked (the old card is read-only)*/
  onContinue?: (() => void) | null;
  /** Open settings, optionally on a specific vendor page (used by the missing-model-pack action button). */
  onOpenSettings?: ((route?: string) => void) | null;
  /** A run frozen because its browser-side write cannot be verified. */
  onRecheck?: (() => void) | null;
  onEndTask?: (() => void) | null;
}

function isMissingModelPacksResult(result: unknown): boolean {
  return !!result && typeof result === 'object' && (result as Record<string, unknown>).action === 'missing-model-packs';
}

function missingPacksSettingsRoute(result: unknown): string | undefined {
  if (!isMissingModelPacksResult(result)) return undefined;
  const route = (result as Record<string, unknown>).settingsRoute;
  return typeof route === 'string' ? route : undefined;
}

export function ChatMessage({ msg, streaming, running = false, retry, onRetry, onWidgetSubmit, widgetSubmitted, onContinue, onOpenSettings, onRecheck, onEndTask }: ChatMessageProps) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(msg.text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1400); }).catch(() => {});
  };

  if (msg.role === 'user') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', margin: '16px 0' }}>
        <div style={{ maxWidth: '86%', background: theme.hover, color: theme.text, borderRadius: 6, padding: '9px 14px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: 1.5 }}>{msg.text}</div>
        {retry && onRetry && (
          <button type="button" onClick={() => onRetry(retry)} title={t('重试请求')} disabled={running}
            style={{ marginTop: 5, border: 'none', background: 'transparent', color: theme.textDim, borderRadius: 6, padding: '3px 6px', fontSize: 12, cursor: running ? 'default' : 'pointer', opacity: running ? 0.4 : 1, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span aria-hidden="true">↻</span>{t('重试')}
          </button>
        )}
      </div>
    );
  }

  if (msg.role === 'tool') {
    const tool = msg.tool!;
    const r = tool.result as Record<string, unknown> | undefined;
    const ok = !r || !('error' in r);
    // Summary of key parameters: multiple calls of the tool with the same name (search_templates×7, normalize_loudness×8…)
    // Previously, only the tool name was printed, which looked like repetition; add the distinguishing parameters (query/itemId/category...) for easy identification at a glance.
    const name = mediaDisplayName(tool.name, tool.args);
    const args = publicToolArgs(tool.args);
    const media = name === 'listen_media';
    const summary = (media && mediaReceiptLabel(r)) || toolArgSummary(args);
    return (
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9, margin: '9px 0', color: theme.textDim, fontSize: 12.5 }}
        title={media ? JSON.stringify({ args, receipt: r }) : typeof args === 'object' ? JSON.stringify(args) : String(args)}>
        <span style={{ width: 7, height: 7, borderRadius: '50%', background: ok ? GREEN : theme.danger, flexShrink: 0, marginTop: 5 }} />
        {/* Tool name + summary + error in a wrappable block: minWidth:0 to allow it to shrink within the flex parent,
overflowWrap:anywhere breaks long tokens - long errors/summaries are wrapped in the panel, no longer cut off when a single line overflows.*/}
        <span style={{ minWidth: 0, overflowWrap: 'anywhere', lineHeight: 1.45 }}>
          <span style={{ fontFamily: 'Geist Mono, ui-monospace, SFMono-Regular, Menlo, monospace', letterSpacing: 0.2 }}>{name}</span>
          {summary && <span style={{ opacity: 0.8 }}> · {summary}</span>}
          {!ok && <span style={{ color: theme.danger }}>：{String(r!.error)}</span>}
          {!ok && onOpenSettings && isMissingModelPacksResult(r) && (
            <button type="button" onClick={() => onOpenSettings(missingPacksSettingsRoute(r))}
              style={{ marginLeft: 8, border: `0.5px solid ${theme.accent}`, background: 'transparent', color: theme.accent, borderRadius: 6, padding: '2px 10px', fontSize: 12, cursor: 'pointer' }}>
              {t('去设置安装')}
            </button>
          )}
        </span>
      </div>
    );
  }
  if (msg.role === 'error') {
    // A frozen run is not a failure banner: it is a paused task with two
    // explicit ways forward, and the text already names the operation.
    if (msg.reconcile || msg.paused) {
      return (
        <div style={{
          margin: '10px 0', padding: '10px 12px', border: `0.5px solid ${theme.danger}`,
          borderRadius: 4, background: theme.panelAlt, fontSize: 12.5, color: theme.text,
        }}>
          <div style={{ color: theme.danger, marginBottom: 8, overflowWrap: 'anywhere' }}>
            ⚠ {msg.text}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {onRecheck && !msg.paused && (
              <button type="button" onClick={onRecheck}
                style={{ border: `0.5px solid ${theme.accent}`, background: 'transparent', color: theme.accent, borderRadius: 6, padding: '4px 14px', fontSize: 12.5, cursor: 'pointer' }}>
                {t('重新核对')}
              </button>
            )}
            {onEndTask && (
              <button type="button" onClick={onEndTask}
                style={{ border: `0.5px solid ${theme.border}`, background: 'transparent', color: theme.textDim, borderRadius: 6, padding: '4px 14px', fontSize: 12.5, cursor: 'pointer' }}>
                {t('结束任务')}
              </button>
            )}
          </div>
        </div>
      );
    }
    return (
      <div style={{ color: theme.danger, fontSize: 12.5, margin: '8px 0', overflowWrap: 'anywhere' }}>
        ⚠ {msg.text}
      </div>
    );
  }

  // Quiet system line (which tool calls failed in a run that still completed).
  if (msg.role === 'note') {
    return (
      <div role="note" style={{ margin: '6px 0', fontSize: 12, color: theme.textDim, overflowWrap: 'anywhere' }}>
        {msg.text}
      </div>
    );
  }

  // maxTurns pause card ("continue?"): text = number of rounds executed
  if (msg.role === 'continue') {
    return (
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, margin: '10px 0', padding: '9px 12px',
        border: `0.5px solid ${theme.border}`, borderRadius: 4, background: theme.panelAlt, fontSize: 12.5, color: theme.textDim,
      }}>
        <span style={{ flex: 1 }}>{t('已连续执行 {n} 轮工具，先停一下确认方向。', { n: msg.text })}</span>
        {onContinue && (
          <button type="button" onClick={onContinue}
            style={{ border: `0.5px solid ${theme.accent}`, background: 'transparent', color: theme.accent, borderRadius: 6, padding: '4px 14px', fontSize: 12.5, cursor: 'pointer', flexShrink: 0 }}>
            {t('继续')}
          </button>
        )}
      </div>
    );
  }

  // The <widget> form block may be embedded in the assistant text and needs to be separated into paragraphs to render separately.
  // The plain text segment uses lightweight Markdown (**bold** / `code` / list / code block), and no longer spits out ** to the user as it is
  const segments = parseWidgets(msg.text);
  if (!segments.length && !msg.thinking?.trim()) return null;
  return (
    <div style={{ margin: '16px 0' }}>
      {!!msg.thinking?.trim() && <ThinkingBlock text={msg.thinking} />}
      {segments.map((seg, i) =>
        seg.type === 'widget' ? (
          <WidgetCard
            key={i}
            fields={seg.fields}
            title={seg.title}
            submitLabel={seg.submitLabel}
            messagePrefix={seg.messagePrefix}
            persistedSubmitted={widgetSubmitted}
            onSubmit={(answer) => onWidgetSubmit?.(answer)}
          />
        ) : (
          seg.text ? <Markdown key={i} text={seg.text} /> : null
        ),
      )}
      {!streaming && segments.some((segment) => segment.type === 'text' && !!segment.text.trim()) && (
        <div style={{ marginTop: 6, marginLeft: -5 }}>
          <button title={copied ? t('已复制') : t('复制文本')} onClick={copy}
            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 5, borderRadius: 6, lineHeight: 0, color: copied ? theme.text : theme.textDim, display: 'grid', placeItems: 'center' }}
            onMouseEnter={(e) => { e.currentTarget.style.background = theme.panelAlt; e.currentTarget.style.color = theme.text; }}
            onMouseLeave={(e) => { e.currentTarget.style.background = 'none'; e.currentTarget.style.color = copied ? theme.text : theme.textDim; }}>
            <Icon name="copy" size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
