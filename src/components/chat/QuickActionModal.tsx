import { useState, useRef, useEffect, type ChangeEvent } from 'react';
import { createPortal } from 'react-dom';
import { theme } from '../../theme';
import { Icon } from '../icons';
import { generateAgentText } from '../../agent/client';
import type { QuickAction } from './chatPanelPresets';
import { VIDEO_STYLE_CATEGORIES, VIDEO_STYLES } from '../../library/videoStyleCatalog';
import wanCatalog from '../../library/wanVideoCatalog.json';
import { publishedVideoRate } from '../../library/wanVideoPricing';
import './QuickActionModal.css';

interface AssetRef {
  id: string;
  name: string;
  kind: string;
  src: string;
  thumbnail?: string;
}

interface FrameModelSchema {
  modelType: string; name: string; fps: number; frameStep: number; frameOffset: number;
  frameMin: number; frameMax: number; minSeconds: number; maxSeconds: number; slidingWindow: boolean;
  durationLimitSource?: 'model' | 'wangp'; defaultSeconds?: number;
  resolutions: Array<{ label: string; value: string; tier: string }>;
}
interface IngredientModelSchema extends FrameModelSchema {
  singleReference: boolean; multipleReferences: boolean; supportsBackground: boolean; supportsReference: boolean;
  supportsAudioReference: boolean; supportsVideoReference: boolean;
  maxReferences: number | null; maxSubjects: number | null; maxAudioReferences: number | null; maxVideoReferences: number | null;
  modes: Array<{ label: string; value: string }>; audioModes: Array<{ label: string; value: string }>; videoModes: Array<{ label: string; value: string }>;
}
function wholeDurationBounds(model?: FrameModelSchema) {
  const min = Math.max(1, Math.ceil((model?.minSeconds ?? 1) - 1e-8));
  const max = Math.max(min, Math.floor((model?.maxSeconds ?? 1) + 1e-8));
  return { min, max };
}
function wholeDuration(value: number, model: FrameModelSchema) {
  const { min, max } = wholeDurationBounds(model);
  return Math.min(max, Math.max(min, Math.round(value)));
}
interface WanVideoConfig { frameModels: FrameModelSchema[]; ingredientModels: IngredientModelSchema[]; pricing?: {version?: string; models?: Array<{modality:string; rates:Array<{family:string;resolution:string;unit:string;price_usd:number}>}>} }
const WAN_CONFIG_KEY = 'bao.quickaction.video-model-config:v3';
function readWanConfigCache(): WanVideoConfig | null {
  try {
    const raw = JSON.parse(localStorage.getItem(WAN_CONFIG_KEY) || 'null');
    if (!raw?.config || Date.now() - Number(raw.savedAt) > 24 * 60 * 60_000) return null;
    return { ...raw.config, pricing: raw.config.pricing ?? (wanCatalog as WanVideoConfig).pricing } as WanVideoConfig;
  } catch { return null; }
}
interface QuickActionModalProps {
  action: QuickAction;
  assets: AssetRef[];
  projectId: string;
  initialMode?: 'frames' | 'ingredients';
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

function QuickActionModal({ action, assets, projectId, initialMode, onClose, t, onGeneratedVideo }: QuickActionModalProps) {
  const config = action.generateConfig;
  const savedStyle = readSavedVideoStyle(projectId);
  const [selectedAssets, setSelectedAssets] = useState<(AssetRef | null)[]>(
    Array(Math.max(config?.needsAssets ?? 0, 2)).fill(null)
  );
  const [prompt, setPrompt] = useState<string>('');
  const [isRendering, setIsRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [renderResult, setRenderResult] = useState<{ url: string; name: string; imported: boolean } | null>(null);
  const [renderStatus, setRenderStatus] = useState<string | null>(null);
  const [mode, setMode] = useState<'frames' | 'ingredients' | 'style'>(initialMode ?? 'frames');
  const [framesQuantity, setFramesQuantity] = useState<number>(1);
  const [wanConfig, setWanConfig] = useState<WanVideoConfig | null>(() => readWanConfigCache() ?? wanCatalog as WanVideoConfig);
  const [isLoadingWanConfig, setIsLoadingWanConfig] = useState(true);
  const [wanConfigVerified, setWanConfigVerified] = useState(false);
  const [publishedPricing, setPublishedPricing] = useState<WanVideoConfig["pricing"]>();
  const [wanConfigError, setWanConfigError] = useState<string | null>(null);
  const [frameModelType, setFrameModelType] = useState('ltx2_25_22B_distilled');
  const [frameAspect, setFrameAspect] = useState('16:9');
  const [styleCategory, setStyleCategory] = useState<string>(savedStyle?.styleCategory ?? VIDEO_STYLE_CATEGORIES[0]);
  const [visualStyleId, setVisualStyleId] = useState<string>(savedStyle?.visualStyleId ?? '');
  const selectedStyle = VIDEO_STYLES.find((style) => style.id === visualStyleId) ?? null;
  const [framesResolution, setFramesResolution] = useState<string>('1280x704');
  const [ingredientModelType, setIngredientModelType] = useState('');
  const [ingredientResolution, setIngredientResolution] = useState<string>('1280x704');
  const [ingredientDuration, setIngredientDuration] = useState<number>(6);
  const [framesDuration, setFramesDuration] = useState<number>(8);
  const [framesQuote, setFramesQuote] = useState<{ priceUsd: number; pricingVersion?: string; requestKey: string } | null>(null);
  const [isQuoting, setIsQuoting] = useState(false);
  const [quoteFailed, setQuoteFailed] = useState(false);
  const [ingredientQuote, setIngredientQuote] = useState<{ priceUsd: number; pricingVersion?: string; requestKey: string } | null>(null);
  type FlowIngredientKind = 'background' | 'character' | 'image' | 'voice' | 'video' | 'file';
  interface FlowIngredient { id: string; kind: FlowIngredientKind; label: string; asset?: AssetRef }

  // Persist ingredients per project
  const ingredientsStorageKey = `bao.quickaction.ingredients:${projectId}`;
  const [ingredients, setIngredients] = useState<FlowIngredient[]>(() => {
    try {
      const saved = window.localStorage.getItem(ingredientsStorageKey);
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });

  // Save ingredients to localStorage on change
  const setIngredientsPersisted = (updater: FlowIngredient[] | ((prev: FlowIngredient[]) => FlowIngredient[])) => {
    setIngredients((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      try { window.localStorage.setItem(ingredientsStorageKey, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };
    const [pendingIngredientKind, setPendingIngredientKind] = useState<'background' | 'character' | 'image' | 'voice' | 'video' | null>(null);
  const [styleBusy, setStyleBusy] = useState(false);
  const [styleProgress, setStyleProgress] = useState<string | null>(null);
  const [styleResult, setStyleResult] = useState<{ url: string; name: string; durationSeconds?: number } | null>(null);
  const ingredientInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputsRef = useRef<(HTMLInputElement | null)[]>([]);

  // framePrompt: chỉ prompt người dùng nhập, KHÔNG bao gồm style hay ingredients
  const framePrompt = prompt.trim();
  const selectedFrameModel = wanConfig?.frameModels.find((model) => model.modelType === frameModelType) ?? wanConfig?.frameModels[0];
  const frameVideoLength = selectedFrameModel
    ? Math.max(selectedFrameModel.frameMin, Math.min(selectedFrameModel.frameMax, Math.ceil((framesDuration * selectedFrameModel.fps - selectedFrameModel.frameOffset) / selectedFrameModel.frameStep - 1e-8) * selectedFrameModel.frameStep + selectedFrameModel.frameOffset))
    : Math.max(17, Math.round((framesDuration * 24 - 1) / 8) * 8 + 1);
  const frameResolutions = selectedFrameModel?.resolutions ?? [];
  const frameAspectForResolution = (choice?: FrameModelSchema['resolutions'][number]) => {
    const named = choice?.label.match(/\b\d{1,2}:\d{1,2}\b/)?.[0];
    if (named) return named;
    const dimensions = choice?.value.match(/^(\d+)x(\d+)$/i);
    if (!dimensions) return '';
    const width = Number(dimensions[1]), height = Number(dimensions[2]);
    if (!width || !height) return '';
    const standard = ['16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3', '21:9'];
    const close = standard.find((ratio) => {
      const [w, h] = ratio.split(':').map(Number);
      return Math.abs(width / height - w / h) / (w / h) < 0.025;
    });
    if (close) return close;
    const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;
    const divisor = gcd(width, height);
    return String(width / divisor) + ':' + String(height / divisor);
  };
  const selectedFrameResolution = frameResolutions.find((item) => item.value === framesResolution);
  const selectedFrameAspect = frameAspectForResolution(selectedFrameResolution) || frameAspect;
  const frameAspects = Array.from(new Set(frameResolutions.map((item) => frameAspectForResolution(item)).filter(Boolean)));
  const visibleFrameResolutions = frameResolutions.filter((item) => !frameAspects.length || frameAspectForResolution(item) === frameAspect);
  const frameOutputSeconds = frameVideoLength / (selectedFrameModel?.fps ?? 24);
  const frameQuoteRequestKey = JSON.stringify({ quantity: framesQuantity, modelType: selectedFrameModel?.modelType ?? frameModelType, resolution: framesResolution, ratio: frameAspect, videoLength: frameVideoLength });
  const hasCurrentFrameQuote = framesQuote?.requestKey === frameQuoteRequestKey;
  const ingredientPrompt = prompt.trim() + (ingredients.length ? ' Ingredients: ' + ingredients.map((i) => i.label).join(', ') : '');
  const ingredientModel = wanConfig?.ingredientModels.find((model) => model.modelType === ingredientModelType) ?? wanConfig?.ingredientModels[0];
  const ingredientAspect = frameAspectForResolution(ingredientModel?.resolutions.find((item) => item.value === ingredientResolution));
  const ingredientAspects = Array.from(new Set((ingredientModel?.resolutions ?? []).map(frameAspectForResolution).filter(Boolean)));
  const ingredientResolutions = (ingredientModel?.resolutions ?? []).filter((item) => !ingredientAspect || frameAspectForResolution(item) === ingredientAspect);
  const ingredientVideoLength = ingredientModel
    ? Math.max(ingredientModel.frameMin, Math.min(ingredientModel.frameMax, Math.ceil((ingredientDuration * ingredientModel.fps - ingredientModel.frameOffset) / ingredientModel.frameStep - 1e-8) * ingredientModel.frameStep + ingredientModel.frameOffset))
    : Math.max(17, Math.round((ingredientDuration * 24 - 1) / 8) * 8 + 1);
  const ingredientReferencePaths = ingredients.filter((i) => ['background', 'image', 'character'].includes(i.kind) && i.asset).map((i) => i.asset!.src);
  const ingredientVideoReferencePaths = ingredients.filter((i) => i.kind === 'video' && i.asset).map((i) => i.asset!.src);
  const ingredientAudioReferencePaths = ingredients.filter((i) => i.kind === 'voice' && i.asset).map((i) => i.asset!.src);
  const hasBackgroundIngredient = ingredients.some((i) => i.kind === 'background' && i.asset);
  const ingredientMode = hasBackgroundIngredient && ingredientModel?.supportsBackground ? (ingredientModel.modes.find((item) => item.value.includes("K") && item.value.includes("I"))?.value ?? "") : (ingredientModel?.modes.find((item) => item.value.includes("I") && !item.value.includes("K"))?.value ?? ingredientModel?.modes.find((item) => item.value !== "")?.value ?? "");
  const ingredientModeLabel = ingredientModel?.modes.find((item) => item.value === ingredientMode)?.label ?? "Image references";
  const hasDedicatedBackgroundMode = ingredientModel?.modes.some((item) => item.value.includes("K") || /background|landscape/i.test(item.label)) ?? false;
  const ingredientReferenceTotal = ingredientReferencePaths.length + ingredientVideoReferencePaths.length + ingredientAudioReferencePaths.length;
  const ingredientQuoteRequestKey = JSON.stringify({ quantity: framesQuantity, modelType: ingredientModel?.modelType ?? ingredientModelType, resolution: ingredientResolution, videoLength: ingredientVideoLength, refs: ingredientReferencePaths, videoRefs: ingredientVideoReferencePaths, audioRefs: ingredientAudioReferencePaths, mode: ingredientMode });
  const hasCurrentIngredientQuote = ingredientQuote?.requestKey === ingredientQuoteRequestKey;
  const hasImageIngredients = ingredientReferenceTotal > 0;
  const ingredientSubjectCount = ingredients.filter((i) => ['image', 'character'].includes(i.kind) && i.asset).length;
  const ingredientBackgroundCount = ingredients.filter((i) => i.kind === 'background' && i.asset).length;
  const ingredientCountValid = (!ingredientReferencePaths.length || (!ingredientModel?.singleReference || ingredientReferencePaths.length === 1) && (ingredientModel?.maxReferences == null || ingredientReferencePaths.length <= ingredientModel.maxReferences)) &&
    (!ingredientVideoReferencePaths.length || (ingredientModel?.supportsVideoReference && ingredientVideoReferencePaths.length <= (ingredientModel.maxVideoReferences ?? 3))) &&
    (!ingredientAudioReferencePaths.length || (ingredientModel?.supportsAudioReference && ingredientAudioReferencePaths.length <= (ingredientModel.maxAudioReferences ?? 3))) &&
    (!ingredientModel?.maxSubjects || ingredientSubjectCount <= ingredientModel.maxSubjects) &&
    ingredientBackgroundCount <= (ingredientModel?.supportsBackground ? 1 : 0) && ingredientReferenceTotal > 0;

  useEffect(() => {
    let cancelled = false;
    const refreshPricing = async () => {
      try {
        const response = await fetch('/generate/video-pricing', { credentials: 'same-origin', signal: AbortSignal.timeout(10000) });
        if (!response.ok) return;
        const data = await response.json() as { pricing?: WanVideoConfig['pricing'] };
        if (!cancelled && data.pricing?.models?.some((m) => m.modality === 'video' && m.rates?.length)) setPublishedPricing(data.pricing);
      } catch { /* The last published snapshot remains available offline. */ }
    };
    void refreshPricing();
    const timer = window.setInterval(() => { void refreshPricing(); }, 300_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadWanSchema = async () => {
      setIsLoadingWanConfig(true);
      setWanConfigVerified(false);
      setWanConfigError(null);
      try {
        const response = await fetch('/generate/video-models', { headers: { Accept: 'application/json' }, credentials: 'same-origin' });
        const payload = await response.json() as WanVideoConfig & { error?: string };
        if (!response.ok) throw new Error(payload.error || 'HTTP ' + response.status);
        if (!Array.isArray(payload.frameModels) || !Array.isArray(payload.ingredientModels) || payload.frameModels.length === 0) {
          throw new Error('WanGP không trả về danh sách model hợp lệ.');
        }
        if (cancelled) return;
        setWanConfig({ ...payload, pricing: payload.pricing ?? (wanCatalog as WanVideoConfig).pricing });
        setWanConfigVerified(true);
        try { localStorage.setItem(WAN_CONFIG_KEY, JSON.stringify({ config: payload, savedAt: Date.now() })); } catch { /* local cache is optional */ }
        const frameDefault = payload.frameModels.find((model) => model.modelType === frameModelType) ?? payload.frameModels[0];
        if (frameDefault) {
          setFrameModelType((current) => payload.frameModels.some((model) => model.modelType === current) ? current : frameDefault.modelType);
          const frameChoice = frameDefault.resolutions.find((item) => item.value === framesResolution) ?? frameDefault.resolutions[0];
          if (frameChoice) {
            setFramesResolution((current) => frameDefault.resolutions.some((item) => item.value === current) ? current : frameChoice.value);
            setFrameAspect(frameAspectForResolution(frameChoice) || '16:9');
          }
          setFramesDuration((current) => wholeDuration(frameDefault.defaultSeconds ?? current, frameDefault));
        }
        const ingredientDefault = payload.ingredientModels.find((model) => model.modelType === ingredientModelType)
          ?? payload.ingredientModels.find((model) => model.modelType === 'ltx2_25_22B_msr')
          ?? payload.ingredientModels[0];
        if (ingredientDefault) {
          setIngredientModelType((current) => payload.ingredientModels.some((model) => model.modelType === current) ? current : ingredientDefault.modelType);
          const choice = ingredientDefault.resolutions.find((item) => item.value === ingredientResolution) ?? ingredientDefault.resolutions[0];
          if (choice) setIngredientResolution((current) => ingredientDefault.resolutions.some((item) => item.value === current) ? current : choice.value);
          setIngredientDuration((current) => wholeDuration(ingredientDefault.defaultSeconds ?? current, ingredientDefault));
        }
      } catch (loadError) {
        if (!cancelled) setWanConfigError(loadError instanceof Error ? loadError.message : String(loadError));
      } finally {
        if (!cancelled) setIsLoadingWanConfig(false);
      }
    };
    void loadWanSchema();
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (!selectedFrameModel) return;
    if (!selectedFrameModel.resolutions.some((item) => item.value === framesResolution) && selectedFrameModel.resolutions[0]) setFramesResolution(selectedFrameModel.resolutions[0].value);
    setFramesDuration((value) => wholeDuration(value, selectedFrameModel));
  }, [selectedFrameModel?.modelType]);
  useEffect(() => {
    if (!ingredientModel) return;
    if (!ingredientModel.resolutions.some((item) => item.value === ingredientResolution) && ingredientModel.resolutions[0]) setIngredientResolution(ingredientModel.resolutions[0].value);
    setIngredientDuration((value) => wholeDuration(value, ingredientModel));
    if ((!ingredientModel.supportsReference && ingredientReferencePaths.length) || (!ingredientModel.supportsVideoReference && ingredientVideoReferencePaths.length) || (!ingredientModel.supportsAudioReference && ingredientAudioReferencePaths.length)) setIngredientsPersisted([]);
  }, [ingredientModel?.modelType]);
  useEffect(() => {
    if (frameAspects.length && !frameAspects.includes(frameAspect)) setFrameAspect(frameAspects[0]);
  }, [selectedFrameModel?.modelType, frameAspects.join(','), frameAspect]);

  useEffect(() => {
    if (mode !== 'frames' || isRendering || !selectedFrameModel) return;
    const timer = window.setTimeout(() => { void handleGetFrameQuote(); }, 450);
    return () => window.clearTimeout(timer);
  }, [mode, frameQuoteRequestKey, wanConfigVerified, publishedPricing]);

  useEffect(() => {
    if (mode !== 'ingredients' || isRendering || !ingredientModel) return;
    const timer = window.setTimeout(() => { void handleGetIngredientQuote(); }, 450);
    return () => window.clearTimeout(timer);
  }, [mode, ingredientQuoteRequestKey, hasImageIngredients, wanConfigVerified]);

  const assetLabel = (index: number) => config?.assetLabels?.[index] ?? `Ảnh ${index + 1}`;

  const handleAssetSelect = (index: number, asset: AssetRef | null) => {
    const next = [...selectedAssets];
    next[index] = asset;
    setSelectedAssets(next);
  };

  const handleFileUpload = async (index: number, file: File) => {
    if (!file.type.startsWith('image/')) {
      setError(t('WanGP Khung hình chỉ nhận ảnh tham chiếu; hãy chọn file ảnh.'));
      return;
    }
    const formData = new FormData();
    formData.append('file', file);
    try {
      const response = await fetch('/upload', { method: 'POST', body: formData });
      const result = await response.json();
      if (result.path) {
        const newAsset: AssetRef = {
          id: `upload-${Date.now()}-${index}`,
          name: file.name,
          kind: 'image',
          src: result.path,
          thumbnail: result.path,
        };
        handleAssetSelect(index, newAsset);
      }
    } catch (err) {
      setError(t('Tải lên thất bại: {msg}', { msg: String(err) }));
    }
  };

  const publishedQuote = (modelType: string, modelName: string, resolution: string, frames: number, fps: number) => {
    const snapshotPricing = (wanCatalog as WanVideoConfig).pricing;
    const currentPricing = publishedPricing ?? wanConfig?.pricing;
    const liveRate = publishedVideoRate(currentPricing, modelType, modelName, resolution);
    const rate = liveRate ?? publishedVideoRate(snapshotPricing, modelType, modelName, resolution);
    if (rate == null || !Number.isFinite(fps) || fps <= 0) throw new Error('Chưa có giá công bố cho cấu hình này.');
    return { price_usd: Math.round(frames / fps * rate * 100000) / 100000, pricing_version: liveRate != null ? currentPricing?.version : snapshotPricing?.version };
  };
  const requestWanEstimate = async (body: Record<string, unknown>) => {
    const response = await fetch('/generate/video-estimate', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      credentials: 'same-origin', body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
    });
    const result = await response.json() as { price_usd?: number; pricing_version?: string; error?: string };
    if (!response.ok) throw new Error(result.error || 'HTTP ' + response.status);
    if (typeof result.price_usd !== 'number' || !Number.isFinite(result.price_usd)) throw new Error('WanGP không trả về báo giá hợp lệ.');
    return { price_usd: result.price_usd, pricing_version: result.pricing_version };
  };
  const requestFrameQuote = async (estimatePrompt: string) => {
    try {
      if (!wanConfigVerified) throw new Error('Schema đang dùng bản tải sẵn');
      return await requestWanEstimate({
        prompt: estimatePrompt || 'Video generation estimate',
        model_type: selectedFrameModel?.modelType ?? frameModelType,
        resolution: framesResolution,
        durationSeconds: frameOutputSeconds,
      });
    } catch {
      return publishedQuote(selectedFrameModel?.modelType ?? frameModelType, selectedFrameModel?.name ?? '', framesResolution, frameVideoLength, selectedFrameModel?.fps ?? 24);
    }
  };
  const handleGetFrameQuote = async () => {

    setIsQuoting(true);
    setQuoteFailed(false);
    setError(null);
    try {
      const quote = await requestFrameQuote(framePrompt || 'Video generation estimate');
      setFramesQuote({ priceUsd: quote.price_usd, pricingVersion: quote.pricing_version, requestKey: frameQuoteRequestKey });
    } catch (quoteError) {
      setQuoteFailed(true);
      setFramesQuote(null);
      setError(t('Không lấy được báo giá WanGP nên chưa thể gửi job: {msg}', { msg: quoteError instanceof Error ? quoteError.message : String(quoteError) }));
    } finally {
      setIsQuoting(false);
    }
  };

  const requestIngredientQuote = async (estimatePrompt: string) => {
    try {
      if (!wanConfigVerified) throw new Error('Schema đang dùng bản tải sẵn');
      return await requestWanEstimate({
        prompt: estimatePrompt || 'Video generation estimate',
        model_type: ingredientModel?.modelType ?? ingredientModelType,
        resolution: ingredientResolution,
        durationSeconds: ingredientVideoLength / (ingredientModel?.fps ?? 24),
        refImagePaths: ingredientReferencePaths,
        refVideoPaths: ingredientVideoReferencePaths,
        refAudioPaths: ingredientAudioReferencePaths,
      });
    } catch {
      return publishedQuote(ingredientModel?.modelType ?? ingredientModelType, ingredientModel?.name ?? '', ingredientResolution, ingredientVideoLength, ingredientModel?.fps ?? 24);
    }
  };
  const handleGetIngredientQuote = async () => {

    setIsQuoting(true);
    setQuoteFailed(false);
    setError(null);
    try {
      const quote = await requestIngredientQuote(ingredientPrompt || 'Video generation estimate');
      setIngredientQuote({ priceUsd: quote.price_usd, pricingVersion: quote.pricing_version, requestKey: ingredientQuoteRequestKey });
    } catch (quoteError) {
      setQuoteFailed(true);
      setIngredientQuote(null);
      setError(t('Không lấy được báo giá WanGP nên chưa thể gửi job: {msg}', { msg: quoteError instanceof Error ? quoteError.message : String(quoteError) }));
    } finally {
      setIsQuoting(false);
    }
  };

  const handleRenderVideo = async (override?: { prompt?: string; imageRefs?: string[]; modelType?: string; ratio?: string; quantity?: number }) => {
    if (!config) return;
    const basePrompt = override?.prompt ?? prompt;
    if (!basePrompt.trim()) { setError(t('Vui lòng nhập prompt trước khi gửi job')); return; }
    if (mode === 'frames' && !selectedAssets[0]) {
      setError(t('Khung hình cần có ảnh bắt đầu.'));
      return;
    }
    if (mode === 'ingredients' && !hasImageIngredients) {
      setError(t('Thêm ít nhất một thành phần mà model đang chọn hỗ trợ.'));
      return;
    }
    if (mode === 'ingredients' && (ingredients.filter((i) => ['image', 'character'].includes(i.kind) && i.asset).length > 4 || ingredients.filter((i) => i.kind === 'background' && i.asset).length > 1 || (ingredients.some((i) => i.kind === 'background' && i.asset) && !ingredients.some((i) => ['image', 'character'].includes(i.kind) && i.asset)))) {
      setError(t('MSR nhận 1–4 ảnh nhân vật/sản phẩm; có thể thêm tối đa 1 ảnh bối cảnh và ảnh bối cảnh phải đi cùng ít nhất 1 ảnh chủ thể.'));
      return;
    }
    if (mode === 'frames' && !hasCurrentFrameQuote) {
      setError(t('Báo giá đã thiếu hoặc thay đổi. Hãy lấy lại giá trước khi xác nhận gửi job.'));
      return;
    }
    if (mode === 'ingredients' && !hasCurrentIngredientQuote) {
      setError(t('Báo giá đã thiếu hoặc thay đổi. Hãy lấy lại giá trước khi xác nhận gửi job.'));
      return;
    }
    setIsRendering(true);
    setError(null);
    setRenderStatus(null);
    try {
      const backgroundRefs = mode === 'ingredients'
        ? ingredients.filter((i) => i.kind === 'background' && i.asset).map((i) => i.asset!.src)
        : [];
      const subjectRefs = mode === 'ingredients'
        ? ingredients.filter((i) => (i.kind === 'image' || i.kind === 'character') && i.asset).map((i) => i.asset!.src)
        : [];
      const imageRefs = override?.imageRefs ?? [...backgroundRefs, ...subjectRefs];
      const ingredientTokens = mode === 'ingredients' && ingredients.length > 0
        ? `Thành phần cần giữ nhất quán: ${ingredients.map((i) => `@${i.label}`).join(', ')}`
        : '';
      const finalPrompt = [
        basePrompt,
        ingredientTokens,
      ].filter(Boolean).join('\n');
      if (mode === 'frames') {
        const latestQuote = await requestFrameQuote(finalPrompt);
        if (Math.abs(latestQuote.price_usd - (framesQuote?.priceUsd ?? Number.NaN)) > 0.000001) {
          setFramesQuote(null);
          setError(t('Giá API vừa thay đổi; chưa gửi job. Hãy lấy báo giá mới rồi xác nhận lại.'));
          return;
        }
      }
      if (mode === 'ingredients') {
        const latestQuote = await requestIngredientQuote(ingredientPrompt);
        if (Math.abs(latestQuote.price_usd - (ingredientQuote?.priceUsd ?? Number.NaN)) > 0.000001) {
          setIngredientQuote(null);
          setError(t('Giá API vừa thay đổi; chưa gửi job. Hãy lấy báo giá mới rồi xác nhận lại.'));
          return;
        }
      }
      // Chỉ mode WanGP (MSR), không có local-vps
      const quotePriceUsd = mode === 'ingredients' ? (ingredientQuote?.priceUsd ?? 0) : (framesQuote?.priceUsd ?? 0);
      const estimatedCostUsd = quotePriceUsd * framesQuantity;
      const confirmed = window.confirm(
        `Sắp gửi ${framesQuantity} job WanGP.\n` +
        `Ước tính chi phí: $${estimatedCostUsd.toFixed(4)} USD (${(estimatedCostUsd * 25000).toLocaleString('vi-VN')} VNĐ).\n` +
        `Job có thể chờ hàng đợi GPU lên đến 24h.\n\nTiếp tục gửi job?`
      );
      if (!confirmed) { setIsRendering(false); return; }

      for (let qi = 0; qi < framesQuantity; qi++) {
        const isFrames = mode === 'frames';
        const body = {
          model: 'bao-wan2gp',
          generationMode: isFrames ? 'frames' : 'ingredients',
          prompt: finalPrompt,
          model_type: isFrames ? (selectedFrameModel?.modelType ?? frameModelType) : (ingredientModel?.modelType ?? ingredientModelType),
          refImagePaths: isFrames ? [] : imageRefs,
          refVideoPaths: isFrames ? [] : ingredientVideoReferencePaths,
          refAudioPaths: isFrames ? [] : ingredientAudioReferencePaths,
          firstFramePath: isFrames ? selectedAssets[0]?.src : undefined,
          lastFramePath: isFrames ? selectedAssets[1]?.src || undefined : undefined,
          settings: isFrames ? undefined : { video_prompt_type: hasBackgroundIngredient ? 'KI' : 'I' },
          durationSeconds: isFrames ? framesDuration : ingredientDuration,
          resolution: isFrames ? framesResolution : ingredientResolution,
          ratio: isFrames ? selectedFrameAspect : '16:9',
          name: `${t(action.label)} - ${new Date().toLocaleTimeString('vi-VN')}`,
        };
        const response = await fetch('/generate/video', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...body, name: framesQuantity > 1 ? `${body.name} (${qi + 1}/${framesQuantity})` : body.name }),
        });
        if (!response.ok) {
          const err = await response.json();
          throw new Error(err.error || `HTTP ${response.status}`);
        }
        const result = await response.json();
        const jobId = result.operationId || result.id;
        if (!jobId) throw new Error(t('API đã nhận yêu cầu nhưng không trả operationId; kiểm tra WanGP Jobs trước khi gửi lại.'));
        const jobName = framesQuantity > 1 ? `${body.name} (${qi + 1}/${framesQuantity})` : body.name;
        setRenderStatus(t('Đã tạo job {n}/{total}; đang chờ WanGP. Mã job: {id}', { n: qi + 1, total: framesQuantity, id: jobId }));
        const videoUrl = await pollVideoJob(jobId);

        // If ingredients mode and there's a voice ingredient, combine video + audio
        let finalVideoUrl = videoUrl;
        let finalJobName = jobName;
        if (mode === 'ingredients') {
          const voiceIngredient = ingredients.find((i) => i.kind === 'voice' && i.asset);
          if (voiceIngredient?.asset) {
            setRenderStatus(t('Đang ghép video với giọng nói…'));
            try {
              const assembleResponse = await fetch('/generate/style-assemble', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  name: `${t(action.label)} - ${new Date().toLocaleTimeString('vi-VN')}`,
                  scenes: [{ video: videoUrl, audio: voiceIngredient.asset.src }],
                }),
              });
              if (assembleResponse.ok) {
                const assembledData = await assembleResponse.json();
                finalVideoUrl = assembledData.url;
                finalJobName = `${jobName} (có giọng nói)`;
              }
            } catch (assembleError) {
              setError(t('Ghép video với giọng nói thất bại, dùng video gốc: {msg}', { msg: String(assembleError) }));
            }
          }
        }

        let imported = false;
        if (onGeneratedVideo) {
          try { await onGeneratedVideo(finalVideoUrl, finalJobName); imported = true; }
          catch (importError) { setError(t('Video đã render nhưng chưa nhập được vào Media Pool/Timeline: {msg}', { msg: String(importError) })); }
        }
        setRenderResult({ url: finalVideoUrl, name: finalJobName, imported });
        setRenderStatus(t('Job {n}/{total} đã hoàn tất.', { n: qi + 1, total: framesQuantity }));
      }
    } catch (err) {
      setError(t('Render thất bại: {msg}', { msg: String(err) }));
    } finally {
      setIsRendering(false);
    }
  };

  const pollVideoJob = async (jobId: string): Promise<string> => {
    // WanGP queue may wait up to 24h; avoid a false 15-minute failure that
    // encourages submission of a duplicate paid job.
    const deadline = Date.now() + 24 * 60 * 60_000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 30_000));
      let terminalError: Error | null = null;
      try {
        // Job status is served by POST /generate/progress (generation jobs store);
        // there is no /generate/video/status route on the server.
        const response = await fetch('/generate/progress', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'status', jobIds: [jobId], target: 'generation' }),
        });
        if (!response.ok) continue;
        const data = await response.json().catch(() => ({}));
        const report = (data.reports ?? []).find((r: { jobId?: string }) => r.jobId === jobId) ?? data.reports?.[0];
        if (!report) continue;
        if (report.status !== 'succeeded' && !['failed', 'not_found'].includes(report.status)) {
          setRenderStatus(t('WanGP job {id}: {status}', { id: jobId, status: String(report.phase || report.status || 'queued') }));
        }
        if (report.status === 'succeeded') {
          const path = report.result?.path || report.pendingDownloadUrl || report.resultUrls?.[0];
          // Keep editor-local paths ("/media/uploads/...") relative: the
          // style-assemble plugin resolves them from disk; absolutizing them
          // would force an unauthenticated HTTP fetch back into this server.
          if (path) return path;
          terminalError = new Error('Job succeeded without a downloadable result');
        }
        if (['failed', 'not_found'].includes(report.status)) {
          terminalError = new Error(report.error || `Job ${report.status}`);
        }
      } catch {
        // Continue polling
      }
      if (terminalError) throw terminalError;
    }
    throw new Error(t('Đã hết 24 giờ chờ trong giao diện. Job WanGP có thể vẫn còn trong hàng đợi; hãy kiểm tra WanGP Jobs trước khi gửi lại.'));
  };

  // Full 99-style video pipeline: topic + chosen style → LLM scene breakdown →
  // per-scene TTS narration + WanGP video generation → server MP4 assembly →
  // Media Pool + Timeline insertion via onGeneratedVideo.
  const handleSaveStyleMode = () => {
    if (!selectedStyle) { setError(t('Vui lòng chọn 1 phong cách trong 99 Video Styles')); return; }
    try {
      window.localStorage.setItem(`bao.video-style.selection:${projectId}`, JSON.stringify({ styleCategory: selectedStyle.category, visualStyleId: selectedStyle.id }));
      window.dispatchEvent(new Event('bao-video-style-changed'));
      onClose();
    } catch (err) {
      setError(t('Không lưu được phong cách: {msg}', { msg: String(err) }));
    }
  };
  const handleCreateStyleVideo = async () => {
    if (!selectedStyle) { setError(t('Vui lòng chọn 1 phong cách trong 99 Video Styles')); return; }
    setStyleBusy(true);
    setError(null);
    setStyleResult(null);
    try {
      setStyleProgress(t('Bước 1/3: LLM chia kịch bản theo phong cách {name}…', { name: selectedStyle.name }));
      const llmText = await generateAgentText({
        system: `Bạn là đạo diễn video. Phong cách hình ảnh BẮT BUỘC: ${selectedStyle.name} — ${selectedStyle.look}. Tạo 3 cảnh ngắn liên tục thể hiện phong cách này. Trả về DUY NHẤT một mảng JSON, không thêm chữ nào khác: [{"prompt":"mô tả hình ảnh và chuyển động của cảnh bằng tiếng Anh cho model video, tuân thủ đúng phong cách trên","narration":"lời dẫn tiếng Việt cho cảnh, tối đa 25 từ"}]`,
        prompt: `Tạo video demo phong cách ${selectedStyle.name}`,
        maxOutputTokens: 2000,
      });
      let parsed: Array<{ prompt?: string; narration?: string }> = [];
      try {
        const match = llmText?.match(/\[[\s\S]*\]/);
        if (match) parsed = JSON.parse(match[0]) as Array<{ prompt?: string; narration?: string }>;
      } catch { parsed = []; }
      const scenes = (Array.isArray(parsed) ? parsed : [])
        .filter((scene) => scene && typeof scene.prompt === 'string' && scene.prompt.trim())
        .slice(0, 3)
        .map((scene) => ({
          prompt: (scene.prompt as string).trim(),
          narration: typeof scene.narration === 'string' && scene.narration.trim() ? scene.narration.trim() : undefined,
        }));
      if (!scenes.length) scenes.push({ prompt: `Demo phong cách ${selectedStyle.name}`, narration: `Phong cách ${selectedStyle.name}` });

      setStyleProgress(t('Bước 2/3: Đang dựng video bằng code ({name})…', { name: selectedStyle.name }));
      const localRes = await fetch('/generate/video-local', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: scenes.map((sc) => sc.prompt).join(' | '),
          narration: scenes.map((sc) => sc.narration).filter(Boolean).join(' '),
          durationSeconds: 8,
          styleName: selectedStyle.name,
          styleLook: selectedStyle.look,
          styleCategory: selectedStyle?.category || 'general',
        }),
      });
      const localData = await localRes.json();
      if (!localRes.ok || !localData.ok) throw new Error(localData.error || 'Tạo video bằng code thất bại');
      const localUrl = localData.url || localData.videoUrl || localData.video;
      if (typeof localUrl !== 'string' || !localUrl.startsWith('/media/uploads/')) {
        throw new Error('Renderer không trả về đường dẫn MP4 hợp lệ.');
      }
      const durationSeconds = Number(localData.durationSeconds);
      if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
        throw new Error('MP4 không có thời lượng hợp lệ; chưa thể báo hoàn tất.');
      }
      const mediaCheck = await fetch(localUrl, { headers: { Range: 'bytes=0-15' } });
      const contentType = mediaCheck.headers.get('content-type') || '';
      const signature = new Uint8Array(await mediaCheck.arrayBuffer());
      const boxType = signature.length >= 8 ? String.fromCharCode(...signature.subarray(4, 8)) : '';
      if (!mediaCheck.ok || !contentType.includes('video/mp4') || boxType !== 'ftyp') {
        throw new Error('File renderer trả về không phải MP4 hợp lệ.');
      }
      const videoName = `99-style-${selectedStyle.name}`;
      if (onGeneratedVideo) await onGeneratedVideo(localUrl, videoName);
      setStyleResult({ url: localUrl, name: videoName, durationSeconds });
      setStyleProgress(t('Hoàn tất! MP4 đã được kiểm tra và lưu vào project.'));
      setStyleBusy(false);
      return;
      const refSrc = undefined;
      const assembled: Array<{ video: string; audio?: string }> = [];
      for (let i = 0; i < scenes.length; i++) {
        const scene = scenes[i];
        setStyleProgress(t('Bước 2/3: Tạo cảnh {n}/{total} (video + giọng đọc)…', { n: i + 1, total: scenes.length }));
        let audio: string | undefined;
        if (scene.narration) {
          try {
            const voiceResponse = await fetch('/generate/voice', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ provider: 'vieneu', text: scene.narration }),
            });
            if (voiceResponse.ok) {
              const voiceData = await voiceResponse.json();
              audio = voiceData.path || voiceData.url;
            }
          } catch { audio = undefined; }
        }
        const response = await fetch('/generate/video', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: 'bao-wan2gp',
            prompt: `${scene.prompt}. Visual style: ${selectedStyle.name} — ${selectedStyle.look}`,
            model_type: 'ltx2_25_22B',
            refImages: refSrc ? [refSrc] : [],
            durationSeconds: 8,
            resolution: '720p',
            ratio: '16:9',
            name: `${selectedStyle.name} (cảnh ${i + 1})`,
          }),
        });
        if (!response.ok) {
          const errData = await response.json().catch(() => ({}));
          throw new Error(errData.error || `HTTP ${response.status}`);
        }
        const result = await response.json();
        const jobId = result.operationId || result.id;
        if (!jobId) throw new Error(t('Video generation did not return a job id'));
        const videoUrl = await pollVideoJob(jobId);
        assembled.push({ video: videoUrl, audio });
      }

      setStyleProgress(t('Bước 3/3: Ghép MP4 hoàn chỉnh + lồng giọng đọc…'));
      const assembleResponse = await fetch('/generate/style-assemble', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: `${selectedStyle.name}`, scenes: assembled }),
      });
      if (!assembleResponse.ok) {
        const errData = await assembleResponse.json().catch(() => ({}));
        throw new Error(errData.detail || errData.error || `HTTP ${assembleResponse.status}`);
      }
      const assembledData = await assembleResponse.json();
      const finalName = `${selectedStyle.name}.mp4`;
      setStyleResult({
        url: assembledData.url,
        name: finalName,
        durationSeconds: typeof assembledData.durationSeconds === 'number' ? assembledData.durationSeconds : undefined,
      });
      try { window.localStorage.setItem(`bao.video-style.selection:${projectId}`, JSON.stringify({ styleCategory, visualStyleId })); } catch { /* ignore */ }
      window.dispatchEvent(new Event('bao-video-style-changed'));
      if (onGeneratedVideo) {
        try { await onGeneratedVideo(assembledData.url, finalName); } catch { /* Result stays playable in this modal. */ }
      }
    } catch (err) {
      setError(t('Tạo video từ phong cách thất bại: {msg}', { msg: err instanceof Error ? err.message : String(err) }));
    } finally {
      setStyleBusy(false);
      setStyleProgress(null);
    }
  };

  const canGenerate = mode === 'ingredients'
    ? ingredients.some((i) => ['background', 'image', 'character', 'voice', 'video'].includes(i.kind) && i.asset)
    : mode === 'frames' ? Boolean(selectedAssets[0]) : selectedAssets.filter((a): a is AssetRef => a !== null).length >= (config?.needsAssets ?? 0);

  const handleIngredientPick = (kind: FlowIngredientKind) => {
    // character and image: upload image for WanGP reference images
    if (kind === 'background' || kind === 'image' || kind === 'character') {
      setPendingIngredientKind(kind);
      if (ingredientInputRef.current) { ingredientInputRef.current.value = ''; ingredientInputRef.current.click(); }
      return;
    }
    // voice and video: upload audio/video file
    if (kind === 'voice' || kind === 'video') {
      setPendingIngredientKind(kind);
      if (ingredientInputRef.current) { ingredientInputRef.current.value = ''; ingredientInputRef.current.click(); }
      return;
    }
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
        const labels: Record<string, string> = { background: t('Bối cảnh'), character: t('Nhân vật'), image: t('Ảnh tham chiếu'), voice: t('Giọng nói'), video: t('Video') };
        const asset: AssetRef = {
          id: `ing-${Date.now()}`, name: file.name,
          kind: kind === 'video' ? 'video' : kind === 'voice' ? 'audio' : 'image',
          src: result.path, thumbnail: result.path,
        };
        setIngredientsPersisted((prev) => [...prev, { id: asset.id, kind, label: `${labels[kind]}: ${file.name}`, asset }]);
      }
    } catch (err) {
      setError(t('Tải lên thất bại: {msg}', { msg: String(err) }));
    }
    setPendingIngredientKind(null);
  };

  if (action.type === 'style') {
    const saveStyle = (nextStyleId: string) => {
      try {
        window.localStorage.setItem(`bao.video-style.selection:${projectId}`, JSON.stringify({ styleCategory, visualStyleId: nextStyleId }));
        window.dispatchEvent(new Event('bao-video-style-changed'));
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
            <p style={{ margin: '0 0 14px', fontSize: 13, color: theme.textDim }}>{t('Chọn một style rồi áp dụng vào chat. Style sẽ hiện cạnh ô nhập để bạn bàn nội dung với LLM; bước này chưa chạy render hay tạo job.', { count: VIDEO_STYLES.length })}</p>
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
              <button data-testid="qa-style-apply" onClick={() => saveStyle(visualStyleId)} disabled={!visualStyleId} style={{ minHeight: 40, padding: '8px 16px', border: 'none', borderRadius: 6, background: visualStyleId ? theme.accent : theme.border, color: visualStyleId ? theme.onAccent : theme.textDim, cursor: visualStyleId ? 'pointer' : 'not-allowed', fontSize: 13, fontWeight: 700 }}>{t('Dùng style này trong chat')}</button>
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
        width: '100%', maxWidth: 900, maxHeight: 'min(92dvh, 960px)', overflow: 'auto',
        background: theme.panel, border: `1px solid ${theme.border}`, borderRadius: 12,
        boxShadow: '0 20px 60px rgba(0,0,0,0.4)', color: theme.text,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, padding: '16px 20px', borderBottom: `1px solid ${theme.border}` }}>
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>{t(action.label)}</h3>
            <div role="tablist" aria-label={t('Chế độ tạo video')} style={{ display: 'flex', gap: 3, background: theme.panelAlt, borderRadius: 7, padding: 3 }}>
              {([['frames', '🖼️ Khung hình'], ['ingredients', '🧩 Thành phần'], ['style', '🎨 Phong cách']] as const).map(([m, label]) => (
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
            <div className="qa-frame-controls">
              <label className="qa-frame-field qa-frame-model">{t('Model AI')}
                <select data-testid="qa-frames-model" disabled={!wanConfig?.frameModels.length} value={selectedFrameModel?.modelType ?? ''} onChange={(e) => { setFrameModelType(e.target.value); const next = wanConfig?.frameModels.find((m) => m.modelType === e.target.value); if (next) setFramesDuration(wholeDuration(next.defaultSeconds ?? framesDuration, next)); setFramesQuote(null); setError(null); }}>
                  {!wanConfig && <option value="">{isLoadingWanConfig ? t('Dang tai model...') : t('Khong tai duoc model')}</option>}
                  {(wanConfig?.frameModels ?? []).map((model) => <option key={model.modelType} value={model.modelType}>{model.name}</option>)}
                </select>
              </label>
              <label className="qa-frame-field">{t('Tỷ lệ khung hình')}
                <select value={frameAspect} disabled={!selectedFrameModel} onChange={(e) => {
                  const aspect = e.target.value;
                  setFrameAspect(aspect);
                  const choice = frameResolutions.find((item) => frameAspectForResolution(item) === aspect);
                  if (choice) setFramesResolution(choice.value);
                }}>
                  {frameAspects.map((aspect) => <option key={aspect} value={aspect}>{aspect}</option>)}
                </select>
              </label>
              <label className="qa-frame-field">{t('Độ phân giải')}
                <select data-testid="qa-frames-resolution" value={framesResolution} disabled={!selectedFrameModel} onChange={(e) => {
                  const choice = frameResolutions.find((item) => item.value === e.target.value);
                  setFramesResolution(e.target.value);
                  if (choice) setFrameAspect(frameAspectForResolution(choice) || frameAspect);
                }}>
                  {visibleFrameResolutions.map((choice) => <option key={choice.value} value={choice.value}>{choice.tier ? choice.label + ' · ' + choice.tier : choice.label}</option>)}
                </select>
              </label>
              <label className="qa-frame-field">{t('Thời lượng yêu cầu')} · {framesDuration} giây
                <input data-testid="qa-frames-duration" type="range" min={wholeDurationBounds(selectedFrameModel).min} max={wholeDurationBounds(selectedFrameModel).max} disabled={!selectedFrameModel} step={1} value={framesDuration} onChange={(e) => setFramesDuration(Number(e.target.value))} />
                <small style={{ display:'block', color:theme.textDim, fontSize:11 }}>{t('WanGP sẽ dựng')} {frameVideoLength} {t('khung')} · {wholeDurationBounds(selectedFrameModel).min}–{wholeDurationBounds(selectedFrameModel).max}s{selectedFrameModel?.durationLimitSource === 'wangp' ? ' · ' + t('Trần chọn WanGP mặc định') : ''}</small>
              </label>
              <label className="qa-frame-field">{t('Số lượng job')}
                <select data-testid="qa-frames-quantity" value={framesQuantity} onChange={(e) => setFramesQuantity(Number(e.target.value))}>
                  {[1, 2, 3, 4].map((q) => <option key={q} value={q}>x{q}</option>)}
                </select>
              </label>
              <div className="qa-frame-price"><div><span style={{ color:theme.textDim, fontSize:12 }}>{t('Chi phí ước tính WanGP')}</span><small>{selectedFrameModel?.name} · {selectedFrameResolution?.value ?? framesResolution} ({selectedFrameAspect}){selectedFrameResolution?.tier ? ' · ' + selectedFrameResolution.tier : ''} · {framesDuration}s × {framesQuantity}</small></div><strong data-testid="qa-frames-estimate">
                {hasCurrentFrameQuote && framesQuote ? '$' + (framesQuote.priceUsd * framesQuantity).toFixed(4) + ' USD' : isQuoting ? t('Đang tính báo giá…') : quoteFailed ? t('Không lấy được báo giá') : t('Đang chờ báo giá')}
              </strong></div>
              <p className="qa-frame-status" role="status">
                {isLoadingWanConfig ? t('Đang cập nhật giới hạn từ schema WanGP…') : wanConfigVerified ? t('Thông số đã đồng bộ với schema WanGP mới nhất. API key chỉ cần khi gửi job.') : t('Đang dùng cấu hình và bảng giá tải sẵn. API sẽ kiểm tra khi gửi job.')}
              </p>
              {wanConfigError && <p className="qa-frame-status">{t('Chưa cập nhật được cấu hình mới. Đang dùng bảng giá đã lưu.')}</p>}
            </div>
          )}
          {mode === 'ingredients' && (
            <div className="qa-workspace">
              <section className="qa-section">
                <h4>{t('Thành phần tham chiếu')}</h4>
                <p>{t('Thêm ảnh, video hoặc âm thanh mà model hỗ trợ.')}{ingredientModel?.supportsReference ? ' · ' + ingredientModeLabel : ''}</p>
                <input ref={ingredientInputRef} type="file" hidden accept={pendingIngredientKind === 'voice' ? 'audio/*' : pendingIngredientKind === 'video' ? 'video/*' : 'image/*'} onChange={handleIngredientFile} />
                <div className="qa-reference-grid">
                  {([
                    ...(ingredientModel?.supportsBackground && hasDedicatedBackgroundMode ? [{ kind: 'background' as const, label: t('Bối cảnh'), limit: 1 }] : []),
                    ...(ingredientModel?.supportsReference ? [{ kind: 'image' as const, label: t('Ảnh tham chiếu'), limit: ingredientModel.maxSubjects ?? ingredientModel.maxReferences ?? (ingredientModel.singleReference ? 1 : null) }] : []),
                    ...(ingredientModel?.supportsVideoReference ? [{ kind: 'video' as const, label: t('Video'), limit: ingredientModel.maxVideoReferences }] : []),
                    ...(ingredientModel?.supportsAudioReference ? [{ kind: 'voice' as const, label: t('Âm thanh'), limit: ingredientModel.maxAudioReferences }] : []),
                  ]).map(({ kind, label, limit }) => {
                    const entries = ingredients.filter((item) => item.kind === kind || (kind === 'image' && item.kind === 'character'));
                    const slotCount = limit ?? entries.length + 1;
                    return <div className="qa-reference-group" key={kind}>
                      <h5>{label}{limit != null ? ' · ' + entries.length + '/' + limit : ''}</h5>
                      <div className="qa-reference-slots">
                        {Array.from({ length: Math.max(slotCount, entries.length) }, (_, index) => {
                          const item = entries[index];
                          return item ? <div className="qa-reference-slot qa-reference-filled" key={item.id}>
                            {item.asset?.kind === 'image' ? <img src={item.asset.thumbnail || item.asset.src} alt="" /> : <span>{label}</span>}
                            <span className="qa-reference-name" title={item.asset?.name}>{item.asset?.name ?? item.label}</span>
                            <button className="qa-reference-remove" aria-label={t('Xoá {name}', { name: item.label })} onClick={() => setIngredientsPersisted((prev) => prev.filter((entry) => entry.id !== item.id))}>×</button>
                          </div> : <button className="qa-reference-slot qa-reference-upload" key={kind + index} data-testid={'qa-ingredient-add-' + kind} onClick={() => handleIngredientPick(kind)}>
                            <span aria-hidden="true">＋</span><small>{t('Tải lên')} {label.toLowerCase()} {index + 1}</small>
                          </button>;
                        })}
                      </div>
                    </div>;
                  })}
                </div>
              </section>
              <section className="qa-section">
                <h4>{t('Cấu hình video')}</h4>
                <div className="qa-frame-controls">
                  <label className="qa-frame-field qa-frame-model">{t('Model AI')}
                    <select data-testid="qa-ingredients-model" value={ingredientModel?.modelType ?? ''} onChange={(e) => { setIngredientModelType(e.target.value); const next = wanConfig?.ingredientModels.find((m) => m.modelType === e.target.value); if (next) setIngredientDuration(wholeDuration(next.defaultSeconds ?? ingredientDuration, next)); setIngredientsPersisted([]); setIngredientQuote(null); setError(null); }}>
                      {(wanConfig?.ingredientModels ?? []).map((model) => <option key={model.modelType} value={model.modelType}>{model.name}</option>)}
                    </select>
                  </label>
                  <label className="qa-frame-field">{t('Tỷ lệ khung hình')}
                    <select value={ingredientAspect} onChange={(e) => {
                      const choice = ingredientModel?.resolutions.find((item) => frameAspectForResolution(item) === e.target.value);
                      if (choice) setIngredientResolution(choice.value);
                    }}>{ingredientAspects.map((aspect) => <option key={aspect} value={aspect}>{aspect}</option>)}</select>
                  </label>
                  <label className="qa-frame-field">{t('Độ phân giải')}
                    <select data-testid="qa-ingredients-resolution" value={ingredientResolution} onChange={(e) => setIngredientResolution(e.target.value)}>
                      {ingredientResolutions.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}{choice.tier ? ' · ' + choice.tier : ''}</option>)}
                    </select>
                  </label>
                  <label className="qa-frame-field">{t('Thời lượng yêu cầu')} · {ingredientDuration} giây
                    <input data-testid="qa-ingredients-duration" type="range" min={wholeDurationBounds(ingredientModel).min} max={wholeDurationBounds(ingredientModel).max} disabled={!ingredientModel} step={1} value={ingredientDuration} onChange={(e) => setIngredientDuration(Number(e.target.value))} />
                    <small>{ingredientVideoLength} {t('khung')} · {wholeDurationBounds(ingredientModel).min}–{wholeDurationBounds(ingredientModel).max}s{ingredientModel?.durationLimitSource === 'wangp' ? ' · ' + t('Trần chọn WanGP mặc định') : ''}</small>
                  </label>
                  <label className="qa-frame-field">{t('Số lượng job')}
                    <select value={framesQuantity} onChange={(e) => setFramesQuantity(Number(e.target.value))}>{[1, 2, 3, 4].map((q) => <option key={q} value={q}>x{q}</option>)}</select>
                  </label>
                </div>
                {ingredientModel && <p data-testid="qa-ingredients-capabilities">{t('Giới hạn model')} · {ingredientModel.supportsReference ? t('Ảnh tham chiếu') : ''}{ingredientModel.maxReferences ? ' · ' + ingredientModel.maxReferences : ''}{ingredientModel.supportsVideoReference ? ' · Video' : ''}{ingredientModel.supportsAudioReference ? ' · Âm thanh' : ''}</p>}
              </section>
              <section className="qa-section">
                <label className="qa-frame-field">{t('Prompt video')}
                  <textarea data-testid="qa-ingredients-prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4} placeholder={t('Mô tả chuyển động, bối cảnh và ánh sáng...')} />
                </label>
                <div className="qa-frame-price">
                  <div><span>{t('Chi phí ước tính WanGP')}</span><small>{ingredientModel?.name} · {ingredientResolution} · {ingredientAspect} × {framesQuantity}</small></div>
                  <strong data-testid="qa-ingredients-estimate">{hasCurrentIngredientQuote && ingredientQuote ? '$' + (ingredientQuote.priceUsd * framesQuantity).toFixed(4) + ' USD' : isQuoting ? t('Đang tính báo giá…') : t('Chưa có báo giá')}</strong>
                </div>
                <button className="qa-primary" data-testid="qa-ingredients-submit" onClick={() => handleRenderVideo()} disabled={isRendering || !hasCurrentIngredientQuote || !prompt.trim() || !ingredientCountValid}>{t('Gửi job WanGP vào hàng đợi')}</button>
                {error && <p role="alert">{error}</p>}
              </section>
            </div>
          )}

          {mode === 'style' && (
            <div className="qa-workspace">
              <section className="qa-section">
                <h4>{t('Chọn phong cách video')}</h4>
                <p>{t('Chọn một trong 99 phong cách để đưa vào chat. Video được dựng khi bạn yêu cầu.')}</p>
                <div className="qa-frame-controls">
                  <label className="qa-frame-field">{t('Danh mục phong cách')}
                    <select data-testid="qa-style-category" value={styleCategory} onChange={(e) => {
                      const category = e.target.value;
                      setStyleCategory(category);
                      setVisualStyleId(VIDEO_STYLES.find((item) => item.category === category)?.id ?? '');
                    }}>{VIDEO_STYLE_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}</select>
                  </label>
                  <label className="qa-frame-field">{t('Phong cách hình ảnh')}
                    <select data-testid="qa-style-select" value={visualStyleId} onChange={(e) => setVisualStyleId(e.target.value)}>
                      <option value="">{t('Chưa chọn')}</option>
                      {VIDEO_STYLES.filter((item) => item.category === styleCategory).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                  </label>
                </div>
                {selectedStyle && <div className="qa-style-preview"><strong>{selectedStyle.name}</strong><p>{selectedStyle.look}</p></div>}
                <button className="qa-primary" data-testid="qa-style-create-tab" onClick={handleSaveStyleMode} disabled={!visualStyleId || styleBusy}>{t('Dùng style này trong chat')}</button>
                {error && <p role="alert">{error}</p>}
              </section>
            </div>
          )}

          {mode !== 'style' && mode !== 'ingredients' && (<>
          {/* Step 1: Select Assets */}
          <div style={{ marginBottom: 24 }}>
            <h4 style={{ margin: '0 0 12px', fontSize: 14, fontWeight: 600, color: theme.textDim }}>
              {t('Ảnh đầu / ảnh cuối')}
            </h4>
            <div style={{ display: 'grid', gridTemplateColumns: `repeat(${config?.needsAssets ?? 1}, 1fr)`, gap: 12 }}>
              {Array.from({ length: mode === 'frames' ? 2 : (config?.needsAssets ?? 1) }, (_, i) => {
                const asset = selectedAssets[i];
                return (
                  <div key={i} style={{ border: `2px dashed ${asset ? theme.accent : theme.border}`, borderRadius: 8, minHeight: 120, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 12, position: 'relative', background: asset ? 'rgba(0,122,255,0.05)' : 'transparent' }}>
                    <input type="file" accept="image/*" ref={(el) => { fileInputsRef.current[i] = el; }} style={{ display: 'none' }} onChange={(e) => e.target.files?.[0] && handleFileUpload(i, e.target.files[0])} />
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
                          {t('{label}', { label: i === 0 ? 'Ảnh đầu · bắt buộc' : 'Ảnh cuối · tuỳ chọn' })}
                        </p>
                        <button onClick={() => fileInputsRef.current[i]?.click()} style={{ marginTop: 8, padding: '6px 12px', background: theme.panelAlt, border: `1px solid ${theme.border}`, borderRadius: 4, color: theme.text, cursor: 'pointer', fontSize: 12 }}>
                          {t('Chọn từ máy')}
                        </button>
                        <p style={{ margin: '8px 0 0', fontSize: 11, color: theme.textDim, textAlign: 'center' }}>

                        </p>
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Media Pool picker */}
            <details style={{ marginTop: 16 }}>
              <summary style={{ cursor: 'pointer', color: theme.accent, fontSize: 13, fontWeight: 500 }}>{t('Chọn từ Media Pool')}</summary>
              <div style={{ marginTop: 12, maxHeight: 200, overflow: 'auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(100px, 1fr))', gap: 8 }}>
                {assets.filter((a) => a.kind === 'image').map((asset) => (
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

          {/* Prompt + send job (no topic / no OpenRouter generation) */}
          {config && (
            <div style={{ marginBottom: 24, padding: 16, border: `1px solid ${theme.border}`, borderRadius: 8, background: theme.panelAlt }}>
              <h4 style={{ margin: '0 0 12px', fontSize: 14, fontWeight: 600 }}>{t('Prompt video')}</h4>
              <textarea data-testid="qa-prompt-input" value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={6} style={{
                width: '100%', padding: 12, border: `1px solid ${theme.border}`, borderRadius: 6, background: theme.panel, color: theme.text, fontSize: 13, fontFamily: 'monospace', resize: 'vertical', boxSizing: 'border-box',
              }} placeholder={t('Mô tả video bạn muốn tạo — hành động, bối cảnh, ánh sáng, phong cách...')} />
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>

                <button data-testid="qa-frame-submit" onClick={() => handleRenderVideo()} disabled={isRendering || !prompt.trim() || !canGenerate || !hasCurrentFrameQuote} style={{
                  padding: '8px 16px', background: theme.accent, border: 'none', borderRadius: 6, color: theme.onAccent, cursor: (isRendering || !prompt.trim() || !canGenerate || !hasCurrentFrameQuote) ? 'not-allowed' : 'pointer', fontSize: 12, fontWeight: 500,
                }}>{isRendering ? t('⏳ Đang chờ job WanGP…') : hasCurrentFrameQuote && framesQuote ? t('✅ Xác nhận $ {amount} USD · gửi x{n} job', { amount: (framesQuote.priceUsd * framesQuantity).toFixed(4), n: framesQuantity }) : t('🚀 Gửi job WanGP vào hàng đợi · x{n}', { n: framesQuantity })}</button>
              </div>
              {renderStatus && <p data-testid="qa-render-status" role="status" style={{ margin: '12px 0 0', color: theme.accent, fontSize: 12 }}>{renderStatus}</p>}
              {error && <p style={{ margin: '12px 0 0', color: theme.danger, fontSize: 12 }}>{error}</p>}
            </div>
          )}

          {/* Image refs preview */}
          {config && selectedAssets.some((a) => a !== null) && (
            <div style={{ padding: 12, border: `1px solid ${theme.border}`, borderRadius: 8, background: theme.panelAlt }}>
              <h4 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 600, color: theme.textDim }}>{t('Ảnh đầu và cuối sẽ được gửi riêng cho model theo đúng vai trò.')}</h4>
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
              <p style={{ margin: '8px 0 0', fontSize: 12, color: theme.textDim }}>{renderResult.imported ? t('Đã nhập video vào Media Pool và chèn lên Timeline.') : t('Video đã sẵn sàng; chưa tự nhập vào Media Pool.')}</p>
            </div>
          )}
          </>)}
        </div>
      </div>
    </div>,
    document.body
  );
}

export default QuickActionModal;
