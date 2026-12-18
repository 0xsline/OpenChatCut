import { useState, useRef, useEffect, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import { theme } from '../../theme';
import { Icon } from '../icons';
import { generateAgentText } from '../../agent/client';
import { appendCreationLog } from '../../export/creationLog';
import type { QuickAction } from './chatPanelPresets';
import { VIDEO_STYLE_CATEGORIES, VIDEO_STYLES } from '../../library/videoStyleCatalog';

interface AssetRef {
  id: string;
  name: string;
  kind: string;
  src: string;
  thumbnail?: string;
}

interface QuickActionModalProps {
  action: QuickAction;
  assets: AssetRef[];
  projectId: string;
  initialMode?: 'frames' | 'ingredients' | 'style';
  onClose: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
  onGeneratedVideo?: (src: string, name: string) => Promise<void> | void;
}

function readSavedVideoStyle(projectId: string): { styleCategory: string; visualStyleId: string } | null {
  try {
    const saved = JSON.parse(window.localStorage.getItem(`bao.video-style.selection:${projectId}`) || 'null');
    if (!saved || typeof saved !== 'object') return null;
    return {
      styleCategory: VIDEO_STYLE_CATEGORIES.includes(saved.styleCategory) ? saved.styleCategory : VIDEO_STYLE_CATEGORIES[0],
      visualStyleId: VIDEO_STYLES.some((style) => style.id === saved.visualStyleId) ? saved.visualStyleId : '',
    };
  } catch {
    return null;
  }
}

const VARIATION_PROMPTS: Record<string, string> = {
  unboxing: `Bạn là đạo diễn video thương mại chuyên tạo nội dung Unboxing (Mở hộp sản phẩm) cho TikTok/Reels/Shorts.
Nhiệm vụ: Viết 1 prompt chi tiết cho model video AI (LTX-2.5 Dev MSR) để tạo video Unboxing dựa trên 2 ảnh tham chiếu:
- Ảnh 1: {asset1_label} (nhân vật)
- Ảnh 2: {asset2_label} (sản phẩm)

Yêu cầu prompt:
1. Mô tả chi tiết hành động: nhân vật mở hộp, lấy sản phẩm ra, phản ứng ngạc nhiên/hài lòng
2. Góc máy: close-up tay mở hộp, wide-shot phản ứng, macro chi tiết sản phẩm
3. Ánh sáng: sáng studio, highlight sản phẩm, background sạch
4. Hook mở đầu 3 giây: nhân vật cầm hộp, biểu cảm tò mò, text overlay "Đang mở hộp..."
5. Nhịp độ: nhanh, năng động, cut nhịp nhạc upbeat
6. Đạo cụ: hộp đóng gói đẹp, băng dính, giấy nhún, móc khóa
7. Thứ tự ảnh: image_refs[0] = nhân vật, image_refs[1] = sản phẩm

Viết prompt bằng tiếng Việt, tối đa 500 từ, định dạng: "Scene 1: ... Scene 2: ... Scene 3: ..."`,

  character_holding_product: `Bạn là đạo diễn video thương mại chuyên tạo video "Nhân vật cầm sản phẩm giới thiệu".
Nhiệm vụ: Viết 1 prompt cho LTX-2.5 Dev MSR dựa trên 2 ảnh:
- Ảnh 1: {asset1_label} (nhân vật)
- Ảnh 2: {asset2_label} (sản phẩm)

Yêu cầu:
1. Nhân vật cầm sản phẩm tự nhiên, mắt nhìn vào camera hoặc nhìn sản phẩm
2. Hành động: xoay sản phẩm, chỉ vào chi tiết, giải thích tính năng
3. Góc máy: medium shot (eo trở lên), close-up tay cầm sản phẩm, over-shoulder
4. Ánh sáng: 3-point lighting, rim light tách nền, sản phẩm được highlight
5. Hook: nhân vật cầm sản phẩm lên ngay từ đầu, nói "Sản phẩm này..."
6. Background: sạch, có thể là phòng studio hoặc lifestyle
7. Nhịp độ: vừa phải, thư giãn, tin cậy
8. Thứ tự ảnh: image_refs[0] = nhân vật, image_refs[1] = sản phẩm`,

  factory_warehouse: `Bạn là đạo diễn video B2B/B2C quay cảnh Tổng kho / Xưởng sản xuất.
Nhiệm vụ: Viết prompt cho LTX-2.5 Dev MSR dựa trên 1 ảnh:
- Ảnh 1: {asset1_label} (sản phẩm hoặc không gian xưởng/kho)

Yêu cầu:
1. Cảnh quay: dãy kệ hàng ngàn sản phẩm, dây chuyền đóng gói, nhân viên làm việc
2. Góc máy: wide-angle toàn cảnh, drone view kho, tracking shot theo dây chuyền
3. Ánh sáng: sáng tự nhiên từ cửa sổ cao, đèn LED dây chuyền, contrast mạnh
4. Hook: zoom out từ 1 sản phẩm đơn lẻ ra toàn kho "Từ 1 sản phẩm đến hàng ngàn..."
5. Nhịp độ: ổn định, chuyên nghiệp, musique ambient/corporate
6. Thứ tự ảnh: image_refs[0] = sản phẩm/kho (dùng làm reference chính)`,

  hero_shot: `Bạn là đạo diễn quảng cáo sản phẩm (Product Hero Shot).
Nhiệm vụ: Viết prompt cho LTX-2.5 Dev MSR dựa trên 1 ảnh:
- Ảnh 1: {asset1_label} (sản phẩm)

Yêu cầu:
1. Macro cực cận: texture, vật liệu, logo, chi tiết chế tác
2. Góc máy: orbit 360°, dolly zoom, macro slide, top-down
3. Ánh sáng: rim light đậm, gradient background, reflection control, focus stacking
4. Hook: sản phẩm xuất hiện từ đen/tối, particle/dust motes, text "Crafted to perfection"
5. Nhịp độ: chậm, kinematic, cinematic, sound design ASMR
6. Thứ tự ảnh: image_refs[0] = sản phẩm (hero reference)`,

  before_after: `Bạn là đạo diễn video chuyển đổi "Trước - Sau" (Transformation).
Nhiệm vụ: Viết prompt cho LTX-2.5 Dev MSR dựa trên 2 ảnh:
- Ảnh 1: {asset1_label} (trạng thái Trước)
- Ảnh 2: {asset2_label} (trạng thái Sau)

Yêu cầu:
1. Cấu trúc: split screen → morph transition → reveal
2. Trước: vấn đề, tối màu, góc máy thấp, background lộn xộn
3. Sau: giải quyết, sáng, góc máy cao, background sạch, sản phẩm nổi bật
4. Chuyển cảnh: wipe, dissolve, match cut, hoặc 3D flip
5. Hook: chia màn hình 50/50 "Trước" vs "Sau" kèm text so sánh
6. Nhịp độ: build-up tension → release tại khoảnh khắc reveal
7. Thứ tự ảnh: image_refs[0] = Trước, image_refs[1] = Sau`,
};

function QuickActionModal({ action, assets, projectId, initialMode, onClose, t, onGeneratedVideo }: QuickActionModalProps) {
  const config = action.generateConfig;
  const savedStyle = readSavedVideoStyle(projectId);
  const [selectedAssets, setSelectedAssets] = useState<(AssetRef | null)[]>(
    config?.needsAssets ? Array(config.needsAssets).fill(null) : []
  );
  const [generatedPrompt, setGeneratedPrompt] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [showPromptEditor, setShowPromptEditor] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [renderResult, setRenderResult] = useState<{ url: string; name: string } | null>(null);
  const [topic, setTopic] = useState<string>('');
  const [styleDurationSeconds, setStyleDurationSeconds] = useState<number>(15);
  const [mode, setMode] = useState<'frames' | 'ingredients' | 'style'>(initialMode ?? (action.type === 'style' ? 'style' : 'frames'));
  const [framesAspect, setFramesAspect] = useState<'16:9' | '9:16'>('16:9');
  const [framesModel, setFramesModel] = useState<'ltx2_25_22B' | 'ltx2_25_22B_msr'>('ltx2_25_22B_msr');
  const [framesQuantity, setFramesQuantity] = useState<number>(1);
  const [wanApiKey, setWanApiKey] = useState<string>(() => { try { return window.localStorage.getItem('bao.wan2gp.apiKey') || ''; } catch { return ''; } });

  type FlowIngredientKind = 'style' | 'character' | 'image' | 'voice' | 'video' | 'file';
  interface FlowIngredient { id: string; kind: FlowIngredientKind; label: string; asset?: AssetRef }
  const [ingredients, setIngredients] = useState<FlowIngredient[]>([]);
  const [showIngredientPanel, setShowIngredientPanel] = useState(false);
  const [pendingIngredientKind, setPendingIngredientKind] = useState<FlowIngredientKind | null>(null);
  const [styleMedia, setStyleMedia] = useState<AssetRef | null>(null);
  const [styleRef, setStyleRef] = useState<AssetRef | null>(null);
  const styleRefInputRef = useRef<HTMLInputElement | null>(null);
  const [styleBusy, setStyleBusy] = useState(false);
  const [styleProgress, setStyleProgress] = useState<string | null>(null);
  const [styleResult, setStyleResult] = useState<{ url: string; name: string; durationSeconds?: number } | null>(null);
  const ingredientInputRef = useRef<HTMLInputElement | null>(null);
  const [styleCategory, setStyleCategory] = useState<string>(savedStyle?.styleCategory ?? VIDEO_STYLE_CATEGORIES[0]);
  const [visualStyleId, setVisualStyleId] = useState<string>(savedStyle?.visualStyleId ?? '');
  const selectedStyle = VIDEO_STYLES.find((s) => s.id === visualStyleId) ?? null;
  const fileInputsRef = useRef<(HTMLInputElement | null)[]>([]);

  const assetLabel = (index: number) => config?.assetLabels?.[index] ?? `Ảnh ${index + 1}`;

  const handleAssetSelect = (index: number, asset: AssetRef | null) => {
    const next = [...selectedAssets];
    next[index] = asset;
    setSelectedAssets(next);
  };

  const handleFileUpload = async (index: number, file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    try {
      const response = await fetch('/upload', { method: 'POST', body: formData });
      const result = await response.json();
      if (result.path) {
        const newAsset: AssetRef = {
          id: `upload-${Date.now()}-${index}`,
          name: file.name,
          kind: file.type.startsWith('video') ? 'video' : 'image',
          src: result.path,
          thumbnail: result.path,
        };
        handleAssetSelect(index, newAsset);
      }
    } catch (err) {
      setError(t('Tải lên thất bại: {msg}', { msg: String(err) }));
    }
  };

  const handleGeneratePrompt = async () => {
    if (!config) return;
    const filled = selectedAssets.filter((a): a is AssetRef => a !== null);
    if (filled.length < (config.needsAssets ?? 0)) {
      setError(t('Vui lòng chọn đủ {n} tài sản', { n: config.needsAssets }));
      return;
    }
    setIsGenerating(true);
    setError(null);
    try {
      const styleContext = selectedStyle
        ? `\n\nPhong cách hình ảnh BẮT BUỘC tuân thủ (99 Video Styles): ${selectedStyle.name} — ${selectedStyle.look}\nMọi khung hình, bố cục, ánh sáng và chất liệu của video phải theo đúng phong cách hình ảnh này.`
        : '';
      const topicContext = topic.trim()
        ? `\nChủ đề video BẮT BUỘC: "${topic.trim()}". Toàn bộ nội dung video phải xoay quanh đúng chủ đề này.`
        : '';
      const systemPrompt = (VARIATION_PROMPTS[config.videoType]?.replace(
        '{asset1_label}', assetLabel(0)
      ).replace('{asset2_label}', assetLabel(1)) ?? '') + styleContext + topicContext;
      const userPrompt = `Tạo prompt biến tấu ngẫu nhiên (góc máy, ánh sáng, hook, nhịp độ khác nhau mỗi lần) cho loại: ${config.videoType}. Assets đã chọn: ${filled.map((a, i) => `${assetLabel(i)}: ${a.name}`).join(', ')}.${topicContext}${styleContext}`;
      const prompt = await generateAgentText({
        system: systemPrompt,
        prompt: userPrompt,
        // Reasoning models spend part of the completion budget on hidden
        // reasoning tokens; 800 was fully consumed before any visible text.
        maxOutputTokens: 4000,
      });
      if (!prompt.trim()) throw new Error('Model returned empty prompt text');
      setGeneratedPrompt(prompt);
      setShowPromptEditor(true);
    } catch (err) {
      setError(t('Sinh prompt thất bại: {msg}', { msg: String(err) }));
    } finally {
      setIsGenerating(false);
    }
  };

  const handleRegeneratePrompt = () => {
    setGeneratedPrompt('');
    setShowPromptEditor(false);
    handleGeneratePrompt();
  };

  const handleRenderVideo = async (override?: { prompt?: string; imageRefs?: string[]; modelType?: string; ratio?: string; quantity?: number }) => {
    if (!config) return;
    const basePrompt = override?.prompt ?? generatedPrompt;
    if (!basePrompt.trim()) { setError(t('Vui lòng sinh prompt ở Bước 2 hoặc nhập prompt trước khi render')); return; }
    const filled = selectedAssets.filter((a): a is AssetRef => a !== null);
    if (!override?.imageRefs && filled.length < (config.needsAssets ?? 0)) {
      setError(t('Vui lòng chọn đủ {n} tài sản', { n: config.needsAssets }));
      return;
    }
    setIsRendering(true);
    setError(null);
    try {
      const ingredientRefs = mode === 'ingredients'
        ? ingredients.filter((i) => (i.kind === 'image' || i.kind === 'character') && i.asset).map((i) => i.asset!.src)
        : [];
      const imageRefs = override?.imageRefs ?? [...filled.map((a) => a.src), ...ingredientRefs];
      const ingredientTokens = mode === 'ingredients' && ingredients.length > 0
        ? `Thành phần cần giữ nhất quán: ${ingredients.map((i) => `@${i.label}`).join(', ')}`
        : '';
      const finalPrompt = [
        topic.trim() ? `Chủ đề: ${topic.trim()}` : '',
        selectedStyle ? `Phong cách hình ảnh (${selectedStyle.name}): ${selectedStyle.look}` : '',
        basePrompt,
        ingredientTokens,
      ].filter(Boolean).join('\n');
      const body = {
        model: 'bao-wan2gp',
        ...(wanApiKey.trim() ? { baoWan2gpApiKey: wanApiKey.trim() } : {}),
        prompt: finalPrompt,
        model_type: override?.modelType ?? framesModel,
        refImages: imageRefs,
        durationSeconds: 8,
        resolution: '720p',
        ratio: override?.ratio ?? framesAspect,
        name: `${t(action.label)} - ${new Date().toLocaleTimeString('vi-VN')}`,
      };
      const qty = override?.quantity ?? framesQuantity;
      for (let qi = 0; qi < qty; qi++) {
        const response = await fetch('/generate/video', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...body, name: qty > 1 ? `${body.name} (${qi + 1}/${qty})` : body.name }),
        });
        if (!response.ok) {
          const err = await response.json();
          throw new Error(err.error || `HTTP ${response.status}`);
        }
        const result = await response.json();
        const jobId = result.operationId || result.id;
        if (jobId) {
          const videoUrl = await pollVideoJob(jobId);
          setRenderResult({ url: videoUrl, name: body.name });
        }
      }
    } catch (err) {
      setError(t('Render thất bại: {msg}', { msg: String(err) }));
    } finally {
      setIsRendering(false);
    }
  };

  const pollVideoJob = async (jobId: string): Promise<string> => {
    const maxAttempts = 180;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      await new Promise((r) => setTimeout(r, 5000));
      let terminalError: Error | null = null;
      try {
        const response = await fetch(`/generate/video/status/${encodeURIComponent(jobId)}`);
        if (!response.ok) continue;
        const data = await response.json();
        if (data.status === 'completed' || data.status === 'succeeded') {
          return data.outputUrl || data.url;
        }
        if (['failed', 'cancelled', 'canceled', 'expired'].includes(data.status)) {
          terminalError = new Error(data.error || `Job ${data.status}`);
        }
      } catch {
        // Continue polling
      }
      if (terminalError) throw terminalError;
    }
    throw new Error('Video generation timed out');
  };

  const handleStyleRefFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('projectId', projectId);
      const response = await fetch('/upload', { method: 'POST', body: form });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      const src = data.path || data.url || data.src;
      if (!src) throw new Error(t('File tải lên không trả về đường dẫn'));
      setStyleRef({ id: data.id || src, name: file.name, kind: 'image', src });
    } catch (err) {
      setError(t('Tải ảnh tham chiếu thất bại: {msg}', { msg: err instanceof Error ? err.message : String(err) }));
    }
  };

  // Local 99-style pipeline: topic + selected style → FFmpeg MP4 → Results/Media Pool and Timeline.
  // This path does not request LLM narration, a video model, or GPU rendering.
  const handleCreateStyleVideo = async () => {
    if (!selectedStyle) { setError(t('Vui lòng chọn 1 phong cách trong 99 Video Styles')); return; }
    if (!topic.trim()) { setError(t('Vui lòng nhập chủ đề video')); return; }
    setStyleBusy(true);
    setError(null);
    setStyleResult(null);
    const startedAt = Date.now();
    try {
      setStyleProgress(t('Đang tạo video bằng code ({name})…', { name: selectedStyle.name }));
      const isVertical = framesAspect === '9:16';
      const response = await fetch('/generate/video-local', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: topic.trim(),
          styleName: selectedStyle.name,
          styleLook: selectedStyle.look,
          styleCategory,
          durationSeconds: styleDurationSeconds,
          width: isVertical ? 720 : 1280,
          height: isVertical ? 1280 : 720,
        }),
      });
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || `HTTP ${response.status}`);
      }
      const data = await response.json();
      if (!data.url || typeof data.url !== 'string' || !data.url.startsWith('/media/uploads/')) throw new Error(t('Không nhận được đường dẫn video'));
      const renderedDuration = Number(data.durationSeconds);
      if (!Number.isFinite(renderedDuration) || Math.abs(renderedDuration - styleDurationSeconds) > 0.25) throw new Error(`MP4 không đúng thời lượng đã chọn (${styleDurationSeconds}s).`);
      const mediaCheck = await fetch(data.url, { headers: { Range: 'bytes=0-15' } });
      const contentType = mediaCheck.headers.get('content-type') || '';
      const signature = new Uint8Array(await mediaCheck.arrayBuffer());
      const boxType = signature.length >= 8 ? String.fromCharCode(...signature.subarray(4, 8)) : '';
      if (!mediaCheck.ok || !contentType.includes('video/mp4') || boxType !== 'ftyp') throw new Error('File renderer trả về không phải MP4 hợp lệ.');
      const finalName = `${selectedStyle.name} - ${topic.trim()}.mp4`;
      const finishedAt = Date.now();
      setStyleResult({
        url: data.url,
        name: finalName,
        durationSeconds: renderedDuration,
      });
      appendCreationLog(projectId, {
        jobId: `style-local-${finishedAt}`,
        projectId,
        label: finalName,
        targetPath: data.url,
        phase: 'completed',
        startedAt,
        finishedAt,
        elapsedMs: finishedAt - startedAt,
        detail: `${selectedStyle.name} (${framesAspect}, ${styleDurationSeconds}s)`,
        renderEngine: 'local-code',
        engineLabel: '99 Style (Không AI)',
        outputSize: null,
        processedFrames: null,
        totalFrames: null,
        progressDetail: null,
        qaStatus: null,
        error: null,
        costUsd: 0,
        costNote: 'Tạo video bằng code (Không AI)',
      });
      try { window.localStorage.setItem(`bao.video-style.selection:${projectId}`, JSON.stringify({ styleCategory, visualStyleId })); } catch { /* ignore */ }
      window.dispatchEvent(new Event('bao-video-style-changed'));
      if (onGeneratedVideo) {
        try { await onGeneratedVideo(data.url, finalName); } catch { /* Result stays playable in this modal. */ }
      }
    } catch (err) {
      setError(t('Tạo video từ phong cách thất bại: {msg}', { msg: err instanceof Error ? err.message : String(err) }));
    } finally {
      setStyleBusy(false);
      setStyleProgress(null);
    }
  };

  const canGenerate = selectedAssets.filter((a): a is AssetRef => a !== null).length >= (config?.needsAssets ?? 0);

  const handleIngredientPick = (kind: FlowIngredientKind) => {
    if (kind === 'style') {
      setIngredients((prev) => [...prev, {
        id: `ing-style-${Date.now()}`, kind,
        label: selectedStyle ? `${t('Kiểu')}: ${selectedStyle.name}` : t('Kiểu (chưa chọn phong cách)'),
      }]);
      return;
    }
    setPendingIngredientKind(kind);
    if (ingredientInputRef.current) { ingredientInputRef.current.value = ''; ingredientInputRef.current.click(); }
  };

  const handleIngredientFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const kind = pendingIngredientKind;
    if (!file || !kind) return;
    const formData = new FormData();
    formData.append('file', file);
    try {
      const response = await fetch('/upload', { method: 'POST', body: formData });
      const result = await response.json();
      if (result.path) {
        const labels: Record<string, string> = { character: t('Nhân vật'), image: t('Sản phẩm'), voice: t('Giọng nói'), video: t('Video'), file: t('Tệp') };
        const asset: AssetRef = {
          id: `ing-${Date.now()}`, name: file.name,
          kind: kind === 'video' ? 'video' : kind === 'voice' ? 'audio' : 'image',
          src: result.path, thumbnail: result.path,
        };
        setIngredients((prev) => [...prev, { id: asset.id, kind, label: `${labels[kind]}: ${file.name}`, asset }]);
      }
    } catch (err) {
      setError(t('Tải lên thất bại: {msg}', { msg: String(err) }));
    }
    setPendingIngredientKind(null);
  };

  const handleSaveStyleMode = () => {
    try {
      window.localStorage.setItem(`bao.video-style.selection:${projectId}`, JSON.stringify({ styleCategory, visualStyleId }));
      if (styleMedia) {
        window.localStorage.setItem(`bao.video-style.media:${projectId}`, JSON.stringify({ id: styleMedia.id, src: styleMedia.src, name: styleMedia.name }));
      }
    } catch (err) {
      setError(t('Không lưu được phong cách: {msg}', { msg: String(err) }));
      return;
    }
    onClose();
  };

  if (action.type === 'style') {
    const saveStyle = (nextStyleId: string) => {
      try {
        window.localStorage.setItem(`bao.video-style.selection:${projectId}`, JSON.stringify({ styleCategory, visualStyleId: nextStyleId }));
      } catch (err) {
        setError(t('Không lưu được phong cách: {msg}', { msg: String(err) }));
        return;
      }
      onClose();
    };

    return createPortal(
      <div className="cc-quick-action-modal-overlay" onClick={onClose} style={{
        position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 1000,
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
      }}>
        <div className="cc-quick-action-modal" onClick={(e) => e.stopPropagation()} style={{
          width: '100%', maxWidth: 620, maxHeight: '90vh', overflow: 'auto',
          background: theme.panel, border: `1px solid ${theme.border}`, borderRadius: 12,
          boxShadow: '0 20px 60px rgba(0,0,0,0.4)', color: theme.text,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: `1px solid ${theme.border}` }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>{t('99 Video Styles')}</h3>
              <p style={{ margin: '5px 0 0', fontSize: 12, color: theme.textDim }}>{t('Chọn phong cách hình ảnh độc lập với kiểu video.')}</p>
            </div>
            <button onClick={onClose} aria-label={t('Đóng')} style={{ background: 'none', border: 'none', color: theme.textDim, cursor: 'pointer', fontSize: 20, lineHeight: 1, padding: 4 }}>✕</button>
          </div>
          <div style={{ padding: 20 }}>
            <p style={{ margin: '0 0 14px', fontSize: 13, color: theme.textDim }}>{t('Chọn một trong {count} phong cách. Lựa chọn được lưu riêng cho project và sẽ áp dụng khi tạo video; kiểu video vẫn được chọn ở mục Quick Action riêng.', { count: VIDEO_STYLES.length })}</p>
            <label style={{ display: 'block', fontSize: 12, color: theme.textDim, marginBottom: 12 }}>
              {t('Danh mục phong cách')}
              <select
                data-testid="qa-style-category"
                aria-label="Danh mục Video Style (Quick Action)"
                value={styleCategory}
                onChange={(e) => {
                  const category = e.target.value;
                  setStyleCategory(category);
                  const first = VIDEO_STYLES.find((item) => item.category === category);
                  if (first) setVisualStyleId(first.id);
                }}
                style={{ display: 'block', width: '100%', marginTop: 6, padding: 8, border: `1px solid ${theme.border}`, borderRadius: 6, background: theme.panel, color: theme.text, fontSize: 13 }}
              >
                {VIDEO_STYLE_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
            </label>
            <label style={{ display: 'block', fontSize: 12, color: theme.textDim }}>
              {t('Phong cách hình ảnh')}
              <select
                data-testid="qa-style-select"
                aria-label="Phong cách hình ảnh (99 Video Styles)"
                value={visualStyleId}
                onChange={(e) => setVisualStyleId(e.target.value)}
                style={{ display: 'block', width: '100%', marginTop: 6, padding: 8, border: `1px solid ${theme.border}`, borderRadius: 6, background: theme.panel, color: theme.text, fontSize: 13 }}
              >
                <option value="">{t('Chưa chọn')}</option>
                {VIDEO_STYLES.filter((item) => item.category === styleCategory).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            {selectedStyle && <p style={{ margin: '10px 0 0', fontSize: 12, color: theme.textDim }}><strong style={{ color: theme.text }}>{selectedStyle.name}</strong>{' · '}{selectedStyle.look}</p>}
            <label style={{ display: 'block', fontSize: 12, color: theme.textDim, marginTop: 12 }}>
              {t('Chủ đề video')}
              <input data-testid="qa-style-topic" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={t('VD: Giới thiệu quán cà phê sân vườn, không gian xanh mát…')} style={{ display: 'block', width: '100%', marginTop: 6, padding: '8px 10px', borderRadius: 6, border: `1px solid ${theme.border}`, background: theme.panel, color: theme.text, fontSize: 13, boxSizing: 'border-box' }} />
            </label>
            <div style={{ display: 'flex', gap: 12, marginTop: 10, flexWrap: 'wrap' }}>
              <label style={{ fontSize: 12, color: theme.textDim }}>
                {t('Khung hình')}{' '}
                <select data-testid="qa-style-ratio" value={framesAspect} onChange={(e) => setFramesAspect(e.target.value as '16:9' | '9:16')} style={{ padding: '6px 8px', borderRadius: 6, border: `1px solid ${theme.border}`, background: theme.panel, color: theme.text, fontSize: 12 }}>
                  <option value="16:9">16:9 (ngang)</option>
                  <option value="9:16">9:16 (dọc TikTok/Reels)</option>
                </select>
              </label>
              <label style={{ fontSize: 12, color: theme.textDim }}>
                {t('Thời lượng')}
                <select data-testid="qa-style-duration" aria-label="Thời lượng video 99 Style" value={styleDurationSeconds} onChange={(e) => setStyleDurationSeconds(Number(e.target.value))} style={{ display: 'block', marginTop: 6, padding: '6px 8px', borderRadius: 6, border: `1px solid ${theme.border}`, background: theme.panel, color: theme.text, fontSize: 12 }}>
                  {[8, 15, 20, 30].map((seconds) => <option key={seconds} value={seconds}>{seconds} giây</option>)}
                </select>
              </label>
              <label style={{ fontSize: 12, color: theme.textDim }}>
                {t('Ảnh tham chiếu (tuỳ chọn)')}{' '}
                <input ref={styleRefInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleStyleRefFile} />
                <button type="button" onClick={() => styleRefInputRef.current?.click()} style={{ padding: '6px 12px', background: theme.panel, border: `1px solid ${theme.border}`, borderRadius: 6, color: theme.text, cursor: 'pointer', fontSize: 12 }}>{styleRef ? `${t('Đã chọn')}: ${styleRef.name}` : t('Chọn ảnh nhân vật/sản phẩm')}</button>
              </label>
            </div>
            {styleProgress && <p data-testid="qa-style-progress" style={{ margin: '10px 0 0', fontSize: 12, color: theme.accent }}>{styleProgress}</p>}
            {styleResult && (
              <div data-testid="qa-style-result" style={{ marginTop: 12, padding: 12, border: `1px solid ${theme.success}`, borderRadius: 8, background: 'rgba(0,200,0,0.05)' }}>
                <p style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 600, color: theme.success }}>{t('✅ Video đã sẵn sàng!')}</p>
                <video src={styleResult.url} controls style={{ width: '100%', maxHeight: 260, borderRadius: 6, background: '#000' }} />
                <p style={{ margin: '8px 0 0', fontSize: 12, color: theme.textDim }}>{styleResult.name}{styleResult.durationSeconds ? ` · ${styleResult.durationSeconds}s` : ''} — {onGeneratedVideo ? t('Đã lưu vào Media Pool và chèn lên Timeline.') : t('Đã lưu vào Media Pool.')}</p>
              </div>
            )}
            {error && <p role="alert" style={{ color: theme.danger, fontSize: 12 }}>{error}</p>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
              <button data-testid="qa-style-create" onClick={() => void handleCreateStyleVideo()} disabled={!visualStyleId || !topic.trim() || styleBusy} style={{ padding: '8px 16px', border: 'none', borderRadius: 6, background: visualStyleId && topic.trim() && !styleBusy ? theme.accent : theme.border, color: visualStyleId && topic.trim() && !styleBusy ? theme.onAccent : theme.textDim, cursor: visualStyleId && topic.trim() && !styleBusy ? 'pointer' : 'not-allowed', fontSize: 12, fontWeight: 700 }}>{styleBusy ? t('⏳ Đang tạo video…') : t('🚀 Tạo video ngay')}</button>
              <button onClick={() => saveStyle('')} style={{ padding: '8px 12px', border: `1px solid ${theme.border}`, borderRadius: 6, background: 'transparent', color: theme.text, cursor: 'pointer', fontSize: 12 }}>{t('Bỏ chọn style')}</button>
              <button onClick={() => saveStyle(visualStyleId)} disabled={!visualStyleId} style={{ padding: '8px 14px', border: 'none', borderRadius: 6, background: visualStyleId ? theme.accent : theme.border, color: visualStyleId ? theme.onAccent : theme.textDim, cursor: visualStyleId ? 'pointer' : 'not-allowed', fontSize: 12, fontWeight: 600 }}>{t('Lưu phong cách cho project')}</button>
            </div>
          </div>
        </div>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div className="cc-quick-action-modal-overlay" onClick={onClose} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 1000,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
    }}>
      <div className="cc-quick-action-modal" onClick={(e) => e.stopPropagation()} style={{
        width: '100%', maxWidth: 720, maxHeight: '90vh', overflow: 'auto',
        background: theme.panel, border: `1px solid ${theme.border}`, borderRadius: 12,
        boxShadow: '0 20px 60px rgba(0,0,0,0.4)', color: theme.text,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, padding: '16px 20px', borderBottom: `1px solid ${theme.border}` }}>
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>{t(action.label)}</h3>
            <div role="tablist" aria-label={t('Chế độ tạo video')} style={{ display: 'flex', gap: 3, background: theme.panelAlt, borderRadius: 7, padding: 3 }}>
              {([['frames', '🖼️ Khung hình'], ['ingredients', '🧩 Thành phần'], ['style', '🎬 Không AI (99 Style)']] as const).map(([m, label]) => (
                <button
                  key={m}
                  role="tab"
                  aria-selected={mode === m}
                  data-testid={`qa-mode-${m}`}
                  onClick={() => setMode(m)}
                  style={{
                    padding: '6px 10px', borderRadius: 4, fontSize: 12, fontWeight: 500,
                    background: mode === m ? theme.accent : 'transparent',
                    color: mode === m ? theme.onAccent : theme.textDim,
                    border: 'none', cursor: 'pointer', whiteSpace: 'nowrap',
                  }}
                >{t(label)}</button>
              ))}
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: theme.textDim, cursor: 'pointer', fontSize: 20, lineHeight: 1, padding: 4 }}>✕</button>
        </div>

        <div style={{ padding: 20 }}>
          {mode === 'frames' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10, marginBottom: 16, padding: 14, border: `1px solid ${theme.border}`, borderRadius: 8, background: theme.panelAlt }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, color: theme.textDim, fontWeight: 500 }}>
                {t('Tỷ lệ khung hình')}
                <select data-testid="qa-frames-aspect" value={framesAspect} onChange={(e) => setFramesAspect(e.target.value as '16:9' | '9:16')} style={{ padding: 8, border: `1px solid ${theme.border}`, borderRadius: 6, background: theme.panel, color: theme.text, fontSize: 13 }}>
                  <option value="16:9">16:9 — Ngang</option>
                  <option value="9:16">9:16 — Dọc</option>
                </select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, color: theme.textDim, fontWeight: 500 }}>
                {t('Model AI')}
                <select data-testid="qa-frames-model" value={framesModel} onChange={(e) => setFramesModel(e.target.value as 'ltx2_25_22B' | 'ltx2_25_22B_msr')} style={{ padding: 8, border: `1px solid ${theme.border}`, borderRadius: 6, background: theme.panel, color: theme.text, fontSize: 13 }}>
                  <option value="ltx2_25_22B_msr">Wan2GP MSR (15.000đ)</option>
                  <option value="ltx2_25_22B">LTX-2.5 (12.000đ)</option>
                </select>
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, color: theme.textDim, fontWeight: 500 }}>
                {t('Số lượng')}
                <select data-testid="qa-frames-quantity" value={framesQuantity} onChange={(e) => setFramesQuantity(Number(e.target.value))} style={{ padding: 8, border: `1px solid ${theme.border}`, borderRadius: 6, background: theme.panel, color: theme.text, fontSize: 13 }}>
                  {[1, 2, 3, 4].map((q) => <option key={q} value={q}>x{q}</option>)}
                </select>
              </label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <span style={{ fontSize: 12, color: theme.textDim, fontWeight: 500 }}>{t('Giá ước tính')}</span>
                <div data-testid="qa-frames-estimate" style={{ padding: '8px 10px', border: `1px solid ${theme.border}`, borderRadius: 6, background: theme.panel, color: theme.text, fontSize: 13, fontWeight: 600 }}>
                  {((framesModel === 'ltx2_25_22B_msr' ? 15000 : 12000) * framesQuantity).toLocaleString('vi-VN')} VND
                </div>
              </div>
              <label style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, color: theme.textDim, fontWeight: 500 }}>
                {t('API Key WanGP (nhập để gửi job vào hàng đợi WanGP Jobs)')}
                <input
                  type="password"
                  data-testid="qa-wan-apikey"
                  value={wanApiKey}
                  onChange={(e) => {
                    const v = e.target.value;
                    setWanApiKey(v);
                    try { window.localStorage.setItem('bao.wan2gp.apiKey', v); } catch { /* ignore */ }
                  }}
                  placeholder={t('Dán API key WanGP của bạn vào đây...')}
                  style={{ padding: 8, border: `1px solid ${theme.border}`, borderRadius: 6, background: theme.panel, color: theme.text, fontSize: 13 }}
                />
              </label>
              <p style={{ gridColumn: '1 / -1', margin: 0, fontSize: 11, color: theme.textDim }}>
                {t('Khung hình: ô tài sản ở Bước 1 bên dưới — ô đầu = Ảnh bắt đầu, ô cuối = Ảnh kết thúc (kéo thả, chọn từ máy hoặc Media Pool).')}
              </p>
            </div>
          )}

          {mode === 'ingredients' && (
            <div style={{ marginBottom: 16, padding: 14, border: `1px solid ${theme.border}`, borderRadius: 8, background: theme.panelAlt }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
                <h4 style={{ margin: 0, fontSize: 13, fontWeight: 600, color: theme.textDim }}>{t('🧩 Thành phần')}</h4>
                <button data-testid="qa-ingredients-add" onClick={() => setShowIngredientPanel((v) => !v)} style={{ padding: '6px 12px', background: theme.panel, border: `1px solid ${theme.border}`, borderRadius: 6, color: theme.text, cursor: 'pointer', fontSize: 12, fontWeight: 500 }}>
                  + {t('Thêm thành phần')}
                </button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10, marginBottom: 12 }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, color: theme.textDim, fontWeight: 500 }}>
                  {t('Model AI')}
                  <select data-testid="qa-ingredients-model" value={framesModel} onChange={(e) => setFramesModel(e.target.value as 'ltx2_25_22B' | 'ltx2_25_22B_msr')} style={{ padding: 8, border: `1px solid ${theme.border}`, borderRadius: 6, background: theme.panel, color: theme.text, fontSize: 13 }}>
                    <option value="ltx2_25_22B_msr">Wan2GP MSR (15.000đ)</option>
                    <option value="ltx2_25_22B">LTX-2.5 (12.000đ)</option>
                  </select>
                </label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, color: theme.textDim, fontWeight: 500 }}>
                  {t('Số lượng')}
                  <select value={framesQuantity} onChange={(e) => setFramesQuantity(Number(e.target.value))} style={{ padding: 8, border: `1px solid ${theme.border}`, borderRadius: 6, background: theme.panel, color: theme.text, fontSize: 13 }}>
                    {[1, 2, 3, 4].map((q) => <option key={q} value={q}>x{q}</option>)}
                  </select>
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <span style={{ fontSize: 12, color: theme.textDim, fontWeight: 500 }}>{t('Giá ước tính')}</span>
                  <div data-testid="qa-ingredients-estimate" style={{ padding: '8px 10px', border: `1px solid ${theme.border}`, borderRadius: 6, background: theme.panel, color: theme.text, fontSize: 13, fontWeight: 600 }}>
                    {((framesModel === 'ltx2_25_22B_msr' ? 15000 : 12000) * framesQuantity).toLocaleString('vi-VN')} VND
                  </div>
                </div>
                <label style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, color: theme.textDim, fontWeight: 500 }}>
                  {t('API Key WanGP (nhập để gửi job vào hàng đợi WanGP Jobs)')}
                  <input
                    type="password"
                    value={wanApiKey}
                    onChange={(e) => {
                      const v = e.target.value;
                      setWanApiKey(v);
                      try { window.localStorage.setItem('bao.wan2gp.apiKey', v); } catch { /* ignore */ }
                    }}
                    placeholder={t('Dán API key WanGP của bạn vào đây...')}
                    style={{ padding: 8, border: `1px solid ${theme.border}`, borderRadius: 6, background: theme.panel, color: theme.text, fontSize: 13 }}
                  />
                </label>
              </div>
              {showIngredientPanel && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8, marginBottom: 10 }}>
                  {([['style', '🎨 Kiểu (ảnh mẫu)'], ['character', '👤 Nhân vật'], ['image', '🖼️ Hình ảnh / Sản phẩm'], ['voice', '🎙️ Giọng nói'], ['video', '🎬 Video'], ['file', '📎 Tệp tải lên']] as const).map(([kind, label]) => (
                    <button key={kind} data-testid={`qa-ingredient-${kind}`} onClick={() => handleIngredientPick(kind)} style={{ padding: '10px 8px', border: `1px solid ${theme.border}`, borderRadius: 6, background: theme.panel, color: theme.text, cursor: 'pointer', fontSize: 12 }}>
                      {t(label)}
                    </button>
                  ))}
                </div>
              )}
              {ingredients.length > 0 ? (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {ingredients.map((ing) => (
                    <span key={ing.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 6px 4px 10px', borderRadius: 999, background: theme.panel, border: `1px solid ${theme.accent}`, color: theme.text, fontSize: 12, fontWeight: 500 }}>
                      {ing.label}
                      <button aria-label={t('Xóa thành phần')} onClick={() => setIngredients((prev) => prev.filter((i) => i.id !== ing.id))} style={{ background: theme.danger, color: '#fff', border: 'none', borderRadius: '50%', width: 16, height: 16, fontSize: 10, lineHeight: 1, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>✕</button>
                    </span>
                  ))}
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: 12, color: theme.textDim }}>{t('Chưa có thành phần nào — bấm “+ Thêm thành phần” để gắn nhân vật/sản phẩm/giọng nói, giữ nhất quán khi tạo video.')}</p>
              )}
              <input
                ref={ingredientInputRef}
                type="file"
                style={{ display: 'none' }}
                accept={pendingIngredientKind === 'voice' ? 'audio/*' : pendingIngredientKind === 'video' ? 'video/*' : pendingIngredientKind === 'file' ? '*/*' : 'image/*'}
                onChange={handleIngredientFile}
              />
            </div>
          )}

          {mode === 'style' && (
            <div style={{ marginBottom: 16 }}>
              <p style={{ margin: '0 0 12px', fontSize: 13, color: theme.textDim }}>{t('Chế độ Không AI: ẩn mọi tùy chọn model trả phí. Chọn 1 trong 99 Video Styles và gắn vào ảnh/clip có sẵn để dựng bằng OpenMontage/FFmpeg trên timeline.')}</p>
              <label style={{ display: 'block', fontSize: 12, color: theme.textDim, marginBottom: 12 }}>
                {t('Danh mục phong cách')}
                <select
                  data-testid="qa-style-category"
                  aria-label="Danh mục Video Style (Quick Action)"
                  value={styleCategory}
                  onChange={(e) => {
                    const category = e.target.value;
                    setStyleCategory(category);
                    const first = VIDEO_STYLES.find((item) => item.category === category);
                    if (first) setVisualStyleId(first.id);
                  }}
                  style={{ display: 'block', width: '100%', marginTop: 6, padding: 8, border: `1px solid ${theme.border}`, borderRadius: 6, background: theme.panel, color: theme.text, fontSize: 13 }}
                >
                  {VIDEO_STYLE_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
                </select>
              </label>
              <label style={{ display: 'block', fontSize: 12, color: theme.textDim }}>
                {t('Phong cách hình ảnh')}
                <select
                  data-testid="qa-style-select"
                  aria-label="Phong cách hình ảnh (99 Video Styles)"
                  value={visualStyleId}
                  onChange={(e) => setVisualStyleId(e.target.value)}
                  style={{ display: 'block', width: '100%', marginTop: 6, padding: 8, border: `1px solid ${theme.border}`, borderRadius: 6, background: theme.panel, color: theme.text, fontSize: 13 }}
                >
                  <option value="">{t('Chưa chọn')}</option>
                  {VIDEO_STYLES.filter((item) => item.category === styleCategory).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
              {selectedStyle && <p style={{ margin: '10px 0 0', fontSize: 12, color: theme.textDim }}><strong style={{ color: theme.text }}>{selectedStyle.name}</strong>{' · '}{selectedStyle.look}</p>}
              <p style={{ margin: '14px 0 8px', fontSize: 12, color: theme.textDim, fontWeight: 600 }}>{t('Media có sẵn (ảnh/video trong chat)?')}</p>
              <label style={{ display: 'block', fontSize: 12, color: theme.textDim, marginBottom: 10 }}>
                {t('Chủ đề video')}
                <input data-testid="qa-style-topic-tab" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={t('Nhập chủ đề để tạo video ngay với phong cách đã chọn…')} style={{ display: 'block', width: '100%', marginTop: 6, padding: '8px 10px', borderRadius: 6, border: `1px solid ${theme.border}`, background: theme.panel, color: theme.text, fontSize: 13, boxSizing: 'border-box' }} />
              </label>
              <button data-testid="qa-style-create-tab" onClick={() => void handleCreateStyleVideo()} disabled={!visualStyleId || !topic.trim() || styleBusy} style={{ padding: '9px 18px', border: 'none', borderRadius: 6, background: visualStyleId && topic.trim() && !styleBusy ? theme.accent : theme.border, color: visualStyleId && topic.trim() && !styleBusy ? theme.onAccent : theme.textDim, cursor: visualStyleId && topic.trim() && !styleBusy ? 'pointer' : 'not-allowed', fontSize: 13, fontWeight: 700 }}>{styleBusy ? t('⏳ Đang tạo video…') : t('🚀 Tạo video ngay')}</button>
              {styleProgress && <p data-testid="qa-style-progress-tab" style={{ margin: '10px 0 0', fontSize: 12, color: theme.accent }}>{styleProgress}</p>}
              {styleResult && (
                <div data-testid="qa-style-result-tab" style={{ marginTop: 12, padding: 12, border: `1px solid ${theme.success}`, borderRadius: 8, background: 'rgba(0,200,0,0.05)' }}>
                  <p style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 600, color: theme.success }}>{t('✅ Video đã sẵn sàng!')}</p>
                  <video src={styleResult.url} controls style={{ width: '100%', maxHeight: 260, borderRadius: 6, background: '#000' }} />
                  <p style={{ margin: '8px 0 0', fontSize: 12, color: theme.textDim }}>{styleResult.name}{styleResult.durationSeconds ? ` · ${styleResult.durationSeconds}s` : ''} — {onGeneratedVideo ? t('Đã lưu vào Media Pool và chèn lên Timeline.') : t('Đã lưu vào Media Pool.')}</p>
                </div>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(90px, 1fr))', gap: 8, maxHeight: 190, overflow: 'auto' }}>
                {assets.filter((a) => a.kind === 'image' || a.kind === 'video').map((asset) => (
                  <button
                    key={asset.id}
                    onClick={() => setStyleMedia(asset)}
                    style={{ padding: 4, border: `1px solid ${styleMedia?.id === asset.id ? theme.accent : theme.border}`, borderRadius: 6, background: styleMedia?.id === asset.id ? 'rgba(0,122,255,0.1)' : 'transparent', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 4 }}
                  >
                    <img src={asset.thumbnail || asset.src} alt={asset.name} style={{ width: '100%', height: 56, objectFit: 'cover', borderRadius: 4 }} />
                    <span style={{ fontSize: 10, color: theme.textDim, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'block' }}>{asset.name}</span>
                  </button>
                ))}
                {assets.filter((a) => a.kind === 'image' || a.kind === 'video').length === 0 && (
                  <p style={{ margin: 0, fontSize: 12, color: theme.textDim }}>{t('Chưa có media nào trong project.')}</p>
                )}
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
                <button onClick={handleSaveStyleMode} disabled={!visualStyleId} style={{ padding: '10px 18px', border: 'none', borderRadius: 6, background: visualStyleId ? theme.accent : theme.border, color: visualStyleId ? theme.onAccent : theme.textDim, cursor: visualStyleId ? 'pointer' : 'not-allowed', fontSize: 12, fontWeight: 600 }}>{t('💾 Lưu phong cách (Không AI)')}</button>
              </div>
            </div>
          )}

          {mode !== 'style' && (<>
          {/* Step 1: Select Assets */}
          <div style={{ marginBottom: 24 }}>
            <h4 style={{ margin: '0 0 12px', fontSize: 14, fontWeight: 600, color: theme.textDim }}>
              {t('Bước 1: Chọn tài sản')} ({config?.needsAssets} {t('ảnh')})
            </h4>
            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${config?.needsAssets ?? 1}, 1fr)`, gap: 12 }}>
              {Array.from({ length: config?.needsAssets ?? 1 }, (_, i) => {
                const asset = selectedAssets[i];
                return (
                  <div key={i} style={{ border: `2px dashed ${asset ? theme.accent : theme.border}`, borderRadius: 8, minHeight: 120, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 12, position: 'relative', background: asset ? 'rgba(0,122,255,0.05)' : 'transparent' }}>
                    <input type="file" accept="image/*,video/*" ref={(el) => { fileInputsRef.current[i] = el; }} style={{ display: 'none' }} onChange={(e) => e.target.files?.[0] && handleFileUpload(i, e.target.files[0])} />
                    {asset ? (
                      <>
                        <img src={asset.thumbnail || asset.src} alt={asset.name} style={{ maxWidth: '100%', maxHeight: 80, borderRadius: 4, objectFit: 'cover' }} />
                        <p style={{ margin: '8px 0 0', fontSize: 12, textAlign: 'center', color: theme.textDim, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{asset.name}</p>
                        <button onClick={() => handleAssetSelect(i, null)} style={{ position: 'absolute', top: 4, right: 4, background: theme.accent, color: theme.onAccent, border: 'none', borderRadius: '50%', width: 20, height: 20, cursor: 'pointer', fontSize: 12, lineHeight: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>✕</button>
                      </>
                    ) : (
                      <>
                        <span style={{ marginBottom: 8, display: 'block' }}>
                          <Icon name="upload" size={28} color={theme.textDim} />
                        </span>
                        <p style={{ margin: 0, fontSize: 13, color: theme.textDim, textAlign: 'center' }}>
                          {t('{label} (click hoặc kéo thả)', { label: assetLabel(i) })}
                        </p>
                        <button onClick={() => fileInputsRef.current[i]?.click()} style={{ marginTop: 8, padding: '6px 12px', background: theme.panelAlt, border: `1px solid ${theme.border}`, borderRadius: 4, color: theme.text, cursor: 'pointer', fontSize: 12 }}>
                          {t('Chọn từ máy')}
                        </button>
                        <p style={{ margin: '8px 0 0', fontSize: 11, color: theme.textDim, textAlign: 'center' }}>
                          {t('Hoặc chọn từ Media Pool bên dưới')}
                        </p>
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Media Pool picker */}
            <details style={{ marginTop: 16 }}>
              <summary style={{ cursor: 'pointer', color: theme.accent, fontSize: 13, fontWeight: 500 }}>{t('📁 Mở Media Pool để chọn tài sản có sẵn')}</summary>
              <div style={{ marginTop: 12, maxHeight: 200, overflow: 'auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(100px, 1fr))', gap: 8 }}>
                {assets.filter((a) => a.kind === 'image' || a.kind === 'video').map((asset) => (
                  <button
                    key={asset.id}
                    onClick={() => {
                      const emptyIndex = selectedAssets.findIndex((a) => a === null);
                      if (emptyIndex >= 0) handleAssetSelect(emptyIndex, asset);
                    }}
                    disabled={!selectedAssets.some((a) => a === null)}
                    style={{
                      padding: 4, border: `1px solid ${selectedAssets.includes(asset) ? theme.accent : theme.border}`, borderRadius: 6,
                      background: selectedAssets.includes(asset) ? 'rgba(0,122,255,0.1)' : 'transparent', cursor: selectedAssets.some((a) => a === null) ? 'pointer' : 'not-allowed', opacity: selectedAssets.some((a) => a === null) ? 1 : 0.5,
                    }}
                  >
                    <img src={asset.thumbnail || asset.src} alt={asset.name} style={{ width: '100%', aspectRatio: '16/9', objectFit: 'cover', borderRadius: 4 }} />
                    <p style={{ margin: '4px 0 0', fontSize: 10, textAlign: 'center', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{asset.name}</p>
                  </button>
                ))}
              </div>
            </details>
          </div>

      {/* Step 1.5: Video topic. Visual style is selected in its own Quick Action. */}
          <div style={{ marginBottom: 24, padding: 16, border: `1px solid ${theme.border}`, borderRadius: 8, background: theme.panelAlt }}>
            <h4 style={{ margin: '0 0 12px', fontSize: 14, fontWeight: 600, color: theme.textDim }}>
              {t('Bước 1.5: Chủ đề video')}
            </h4>
            <label style={{ display: 'block', fontSize: 12, color: theme.textDim, marginBottom: 12 }}>
              {t('Chủ đề video')}
              <input
                data-testid="qa-topic-input"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder={t('Ví dụ: 5 cách tán gái')}
                style={{ display: 'block', width: '100%', marginTop: 6, padding: 8, border: `1px solid ${theme.border}`, borderRadius: 6, background: theme.panel, color: theme.text, fontSize: 13, boxSizing: 'border-box' }}
              />
            </label>
            {selectedStyle && (
              <p data-testid="qa-active-style" style={{ margin: '10px 0 0', fontSize: 12, color: theme.textDim }}>
                {t('Phong cách được chọn riêng trong Quick Action → 99 Video Styles: ')}
                <strong style={{ color: theme.text }}>{selectedStyle.name}</strong>
                {' · '}{selectedStyle.look}
              </p>
            )}
          </div>

          {/* Step 2: Generate Prompt */}
          {config && (
            <div style={{ marginBottom: 24, padding: 16, border: `1px solid ${theme.border}`, borderRadius: 8, background: theme.panelAlt }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <h4 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{t('Bước 2: Sinh prompt biến tấu (OpenRouter)')}</h4>
                {isGenerating && <span style={{ fontSize: 12, color: theme.accent }}>{t('Đang sinh...')}</span>}
              </div>
              {!showPromptEditor ? (
                <button onClick={handleGeneratePrompt} disabled={!canGenerate || isGenerating} style={{
                  width: '100%', padding: '12px 16px', background: canGenerate ? theme.accent : theme.border, color: canGenerate ? theme.onAccent : theme.textDim, border: 'none', borderRadius: 6, cursor: canGenerate ? 'pointer' : 'not-allowed', fontSize: 14, fontWeight: 500,
                }}>
                  {t('🎲 Sinh prompt ngẫu nhiên')}
                </button>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <textarea value={generatedPrompt} onChange={(e) => setGeneratedPrompt(e.target.value)} rows={6} style={{
                    width: '100%', padding: 12, border: `1px solid ${theme.border}`, borderRadius: 6, background: theme.panel, color: theme.text, fontSize: 13, fontFamily: 'monospace', resize: 'vertical', boxSizing: 'border-box',
                  }} placeholder={t('Prompt sẽ xuất hiện ở đây...')} />
                  <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                    <button onClick={handleRegeneratePrompt} disabled={isGenerating} style={{
                      padding: '8px 16px', background: theme.panelAlt, border: `1px solid ${theme.border}`, borderRadius: 6, color: theme.text, cursor: isGenerating ? 'not-allowed' : 'pointer', fontSize: 12,
                    }}>{t('🎲 Đổi biến tấu')}</button>
                    <button onClick={() => handleRenderVideo()} disabled={isGenerating || isRendering || !generatedPrompt.trim()} style={{
                      padding: '8px 16px', background: theme.accent, border: 'none', borderRadius: 6, color: theme.onAccent, cursor: (isGenerating || isRendering || !generatedPrompt.trim()) ? 'not-allowed' : 'pointer', fontSize: 12, fontWeight: 500,
                    }}>{isRendering ? t('⏳ Đang render...') : t('🚀 Render Video ({model})', { model: framesModel === 'ltx2_25_22B_msr' ? 'Wan2GP MSR' : 'LTX-2.5' })}</button>
                  </div>
                </div>
              )}
              {error && <p style={{ margin: '12px 0 0', color: theme.danger, fontSize: 12 }}>{error}</p>}
            </div>
          )}
          </>)}

          {/* Image refs preview */}
          {config && selectedAssets.some((a) => a !== null) && (
            <div style={{ padding: 12, border: `1px solid ${theme.border}`, borderRadius: 8, background: theme.panelAlt }}>
              <h4 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 600, color: theme.textDim }}>{t('Ảnh tham chiếu (image_refs) sẽ gửi theo thứ tự:')}</h4>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {selectedAssets.filter((a): a is AssetRef => a !== null).map((asset, idx) => (
                  <div key={asset.id} style={{ position: 'relative', width: 60, height: 60, borderRadius: 6, overflow: 'hidden', border: `2px solid ${theme.accent}`, background: theme.panel }}>
                    <img src={asset.thumbnail || asset.src} alt={asset.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    <span style={{ position: 'absolute', top: -8, left: -8, background: theme.accent, color: theme.onAccent, borderRadius: '50%', width: 20, height: 20, fontSize: 11, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>{idx + 1}</span>
                    <p style={{ position: 'absolute', bottom: -18, left: 0, right: 0, fontSize: 10, textAlign: 'center', color: theme.textDim, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{assetLabel(idx)}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Render Result */}
          {renderResult && (
            <div style={{ marginTop: 16, padding: 16, border: `1px solid ${theme.success}`, borderRadius: 8, background: 'rgba(0,200,0,0.05)' }}>
              <h4 style={{ margin: '0 0 12px', fontSize: 14, fontWeight: 600, color: theme.success }}>{t('✅ Video đã sẵn sàng!')}</h4>
              <video src={renderResult.url} controls style={{ width: '100%', maxHeight: 300, borderRadius: 6 }} />
              <p style={{ margin: '8px 0 0', fontSize: 12, color: theme.textDim }}>{t('Video đã được thêm vào Media Pool.')}</p>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

export default QuickActionModal;
