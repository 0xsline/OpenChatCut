import { useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { theme } from '../../theme';
import { Icon } from '../icons';
import { generateAgentText } from '../../agent/client';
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
  onClose: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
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

function QuickActionModal({ action, assets, projectId, onClose, t }: QuickActionModalProps) {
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

  const handleRenderVideo = async () => {
    if (!config || !generatedPrompt.trim()) return;
    const filled = selectedAssets.filter((a): a is AssetRef => a !== null);
    if (filled.length < (config.needsAssets ?? 0)) {
      setError(t('Vui lòng chọn đủ {n} tài sản', { n: config.needsAssets }));
      return;
    }
    setIsRendering(true);
    setError(null);
    try {
      const imageRefs = filled.map((a) => a.src);
      const finalPrompt = [
        topic.trim() ? `Chủ đề: ${topic.trim()}` : '',
        selectedStyle ? `Phong cách hình ảnh (${selectedStyle.name}): ${selectedStyle.look}` : '',
        generatedPrompt,
      ].filter(Boolean).join('\n');
      const body = {
        model: 'bao-wan2gp',
        prompt: finalPrompt,
        model_type: 'ltx2_25_22B_msr',
        refImages: imageRefs,
        durationSeconds: 8,
        resolution: '720p',
        ratio: '16:9',
        name: `${t(action.label)} - ${new Date().toLocaleTimeString('vi-VN')}`,
      };
      const response = await fetch('/generate/video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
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

  const canGenerate = selectedAssets.filter((a): a is AssetRef => a !== null).length >= (config?.needsAssets ?? 0);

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
            {error && <p role="alert" style={{ color: theme.danger, fontSize: 12 }}>{error}</p>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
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
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: `1px solid ${theme.border}` }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>{t(action.label)}</h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: theme.textDim, cursor: 'pointer', fontSize: 20, lineHeight: 1, padding: 4 }}>✕</button>
        </div>

        <div style={{ padding: 20 }}>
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
                    <button onClick={handleRenderVideo} disabled={isGenerating || isRendering || !generatedPrompt.trim()} style={{
                      padding: '8px 16px', background: theme.accent, border: 'none', borderRadius: 6, color: theme.onAccent, cursor: (isGenerating || isRendering || !generatedPrompt.trim()) ? 'not-allowed' : 'pointer', fontSize: 12, fontWeight: 500,
                    }}>{isRendering ? t('⏳ Đang render...') : t('🚀 Render Video (LTX-2.5 MSR)')}</button>
                  </div>
                </div>
              )}
              {error && <p style={{ margin: '12px 0 0', color: theme.danger, fontSize: 12 }}>{error}</p>}
            </div>
          )}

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
