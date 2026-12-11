import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { getBaoStudioToken, subscribeBaoStudioToken } from '../baoStudioSession';

const API = 'https://montage.baobaooo.com';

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

async function fetchJobOutput(jobId: string, token: string): Promise<CachedOutput> {
  const key = `${token}:${jobId}`;
  const cached = outputCache.get(key);
  if (cached) return cached;
  const pending = inflightOutputs.get(key);
  if (pending) return pending;
  const promise = (async (): Promise<CachedOutput> => {
    const r = await fetch(`${API}/api/jobs/${encodeURIComponent(jobId)}/output`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!r.ok) throw new Error('Video chưa sẵn sàng');
    const blob = await r.blob();
    const entry: CachedOutput = { url: URL.createObjectURL(blob), blob, token };
    outputCache.delete(key);
    outputCache.set(key, entry);
    evictOldestOutput(key);
    return entry;
  })().finally(() => inflightOutputs.delete(key));
  inflightOutputs.set(key, promise);
  return promise;
}

function cachedJobOutput(jobId: string, token: string): CachedOutput | undefined {
  const key = `${token}:${jobId}`;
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
  created?: string;
  updated?: string;
  settings?: {
    pipeline?: string;
    job_type?: string;
    options?: { prompt?: string; model_type?: string };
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

function fmtTime(value?: string): string {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString('vi-VN');
}

export function ResultsPanel({ active, onClose, onAddVideoFileToTimeline }: {
  active?: boolean;
  onClose?: () => void;
  onAddVideoFileToTimeline: (file: File) => Promise<void>;
}) {
  const token = useSyncExternalStore(subscribeBaoStudioToken, getBaoStudioToken, () => '');
  const [jobs, setJobs] = useState<MontageJob[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoError, setVideoError] = useState('');
  const [videoFromCache, setVideoFromCache] = useState(false);
  const [busyId, setBusyId] = useState('');
  const jobsRef = useRef<MontageJob[]>([]);
  jobsRef.current = jobs;

  const authHeaders = useCallback((): HeadersInit => (
    token ? { Authorization: `Bearer ${token}` } : {}
  ), [token]);

  const load = useCallback(async (silent = false) => {
    if (!token) return;
    if (!silent) setLoading(true);
    try {
      const r = await fetch(`${API}/api/jobs`, { headers: authHeaders() });
      if (!r.ok) throw new Error(`Tải danh sách job thất bại (HTTP ${r.status})`);
      const data = await r.json() as MontageJob[];
      setJobs(Array.isArray(data) ? data : []);
      setError('');
      setSelectedId((prev) => {
        if (prev && (Array.isArray(data) ? data : []).some((j) => j.id === prev)) return prev;
        const firstDone = (Array.isArray(data) ? data : []).find((j) => j.status === 'completed' && j.settings?.pipeline);
        const firstAny = (Array.isArray(data) ? data : [])[0];
        return firstDone?.id || firstAny?.id || '';
      });
    } catch (e) {
      if (!silent) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [token, authHeaders]);

  useEffect(() => {
    if (active === false || !token) return;
    void load();
    const timer = setInterval(() => {
      if (jobsRef.current.some((j) => ACTIVE_STATUSES.has(j.status) || j.status === 'awaiting_review')) {
        void load(true);
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [active, token, load]);

  const selected = jobs.find((j) => j.id === selectedId) || null;
  const selectedStatus = selected?.status || '';
  const selectedJobId = selected?.id || '';

  useEffect(() => {
    setNote('');
    if (!token || !selectedJobId || selectedStatus !== 'completed') {
      setVideoUrl(''); setVideoError(''); setVideoFromCache(false);
      return;
    }
    const cached = cachedJobOutput(selectedJobId, token);
    if (cached) { // already preloaded: show instantly, no re-download on click
      setVideoUrl(cached.url); setVideoError(''); setVideoFromCache(true);
      return;
    }
    setVideoUrl('');
    setVideoError('');
    setVideoFromCache(false);
    let cancelled = false;
    fetchJobOutput(selectedJobId, token)
      .then((entry) => { if (!cancelled) { setVideoUrl(entry.url); setVideoError(''); } })
      .catch((e) => { if (!cancelled) setVideoError(e instanceof Error ? e.message : String(e)); });
    return () => { cancelled = true; };
  }, [token, selectedJobId, selectedStatus]);

  // Preload finished videos in the background as soon as the job list lands,
  // so clicking a completed job shows the video immediately instead of
  // downloading the whole MP4 on every click. Sequential, max 6 videos;
  // a failed prefetch retries after 60s instead of hammering the API.
  useEffect(() => {
    if (!token || active === false) return;
    const now = Date.now();
    const pending = jobs.filter((j) => j.status === 'completed' && j.settings?.pipeline
      && !cachedJobOutput(j.id, token)
      && !inflightOutputs.has(`${token}:${j.id}`)
      && now - (failedPrefetchAt.get(j.id) || 0) > 60000).slice(0, MAX_CACHED_OUTPUTS);
    if (!pending.length) return;
    let cancelled = false;
    (async () => {
      for (const item of pending) {
        if (cancelled) break;
        try { await fetchJobOutput(item.id, token); failedPrefetchAt.delete(item.id); }
        catch { failedPrefetchAt.set(item.id, Date.now()); }
      }
    })();
    return () => { cancelled = true; };
  }, [token, active, jobs]);

  const reviewJob = async (job: MontageJob, action: 'approve' | 'cancel') => {
    setBusyId(job.id);
    setError('');
    try {
      const r = await fetch(`${API}/api/jobs/${encodeURIComponent(job.id)}/review`, {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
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
        blob = (cachedJobOutput(job.id, token) || await fetchJobOutput(job.id, token)).blob;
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%', minHeight: 0, flex: 1, background: 'var(--cc-panel)', color: 'var(--cc-text)', fontSize: 13 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '10px 12px', borderBottom: '1px solid var(--cc-border)' }}>
        <b style={{ fontSize: 13 }}>Kết quả OpenMontage</b>
        <span style={{ display: 'flex', gap: 6 }}>
          <button type="button" style={btn} disabled={!token || loading} onClick={() => void load()}>↻ Làm mới</button>
          {onClose && <button type="button" style={btn} onClick={onClose}>Đóng ✕</button>}
        </span>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 12, display: 'grid', alignContent: 'start', gap: 10 }}>
        {!token && <span style={{ color: '#fbbf24' }}>Đang chờ phiên Bao Studio đã đăng nhập… Mở editor từ Bao Studio (tab Edit) để xem kết quả pipeline của bạn.</span>}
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

        <b style={{ fontSize: 12 }}>Job của bạn ({jobs.length})</b>
        {loading && <span style={{ color: 'var(--cc-text-muted)' }}>Đang tải…</span>}
        {!loading && token && jobs.length === 0 && (
          <span style={{ color: 'var(--cc-text-muted)' }}>Chưa có job nào. Tạo video bằng panel OpenMontage trong tab Media, kết quả sẽ hiện tại đây.</span>
        )}
        {jobs.map((job) => {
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
                {job.stage ? `Chặng ${job.stage}` : ''}{job.created ? ` · ${fmtTime(job.created)}` : ''}
              </span>
              {job.status === 'failed' && job.error && <span style={{ fontSize: 12, color: '#f87171' }}>{job.error}</span>}
            </button>
          );
        })}

        <span style={{ fontSize: 11, color: 'var(--cc-text-muted)' }}>
          Job bạn tạo từ panel OpenMontage (tab Media) sẽ xuất hiện tại đây và tự cập nhật khi đang chạy. Video hoàn thành xem được ngay và đưa thẳng vào Timeline.
        </span>
      </div>
    </div>
  );
}
