import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { getBaoStudioToken, subscribeBaoStudioToken } from '../baoStudioSession';
import { clearCreationLog, loadCreationLog, type CreationLogEntry } from '../export/creationLog';

const API = 'https://montage.baobaooo.com';
// Same-origin proxy on edit.baobaooo.com (bao-edit-auth-proxy) that calls
// Backlot with the server-side vaulted Bao Studio token. Used when this
// browser has no bao_studio_token (standalone entry, localStorage cleared)
// so results still show in every project.
const PROXY_API = '/__montage';
const PROXY_SESSION_KEY = '__proxy__';

// Module-level output cache: survives panel unmount (desktop overlay close /
// mobile pane switch) and is shared by both panel instances, so a finished
// video is downloaded once and then shows instantly on every later click.
interface CachedOutput { url: string; blob: Blob; token: string }
const outputCache = new Map<string, CachedOutput>();
const inflightOutputs = new Map<string, Promise<CachedOutput>>();
const failedPrefetchAt = new Map<string, number>();
const MAX_CACHED_OUTPUTS = 6;

function evictOldestOutput(keepKey: string): void {
  for (const [key, entry] of outputCache) {
    if (outputCache.size <= MAX_CACHED_OUTPUTS) break;
    if (key === keepKey) continue;
    URL.revokeObjectURL(entry.url);
    outputCache.delete(key);
  }
}

async function fetchJobOutput(jobId: string, sessionKey: string): Promise<CachedOutput> {
  const key = `${sessionKey}:${jobId}`;
  const cached = outputCache.get(key);
  if (cached) return cached;
  const pending = inflightOutputs.get(key);
  if (pending) return pending;
  const promise = (async (): Promise<CachedOutput> => {
    const viaProxy = sessionKey === PROXY_SESSION_KEY;
    const r = await fetch(viaProxy ? `${PROXY_API}/api/jobs/${encodeURIComponent(jobId)}/output` : `${API}/api/jobs/${encodeURIComponent(jobId)}/output`, {
      headers: viaProxy ? {} : { Authorization: `Bearer ${sessionKey}` },
      credentials: viaProxy ? 'same-origin' : 'include',
    });
    if (!r.ok) throw new Error('Video chưa sẵn sàng');
    const blob = await r.blob();
    const entry: CachedOutput = { url: URL.createObjectURL(blob), blob, token: sessionKey };
    outputCache.delete(key);
    outputCache.set(key, entry);
    evictOldestOutput(key);
    return entry;
  })().finally(() => inflightOutputs.delete(key));
  inflightOutputs.set(key, promise);
  return promise;
}

function cachedJobOutput(jobId: string, sessionKey: string): CachedOutput | undefined {
  const key = `${sessionKey}:${jobId}`;
  const entry = outputCache.get(key);
  if (entry) { outputCache.delete(key); outputCache.set(key, entry); } // LRU touch
  return entry;
}

interface MontageJob {
  id: string;
  status: string;
  stage?: string;
  progress?: number;
  message?: string;
  error?: string | null;
  result_project?: string | null;
  attempts?: number;
  created?: string | number;
  updated?: string | number;
  duration_seconds?: number | null;
  // Creation-log fields attached by Backlot /api/jobs enrichment.
  elapsed_seconds?: number | null;
  finished_at?: string | number | null;
  cost_usd?: number | null;
  cost_source?: string | null;
  settings?: {
    pipeline?: string;
    job_type?: string;
    provider?: string;
    processing_mode?: string;
    model_type?: string;
    openai_usage?: {
      model?: string;
      input_tokens?: number;
      cached_input_tokens?: number;
      output_tokens?: number;
      cost_usd?: number;
    };
    options?: {
      prompt?: string;
      model_type?: string;
      editor_project_id?: string;
      openrouter_model?: string;
      workflow_mode?: string;
      duration_seconds?: number;
      visual_style?: string;
      files?: Array<{ name?: string; size?: number; type?: string }>;
    };
  };
}

const STATUS_LABEL: Record<string, string> = {
  queued: 'Đang chờ',
  running: 'Đang chạy',
  awaiting_review: 'Chờ duyệt',
  completed: 'Hoàn thành',
  failed: 'Thất bại',
  cancelled: 'Đã huỷ',
};

const STATUS_COLOR: Record<string, string> = {
  queued: '#fbbf24',
  running: '#38bdf8',
  awaiting_review: '#f59e0b',
  completed: '#34d399',
  failed: '#f87171',
  cancelled: '#94a3b8',
};

const ACTIVE_STATUSES = new Set(['queued', 'running']);

const btn: CSSProperties = {
  padding: '6px 10px', borderRadius: 6, border: '1px solid #334155', background: '#1e293b',
  color: '#dbeafe', fontSize: 12, fontWeight: 600, cursor: 'pointer',
};
const btnPrimary: CSSProperties = { ...btn, background: '#2563eb', borderColor: '#2563eb', color: '#fff' };
const btnDanger: CSSProperties = { ...btn, color: '#fca5a5' };

function jobName(job: MontageJob): string {
  return job.settings?.pipeline || job.settings?.options?.model_type || job.settings?.job_type || 'Tạo video trực tiếp';
}

function jobPrompt(job: MontageJob): string {
  return (job.settings?.options?.prompt || '').trim();
}

function fmtTime(value?: string | number): string {
  if (value == null || value === '') return '';
  // Backlot stores created/updated as epoch SECONDS (number). Passing that
  // straight to Date() reads it as milliseconds -> Jan 1970. Scale seconds up.
  let ms: number;
  if (typeof value === 'number') {
    ms = value < 1e11 ? value * 1000 : value;
  } else {
    ms = new Date(value).getTime();
    if (Number.isNaN(ms)) {
      const n = Number(value);
      if (!Number.isNaN(n)) ms = n < 1e11 ? n * 1000 : n;
    }
  }
  if (Number.isNaN(ms) || ms <= 0) return typeof value === 'string' ? value : '';
  return new Date(ms).toLocaleString('vi-VN');
}

function fmtDuration(seconds?: number | null): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

function fmtElapsedVerbal(seconds?: number | null): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const parts: string[] = [];
  if (h > 0) parts.push(`${h} giờ`);
  if (m > 0) parts.push(`${m} phút`);
  if (s > 0 || parts.length === 0) parts.push(`${s} giây`);
  return parts.join(' ');
}

function fmtElapsedMs(ms?: number | null): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '';
  return fmtElapsedVerbal(ms / 1000);
}

function toEpochSeconds(value?: string | number): number | null {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return value < 1e11 ? value : value / 1000;
  const ms = new Date(value).getTime();
  if (!Number.isNaN(ms)) return ms / 1000;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? (n < 1e11 ? n : n / 1000) : null;
}

function jobModel(job: MontageJob): string {
  return job.settings?.options?.openrouter_model
    || job.settings?.options?.model_type
    || job.settings?.model_type
    || job.settings?.openai_usage?.model
    || '';
}

function isFreeModel(job: MontageJob): boolean {
  const model = jobModel(job);
  return model === 'openrouter/free' || model.endsWith(':free');
}

function fmtCostUsd(cost: number): string {
  // VND figure is an approximate conversion at a reference rate, labelled ≈.
  return `$${cost.toFixed(4)} ≈ ${Math.round(cost * 26000).toLocaleString('vi-VN')}₫`;
}

function jobCostText(job: MontageJob): string {
  if (typeof job.cost_usd === 'number') return `${fmtCostUsd(job.cost_usd)} (đã ghi nhận)`;
  if (isFreeModel(job)) return '0₫ — model free, không tốn phí API';
  return 'Chưa ghi nhận chi phí';
}

function jobCostShort(job: MontageJob): string {
  if (typeof job.cost_usd === 'number') return ` · 💲${job.cost_usd.toFixed(4)}`;
  if (isFreeModel(job)) return ' · 0₫ free';
  return '';
}

function jobElapsedShort(job: MontageJob): string {
  if (job.elapsed_seconds) return fmtDuration(job.elapsed_seconds);
  // Still-running job: show how long it has been going so far.
  const createdSec = toEpochSeconds(job.created);
  if (createdSec && ACTIVE_STATUSES.has(job.status)) {
    return fmtDuration(Math.max(0, Date.now() / 1000 - createdSec));
  }
  return '';
}

function fmtBytes(bytes?: number | null): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 'B';
  for (const next of units) { value /= 1024; unit = next; if (value < 1024) break; }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${unit}`;
}

export function ResultsPanel({ active, onClose, onAddVideoFileToTimeline, projectId }: {
  active?: boolean;
  onClose?: () => void;
  onAddVideoFileToTimeline: (file: File) => Promise<void>;
  projectId?: string;
}) {
  const token = useSyncExternalStore(subscribeBaoStudioToken, getBaoStudioToken, () => '');
  // Without a browser token we go through the edit proxy, which attaches
  // the vaulted server-side token for the logged-in editor session.
  const sessionKey = token || PROXY_SESSION_KEY;
  const [jobs, setJobs] = useState<MontageJob[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoError, setVideoError] = useState('');
  const [videoFromCache, setVideoFromCache] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [authNeeded, setAuthNeeded] = useState(false);
  // Editor-export creation log (persisted per project by subscribeExportCreationLog).
  const [recentStyledVideos, setRecentStyledVideos] = useState<Array<{ path: string; createdAt: number; sizeBytes: number }>>([]);
  useEffect(() => {
    if (active === false) return;
    let cancelled = false;
    fetch('/generate/video-local').then(r => r.ok ? r.json() : null).then(data => {
      if (!cancelled && data?.ok && Array.isArray(data.videos)) setRecentStyledVideos(data.videos);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [active, projectId]);
  const [exportLog, setExportLog] = useState<CreationLogEntry[]>(() => (projectId ? loadCreationLog(projectId) : []));
  useEffect(() => {
    if (projectId) setExportLog(loadCreationLog(projectId));
  }, [projectId, active]);
  const jobsRef = useRef<MontageJob[]>([]);
  jobsRef.current = jobs;

  const montageFetch = useCallback((path: string, init?: RequestInit): Promise<Response> => {
    if (token) {
      return fetch(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init?.headers || {}) } });
    }
    return fetch(`${PROXY_API}${path}`, { ...init, credentials: 'same-origin' });
  }, [token]);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const r = await montageFetch('/api/jobs');
      if (!r.ok) {
        if (r.status === 401) setAuthNeeded(true);
        throw new Error(`Tải danh sách job thất bại (HTTP ${r.status})`);
      }
      const data = await r.json() as MontageJob[];
      const list = Array.isArray(data) ? data : [];
      setJobs(list);
      if (projectId) setExportLog(loadCreationLog(projectId));
      setError('');
      setAuthNeeded(false);
      setSelectedId((prev) => {
        if (prev && list.some((j) => j.id === prev)) return prev;
        const inProject = projectId ? list.filter((j) => j.settings?.options?.editor_project_id === projectId) : [];
        const firstDoneHere = inProject.find((j) => j.status === 'completed' && j.settings?.pipeline);
        const firstDone = list.find((j) => j.status === 'completed' && j.settings?.pipeline);
        const firstAny = list[0];
        return firstDoneHere?.id || firstDone?.id || firstAny?.id || '';
      });
    } catch (e) {
      if (!silent) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [montageFetch, projectId]);

  useEffect(() => {
    if (active === false) return;
    void load();
    const timer = setInterval(() => {
      if (jobsRef.current.some((j) => ACTIVE_STATUSES.has(j.status) || j.status === 'awaiting_review')) {
        void load(true);
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [active, load]);

  const selected = jobs.find((j) => j.id === selectedId) || null;
  const selectedStatus = selected?.status || '';
  const selectedJobId = selected?.id || '';

  useEffect(() => {
    setNote('');
    if (!selectedJobId || selectedStatus !== 'completed') {
      setVideoUrl(''); setVideoError(''); setVideoFromCache(false);
      return;
    }
    const cached = cachedJobOutput(selectedJobId, sessionKey);
    if (cached) { // already preloaded: show instantly, no re-download on click
      setVideoUrl(cached.url); setVideoError(''); setVideoFromCache(true);
      return;
    }
    setVideoUrl('');
    setVideoError('');
    setVideoFromCache(false);
    let cancelled = false;
    fetchJobOutput(selectedJobId, sessionKey)
      .then((entry) => { if (!cancelled) { setVideoUrl(entry.url); setVideoError(''); } })
      .catch((e) => { if (!cancelled) setVideoError(e instanceof Error ? e.message : String(e)); });
    return () => { cancelled = true; };
  }, [sessionKey, selectedJobId, selectedStatus]);

  // Preload finished videos in the background as soon as the job list lands,
  // so clicking a completed job shows the video immediately instead of
  // downloading the whole MP4 on every click. Sequential, max 6 videos;
  // a failed prefetch retries after 60s instead of hammering the API.
  useEffect(() => {
    const now = Date.now();
    const pending = jobs.filter((j) => j.status === 'completed' && j.settings?.pipeline
      && !cachedJobOutput(j.id, sessionKey)
      && !inflightOutputs.has(`${sessionKey}:${j.id}`)
      && now - (failedPrefetchAt.get(j.id) || 0) > 60000).slice(0, MAX_CACHED_OUTPUTS);
    if (!pending.length) return;
    let cancelled = false;
    (async () => {
      for (const item of pending) {
        if (cancelled) break;
        try { await fetchJobOutput(item.id, sessionKey); failedPrefetchAt.delete(item.id); }
        catch { failedPrefetchAt.set(item.id, Date.now()); }
      }
    })();
    return () => { cancelled = true; };
  }, [sessionKey, jobs]);

  const reviewJob = async (job: MontageJob, action: 'approve' | 'cancel') => {
    setBusyId(job.id);
    setError('');
    try {
      const r = await montageFetch(`/api/jobs/${encodeURIComponent(job.id)}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.detail || `Thao tác thất bại (HTTP ${r.status})`);
      setNote(action === 'approve' ? `Đã duyệt job ${jobName(job)} — pipeline sẽ chạy tiếp.` : `Đã huỷ job ${jobName(job)}.`);
      await load(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId('');
    }
  };

  const addToTimeline = async (job: MontageJob) => {
    setBusyId(job.id);
    setError('');
    setNote('');
    try {
      let blob: Blob;
      try {
        blob = (cachedJobOutput(job.id, sessionKey) || await fetchJobOutput(job.id, sessionKey)).blob;
      } catch {
        throw new Error('Chưa có video để đưa vào Timeline');
      }
      const file = new File([blob], `montage-${job.id.slice(0, 8)}.mp4`, { type: blob.type || 'video/mp4' });
      await onAddVideoFileToTimeline(file);
      setNote(`Đã đưa video "${jobName(job)}" vào Timeline tại vị trí playhead.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId('');
    }
  };

  const prompt = selected ? jobPrompt(selected) : '';
  // Full creation-log detail for the selected job (cost / times / spec).
  const knownCostJobs = jobs.filter((j) => typeof j.cost_usd === 'number');
  const knownCostTotal = knownCostJobs.reduce((sum, j) => sum + (j.cost_usd as number), 0);
  const selectedLogRows: Array<[string, string]> = (() => {
    if (!selected) return [];
    const opts = selected.settings?.options || {};
    const usage = selected.settings?.openai_usage;
    const finishedAt = selected.finished_at ?? (['completed', 'failed', 'cancelled'].includes(selected.status) ? selected.updated : undefined);
    const elapsedVerbal = fmtElapsedVerbal(selected.elapsed_seconds)
      || (ACTIVE_STATUSES.has(selected.status) && toEpochSeconds(selected.created)
        ? `${fmtElapsedVerbal(Math.max(0, Date.now() / 1000 - (toEpochSeconds(selected.created) as number)))} (đang chạy)`
        : '');
    const rows: Array<[string, string]> = [
      ['Mã job', selected.id.slice(0, 8)],
      ['Pipeline', jobName(selected)],
      ['Trạng thái', `${STATUS_LABEL[selected.status] || selected.status}${selected.attempts ? ` · chạy lần ${selected.attempts}` : ''}`],
      ['Bắt đầu tạo', fmtTime(selected.created)],
      ['Kết thúc', fmtTime(finishedAt)],
      ['Thời gian tạo', elapsedVerbal],
      ['Chi phí', jobCostText(selected)],
      ['Model AI', jobModel(selected)],
      ['Nguồn xử lý', [selected.settings?.provider, selected.settings?.processing_mode].filter(Boolean).join(' · ')],
      ['Chế độ workflow', opts.workflow_mode || ''],
      ['Thời lượng yêu cầu', opts.duration_seconds ? `${opts.duration_seconds} giây` : ''],
      ['Thời lượng video', selected.duration_seconds ? fmtDuration(selected.duration_seconds) : ''],
      ['Chặng cuối', selected.stage ? `${selected.stage}${selected.progress != null ? ` · ${selected.progress}%` : ''}` : ''],
      ['File đính kèm', (opts.files || []).map((f) => f.name).filter(Boolean).join(', ')],
      ['Token đã dùng', usage ? `vào ${usage.input_tokens ?? 0} · cache ${usage.cached_input_tokens ?? 0} · ra ${usage.output_tokens ?? 0}` : ''],
    ];
    return rows.filter(([, value]) => value !== '');
  })();
  const projectJobs = projectId ? jobs.filter((j) => j.settings?.options?.editor_project_id === projectId) : [];
  const otherJobs = projectJobs.length ? jobs.filter((j) => j.settings?.options?.editor_project_id !== projectId) : jobs;

  const renderJobButton = (job: MontageJob) => {
    const isSelected = job.id === selectedId;
    const jobPromptText = jobPrompt(job);
    return (
      <button
        key={job.id}
        type="button"
        onClick={() => setSelectedId(job.id)}
        style={{
          textAlign: 'left', padding: '8px 10px', borderRadius: 8, cursor: 'pointer', display: 'grid', gap: 3,
          border: `1px solid ${isSelected ? 'var(--cc-accent)' : 'var(--cc-border)'}`,
          background: isSelected ? 'var(--cc-panel-alt)' : 'transparent', color: 'var(--cc-text)', font: 'inherit',
        }}
      >
        <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <b style={{ fontSize: 12 }}>{jobName(job)}</b>
          <span style={{ color: STATUS_COLOR[job.status] || 'var(--cc-text-muted)', fontSize: 12, fontWeight: 700 }}>
            {STATUS_LABEL[job.status] || job.status}
          </span>
        </span>
        {jobPromptText && <span style={{ fontSize: 12, color: 'var(--cc-text-muted)' }}>{jobPromptText.length > 90 ? `${jobPromptText.slice(0, 90)}…` : jobPromptText}</span>}
        <span style={{ fontSize: 11, color: 'var(--cc-text-muted)' }}>
          {job.stage ? `Chặng ${job.stage}` : ''}{job.created ? ` · ${fmtTime(job.created)}` : ''}{job.duration_seconds ? ` · ⏱ ${fmtDuration(job.duration_seconds)}` : ''}{jobElapsedShort(job) ? ` · tạo trong ${jobElapsedShort(job)}` : ''}{jobCostShort(job)}
        </span>
        {job.status === 'failed' && job.error && <span style={{ fontSize: 12, color: '#f87171' }}>{job.error}</span>}
      </button>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%', minHeight: 0, flex: 1, background: 'var(--cc-panel)', color: 'var(--cc-text)', fontSize: 13 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '10px 12px', borderBottom: '1px solid var(--cc-border)' }}>
        <b style={{ fontSize: 13 }}>Kết quả OpenMontage</b>
        <span style={{ display: 'flex', gap: 6 }}>
          <button type="button" style={btn} disabled={loading} onClick={() => void load()}>↻ Làm mới</button>
          {onClose && <button type="button" style={btn} onClick={onClose}>Đóng ✕</button>}
        </span>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 12, display: 'grid', alignContent: 'start', gap: 10 }}>
        {authNeeded && (
          <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, color: '#fbbf24' }}>
            Phiên Bao Studio chưa được kết nối cho editor này. Đăng nhập một lần là kết quả hiện sẵn trong mọi dự án.
            <a href="/?bao_login=1" style={{ ...btnPrimary, textDecoration: 'none' }}>Đăng nhập Bao Studio</a>
          </span>
        )}
        {error && <span style={{ color: '#f87171' }}>{error}</span>}
        {note && <span style={{ color: '#34d399' }}>{note}</span>}

        {selected && (
          <section style={{ display: 'grid', gap: 8, padding: 10, border: '1px solid var(--cc-border)', borderRadius: 10, background: 'var(--cc-panel-alt)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <b>{jobName(selected)}</b>
              <span style={{ color: STATUS_COLOR[selected.status] || '#dbeafe', fontWeight: 700, fontSize: 12 }}>
                {STATUS_LABEL[selected.status] || selected.status}
              </span>
            </div>
            {prompt && <span style={{ color: 'var(--cc-text-muted)' }}>{prompt.length > 140 ? `${prompt.slice(0, 140)}…` : prompt}</span>}
            {(selected.stage || ACTIVE_STATUSES.has(selected.status)) && (
              <span style={{ color: 'var(--cc-text-muted)' }}>
                Chặng: {selected.stage || '—'}{selected.progress != null ? ` · ${selected.progress}%` : ''}
              </span>
            )}
            {selected.duration_seconds ? (
              <span style={{ color: 'var(--cc-text-muted)' }}>⏱ Thời lượng video: {fmtDuration(selected.duration_seconds)}{selected.created ? ` · Tạo lúc ${fmtTime(selected.created)}` : ''}</span>
            ) : selected.created ? (
              <span style={{ color: 'var(--cc-text-muted)' }}>Tạo lúc {fmtTime(selected.created)}</span>
            ) : null}
            {ACTIVE_STATUSES.has(selected.status) && selected.progress != null && (
              <div style={{ height: 6, borderRadius: 3, background: '#1e293b', overflow: 'hidden' }}>
                <div style={{ width: `${Math.max(0, Math.min(100, selected.progress))}%`, height: '100%', background: '#38bdf8' }} />
              </div>
            )}
            {selected.message && <span>{selected.message}</span>}
            {selected.error && <span style={{ color: '#f87171' }}>{selected.error}</span>}

            {selected.status === 'completed' && (
              videoUrl
                ? <><video controls preload="auto" src={videoUrl} style={{ width: '100%', borderRadius: 8, background: '#000', maxHeight: 320 }} />{videoFromCache && <span style={{ color: '#34d399', fontSize: 11 }}>⚡ Video đã tải sẵn — mở là xem ngay</span>}</>
                : <span style={{ color: 'var(--cc-text-muted)' }}>{videoError || 'Đang tải video…'}</span>
            )}

            <details open style={{ borderTop: '1px solid var(--cc-border)', paddingTop: 8 }}>
              <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: 12 }}>
                📋 Nhật ký tạo video
                {knownCostJobs.length > 0 && (
                  <span style={{ color: 'var(--cc-text-muted)', fontWeight: 400 }}>
                    {' '}· Tổng chi phí đã ghi nhận ({knownCostJobs.length} job): {fmtCostUsd(knownCostTotal)}
                  </span>
                )}
              </summary>
              <div style={{ display: 'grid', gap: 3, marginTop: 6 }}>
                {selectedLogRows.map(([label, value]) => (
                  <span key={label} style={{ fontSize: 12, color: 'var(--cc-text-muted)' }}>
                    <b style={{ color: 'var(--cc-text)' }}>{label}:</b> {value}
                  </span>
                ))}
              </div>
            </details>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {selected.status === 'completed' && (
                <>
                  <button type="button" style={{ ...btnPrimary, opacity: busyId === selected.id ? 0.6 : 1 }} disabled={busyId === selected.id} onClick={() => void addToTimeline(selected)}>
                    {busyId === selected.id ? 'Đang đưa vào Timeline…' : '＋ Đưa vào Timeline'}
                  </button>
                  {videoUrl && <a href={videoUrl} download={`montage-${selected.id.slice(0, 8)}.mp4`} style={{ ...btn, textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>Tải MP4</a>}
                </>
              )}
              {selected.status === 'awaiting_review' && (
                <button type="button" style={{ ...btnPrimary, opacity: busyId === selected.id ? 0.6 : 1 }} disabled={busyId === selected.id} onClick={() => void reviewJob(selected, 'approve')}>
                  Duyệt để chạy tiếp
                </button>
              )}
              {(ACTIVE_STATUSES.has(selected.status) || selected.status === 'awaiting_review') && (
                <button type="button" style={btnDanger} disabled={busyId === selected.id} onClick={() => void reviewJob(selected, 'cancel')}>Huỷ job</button>
              )}
            </div>
          </section>
        )}

        {recentStyledVideos.filter(v => !exportLog.some(e => e.targetPath === v.path)).length > 0 && (
          <section style={{ display: 'grid', gap: 8 }}>
            <b style={{ fontSize: 12 }}>🎬 Video 99 Style gần đây trên máy chủ</b>
            {recentStyledVideos.filter(v => !exportLog.some(e => e.targetPath === v.path)).map(video => (
              <div key={video.path} style={{ display: 'grid', gap: 5 }}>
                <span style={{ fontSize: 12 }}>99 Style.mp4 · {fmtTime(video.createdAt)}</span>
                <video aria-label="Xem video 99 Style" controls preload="metadata" src={video.path}
                  style={{ width: '100%', maxHeight: 320, borderRadius: 8, background: '#000' }} />
                <a href={video.path} download="99 Style.mp4" style={{ ...btn, width: 'fit-content', textDecoration: 'none' }}>Tải MP4</a>
              </div>
            ))}
          </section>
        )}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <b style={{ fontSize: 12 }}>🎬 Nhật ký xuất video bằng nút Xuất ({exportLog.length})</b>
          {exportLog.length > 0 && projectId && (
            <button
              type="button"
              style={{ ...btn, padding: '3px 8px', fontSize: 11 }}
              onClick={() => { clearCreationLog(projectId); setExportLog([]); }}
            >
              Xoá nhật ký
            </button>
          )}
        </div>
        {exportLog.length === 0 ? (
          <span style={{ color: 'var(--cc-text-muted)', fontSize: 12 }}>
            Chưa có lần xuất nào được ghi nhật ký trong dự án này. Mỗi lần bấm Xuất xong sẽ lưu chi phí, thời gian tạo và thông số xuất tại đây.
          </span>
        ) : exportLog.map((entry) => (
          <section key={entry.jobId} style={{ display: 'grid', gap: 3, padding: 10, border: '1px solid var(--cc-border)', borderRadius: 10 }}>
            <span style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <b style={{ fontSize: 12 }}>{entry.label}</b>
              <span style={{ color: entry.phase === 'completed' ? '#34d399' : entry.phase === 'failed' ? '#f87171' : '#94a3b8', fontSize: 12, fontWeight: 700 }}>
                {entry.phase === 'completed' ? 'Xuất xong' : entry.phase === 'failed' ? 'Thất bại' : 'Đã huỷ'}
              </span>
            </span>
            <span style={{ fontSize: 12, color: 'var(--cc-text-muted)' }}>
              Bắt đầu {fmtTime(entry.startedAt)} · Kết thúc {fmtTime(entry.finishedAt)} · Thời gian tạo {fmtElapsedMs(entry.elapsedMs)}
            </span>
            {entry.renderEngine === 'local-code' && entry.targetPath?.startsWith('/media/uploads/') && (
              <div style={{ display: 'grid', gap: 6, marginTop: 4 }}>
                <video
                  aria-label={`Xem video ${entry.label}`}
                  controls
                  preload="metadata"
                  src={entry.targetPath}
                  style={{ width: '100%', maxHeight: 320, borderRadius: 8, background: '#000' }}
                />
                <a href={entry.targetPath} download={entry.label} style={{ ...btn, width: 'fit-content', textDecoration: 'none' }}>Tải MP4</a>
              </div>
            )}
            {entry.detail && <span style={{ fontSize: 12, color: 'var(--cc-text-muted)' }}>Thông số xuất: {entry.detail}</span>}
            {(entry.engineLabel || entry.renderEngine) && (
              <span style={{ fontSize: 12, color: 'var(--cc-text-muted)' }}>
                Engine: {[entry.engineLabel, entry.renderEngine !== 'idle' ? entry.renderEngine : ''].filter(Boolean).join(' · ')}
              </span>
            )}
            {(entry.outputSize || entry.totalFrames) && (
              <span style={{ fontSize: 12, color: 'var(--cc-text-muted)' }}>
                {entry.outputSize ? `Dung lượng: ${fmtBytes(entry.outputSize)}` : ''}
                {entry.outputSize && entry.totalFrames ? ' · ' : ''}
                {entry.totalFrames ? `Khung hình: ${entry.processedFrames ?? '—'}/${entry.totalFrames}` : ''}
              </span>
            )}
            {entry.qaStatus && <span style={{ fontSize: 12, color: 'var(--cc-text-muted)' }}>Kiểm tra chất lượng (QA): {entry.qaStatus}</span>}
            <span style={{ fontSize: 12, color: 'var(--cc-text-muted)' }}>Chi phí: 0₫ — {entry.costNote}</span>
            {entry.progressDetail && <span style={{ fontSize: 12, color: 'var(--cc-text-muted)' }}>{entry.progressDetail}</span>}
            {entry.error && <span style={{ fontSize: 12, color: '#f87171' }}>{entry.error}</span>}
          </section>
        ))}

        {projectJobs.length > 0 ? (
          <>
            <b style={{ fontSize: 12 }}>Trong dự án này ({projectJobs.length})</b>
            {projectJobs.map(renderJobButton)}
            <b style={{ fontSize: 12 }}>Job khác của bạn ({otherJobs.length})</b>
          </>
        ) : (
          <b style={{ fontSize: 12 }}>Job của bạn ({jobs.length})</b>
        )}
        {loading && <span style={{ color: 'var(--cc-text-muted)' }}>Đang tải…</span>}
        {!loading && !authNeeded && jobs.length === 0 && (
          <span style={{ color: 'var(--cc-text-muted)' }}>Chưa có job nào. Tạo video bằng panel OpenMontage trong tab Media, kết quả sẽ hiện tại đây.</span>
        )}
        {projectJobs.length > 0 ? otherJobs.map(renderJobButton) : jobs.map(renderJobButton)}

        <span style={{ fontSize: 11, color: 'var(--cc-text-muted)' }}>
          Job bạn tạo từ panel OpenMontage (tab Media) sẽ xuất hiện tại đây và tự cập nhật khi đang chạy. Video hoàn thành xem được ngay và đưa thẳng vào Timeline.
        </span>
      </div>
    </div>
  );
}
