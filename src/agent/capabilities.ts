import { DECISIONS, decisionModel, decisionService } from '../../shared/decision';
import { FAL_MODELS } from '../../shared/fal-models';
import { isXiaomiVoiceId, XIAOMI_TTS_DEFAULT_MODEL } from '../../shared/media-provider-params';
// Which key-gated capabilities are actually configured. The booleans are computed
// SERVER-SIDE in config/vite.config.ts (from .env.local) and injected via `define` as
// __CONFIGURED_CAPS__ — BOOLEANS ONLY, never any key value reaches the browser.
// The system prompt reads this so the agent plans around what's available instead
// of promising e.g. raw graph and only discovering "not configured" mid-execution.

export type CapabilityKey =
  | 'image' | 'voice' | 'video' | 'music' | 'sound'
  | 'stock' | 'transcription' | 'sandbox' | 'web';

/** Proposal confirmation mode for provider routing: 'manual' asks the user
 * before first use among several providers; 'auto' lets the agent pick. */
export type ApprovalMode = 'manual' | 'auto';

const ALL_OFF: Record<CapabilityKey, boolean> = {
  image: false, voice: false, video: false, music: false, sound: false,
  stock: false, transcription: false, sandbox: false, web: false,
};

// __CONFIGURED_CAPS__ is a Vite-`define` global (declared in src/globals.d.ts);
// undefined under tsx → all-false fallback. The typeof guard keeps the undefined
// case safe (a bare reference would ReferenceError outside Vite).
export const CONFIGURED_CAPS: Record<CapabilityKey, boolean> =
  typeof __CONFIGURED_CAPS__ !== 'undefined' ? (__CONFIGURED_CAPS__ as Record<CapabilityKey, boolean>) : ALL_OFF;

// Live capability snapshot from the server (GET /api/keys → caps), applied at app load and
// after the settings UI saves a key — so the agent perceives a runtime key change on its next
// message, without a dev-server restart (__CONFIGURED_CAPS__ is only the startup snapshot).
// Wins over the define once set.
let liveCaps: Record<CapabilityKey, boolean> | null = null;
export function applyLiveCaps(caps: Partial<Record<CapabilityKey, boolean>>): void {
  liveCaps = { ...ALL_OFF, ...caps };
}

// The free on-device Whisper engine needs no key, so the server-side key
// computation cannot see it: a downloaded ASR tier (GET /api/asr-models) is the
// only proof it can run. Reported separately because a later applyLiveCaps from
// Settings must not forget a model that is already on disk, and it never
// downgrades a configured cloud provider.
let localTranscriptionReady = false;
export function applyLocalTranscriptionReady(ready: boolean): void {
  localTranscriptionReady = ready;
}

export function currentCaps(): Record<CapabilityKey, boolean> {
  const caps = liveCaps ?? CONFIGURED_CAPS;
  return localTranscriptionReady && !caps.transcription ? { ...caps, transcription: true } : caps;
}

// Per-KEY live status (GET /api/keys → keys, booleans only) — refines the manifest to
// VENDOR granularity: with it the agent knows e.g. "video is on via model=kling", instead
// of guessing an enum value, calling an unconfigured provider, and burning a round on the
// "not configured" error. Absent (startup define only) → capability-level manifest.
let liveKeys: Record<string, { configured: boolean }> | null = null;
export function applyLiveKeyStatus(keys: Record<string, { configured: boolean }>): void {
  liveKeys = keys;
  decisionListeners.forEach(listener => listener());
}

// Non-secret model/routing values from the server (GET /api/keys → models): the
// per-vendor model picks plus PREFERRED_*_VENDOR — the user's default vendor per
// capability ('' = not chosen → agent must ASK in chat before first use).
const decisionListeners = new Set<() => void>();
export function subscribeDecisionSettings(listener: () => void) {
  decisionListeners.add(listener);
  return () => { decisionListeners.delete(listener); };
}
export function activeDecisionId() {
  const service = decisionService(liveModels?.DECISION_PROVIDER);
  return service && decisionModel(service, liveModels?.[DECISIONS[service].model]);
}
export function decisionEnabled(flag: string): boolean {
  const service = decisionService(liveModels?.DECISION_PROVIDER);
  if (!service || liveModels?.[flag] !== '1') return false;
  const profile = DECISIONS[service];
  return !!liveKeys?.[profile.key]?.configured && !!decisionModel(service, liveModels[profile.model]) &&
    (service !== 'cloudflare' || !!liveKeys.CLOUDFLARE_DECISION_ACCOUNT_ID?.configured);
}

let liveModels: Record<string, string> | null = null;
export function contextDevSelected(): boolean {
  return liveModels?.WEB_SEARCH_PROVIDER === 'contextdev';
}
export function applyLiveModels(models: Record<string, string>): void {
  liveModels = models;
  decisionListeners.forEach(listener => listener());
}

// Which vendors light up a capability: `arg` is the EXACT tool-arg value that selects
// the vendor (and what PREFERRED_*_VENDOR stores); `need` = OR of AND-groups of key
// names (mirrors keystore computeCaps). An empty AND-group marks a keyless local provider.
interface ProviderRow { label: string; arg: string; argKey: 'model' | 'provider' | 'platforms'; need: string[][] }
const CAP_PROVIDERS: Partial<Record<CapabilityKey, ProviderRow[]>> = {
  image: [
    { label: 'Fal.ai', arg: 'fal', argKey: 'model', need: [['FAL_KEY']] },
    { label: 'gpt-image', arg: 'gpt-image-2', argKey: 'model', need: [['IMAGE_API_KEY'], ['OPENAI_API_KEY']] },
    { label: 'Nano Banana', arg: 'nano-banana', argKey: 'model', need: [['GEMINI_API_KEY']] },
    { label: 'MiniMax', arg: 'image-01', argKey: 'model', need: [['MINIMAX_API_KEY']] },
    { label: 'WaveSpeed', arg: 'wavespeed', argKey: 'model', need: [['WAVESPEED_API_KEY']] },
    { label: 'BytePlus', arg: 'byteplus', argKey: 'model', need: [['BYTEPLUS_API_KEY']] },
    { label: 'xAI Grok', arg: 'grok-imagine', argKey: 'model', need: [['LLM_XAI_OAUTH_API_KEY'], ['LLM_XAI_API_KEY']] },
    { label: 'Agnes Image', arg: 'agnes-image', argKey: 'model', need: [['AGNES_IMAGE_API_KEY']] },
  ],
  voice: [
    { label: 'ElevenLabs', arg: 'elevenlabs', argKey: 'provider', need: [['ELEVENLABS_API_KEY']] },
    { label: 'Doubao', arg: 'doubao', argKey: 'provider', need: [['DOUBAO_TTS_API_KEY']] },
    { label: 'MiniMax', arg: 'minimax', argKey: 'provider', need: [['MINIMAX_API_KEY']] },
    { label: 'Inworld', arg: 'inworld', argKey: 'provider', need: [['INWORLD_TTS_API_KEY']] },
    { label: 'Fish Audio', arg: 'fishaudio', argKey: 'provider', need: [['FISHAUDIO_TTS_API_KEY']] },
    { label: 'Speechify', arg: 'speechify', argKey: 'provider', need: [['SPEECHIFY_TTS_API_KEY']] },
    { label: 'Xiaomi MiMo', arg: 'xiaomi', argKey: 'provider', need: [['XIAOMI_TTS_API_KEY']] },
    { label: 'OpenAI', arg: 'openai', argKey: 'provider', need: [['OPENAI_API_KEY']] },
    { label: 'Gemini', arg: 'gemini', argKey: 'provider', need: [['GEMINI_API_KEY']] },
    { label: 'Mistral Voxtral', arg: 'mistral', argKey: 'provider', need: [['LLM_MISTRAL_API_KEY']] },
    { label: 'Cartesia', arg: 'cartesia', argKey: 'provider', need: [['CARTESIA_API_KEY']] },
  ],
  video: [
    { label: 'OFox', arg: 'ofox', argKey: 'model', need: [['LLM_OFOX_API_KEY']] },
    { label: 'Fal.ai', arg: 'fal', argKey: 'model', need: [['FAL_KEY']] },
    { label: 'Seedance', arg: 'seedance2', argKey: 'model', need: [['SEEDANCE_API_KEY']] },
    { label: 'Kling', arg: 'kling', argKey: 'model', need: [['KLING_API_KEY']] },
    { label: 'Hailuo', arg: 'hailuo', argKey: 'model', need: [['MINIMAX_API_KEY']] },
    { label: 'xAI Grok', arg: 'grok-imagine-video', argKey: 'model', need: [['LLM_XAI_OAUTH_API_KEY'], ['LLM_XAI_API_KEY']] },
    { label: 'Gemini Omni', arg: 'gemini-omni', argKey: 'model', need: [['GEMINI_API_KEY']] },
    { label: 'BytePlus', arg: 'byteplus', argKey: 'model', need: [['BYTEPLUS_API_KEY']] },
    { label: 'Agnes Video', arg: 'agnes-video', argKey: 'model', need: [['AGNES_VIDEO_API_KEY']] },
  ],
  music: [
    { label: 'Mureka', arg: 'mureka', argKey: 'provider', need: [['MUREKA_API_KEY']] },
    { label: 'MiniMax', arg: 'minimax', argKey: 'provider', need: [['MINIMAX_API_KEY']] },
    { label: 'Atlas Cloud', arg: 'atlas', argKey: 'provider', need: [['ATLASCLOUD_API_KEY']] },
    { label: 'Sonilo', arg: 'sonilo', argKey: 'provider', need: [['SONILO_API_KEY']] },
  ],
  sound: [
    { label: 'ElevenLabs', arg: 'elevenlabs', argKey: 'provider', need: [['ELEVENLABS_API_KEY']] },
    { label: 'Sonilo', arg: 'sonilo', argKey: 'provider', need: [['SONILO_API_KEY']] },
  ],
  stock: [
    // search_stock_media takes `platforms` (comma-separated), not `provider`; a
    // routing tag naming the wrong argument was silently ignored by the tool.
    { label: 'Pexels', arg: 'pexels', argKey: 'platforms', need: [['PEXELS_API_KEY']] },
    { label: 'Pixabay', arg: 'pixabay', argKey: 'platforms', need: [['PIXABAY_API_KEY']] },
    { label: 'Unsplash', arg: 'unsplash', argKey: 'platforms', need: [['UNSPLASH_ACCESS_KEY']] },
    { label: 'Freesound', arg: 'freesound', argKey: 'platforms', need: [['FREESOUND_API_KEY']] },
  ],
  transcription: [
    { label: 'AssemblyAI', arg: 'assemblyai', argKey: 'provider', need: [['ASSEMBLYAI_API_KEY']] },
    { label: 'Local Whisper', arg: 'local', argKey: 'provider', need: [[]] },
    { label: 'OpenAI', arg: 'openai', argKey: 'provider', need: [['OPENAI_API_KEY']] },
    { label: 'Mistral Voxtral', arg: 'mistral', argKey: 'provider', need: [['LLM_MISTRAL_API_KEY']] },
    { label: 'Deepgram', arg: 'deepgram', argKey: 'provider', need: [['DEEPGRAM_API_KEY']] },
    { label: 'Groq', arg: 'groq', argKey: 'provider', need: [['GROQ_API_KEY']] },
    { label: 'ElevenLabs Scribe', arg: 'elevenlabs', argKey: 'provider', need: [['ELEVENLABS_API_KEY']] },
    { label: 'Cartesia', arg: 'cartesia', argKey: 'provider', need: [['CARTESIA_API_KEY']] },
  ],
};

const PREFERRED_KEY: Partial<Record<CapabilityKey, string>> = {
  image: 'PREFERRED_IMAGE_VENDOR',
  voice: 'PREFERRED_VOICE_VENDOR',
  video: 'PREFERRED_VIDEO_VENDOR',
  music: 'PREFERRED_MUSIC_VENDOR',
  transcription: 'PREFERRED_TRANSCRIPTION_PROVIDER',
};

const rowTag = (r: ProviderRow): string => `${r.label}(${r.argKey}=${r.arg})`;

function configuredProviders(cap: CapabilityKey): ProviderRow[] {
  const rows = CAP_PROVIDERS[cap];
  if (!rows || !liveKeys) return [];
  const has = (name: string): boolean => Boolean(liveKeys?.[name]?.configured);
  return rows.filter((row) => row.need.some((group) => group.every(has)));
}

function falModelSuffix(cap: CapabilityKey): string {
  // Listed whenever Fal is configured, so a user with several image/video vendors
  // and no saved default can still reach a Fal model. The ids are scoped to
  // model=fal so they do not read as the only callable models beside a default.
  if ((cap !== 'image' && cap !== 'video') || !liveKeys?.FAL_KEY?.configured) return '';
  const models = FAL_MODELS.filter((model) => model.kind === cap);
  const preferred = liveModels?.[cap === 'image' ? 'FAL_IMAGE_MODEL' : 'FAL_VIDEO_MODEL'];
  const selected = models.find((model) => model.id === preferred);
  return `\nFal ${cap} models (only when calling model=fal; falModel=<id>): ${models.map((model) => `${model.label}=${model.id}`).join(', ')}. `
    + (selected ? `Saved Fal model: ${selected.id}.`
      : 'No Fal model selected: ask which Fal model to use before submitting; do not silently default to Seedance.')
    + ' Only the documented common inputs are supported; use the selected model constraints in the tool schema.';
}

function doubaoSpeakerSuffix(): string {
  if (!liveKeys?.DOUBAO_TTS_API_KEY?.configured) return '';
  const speaker = (liveModels?.DOUBAO_TTS_VOICE_ID ?? '').trim();
  return speaker
    ? `\nDoubao default speaker ID: ${speaker}. For provider=doubao pass it verbatim as voiceId unless the user explicitly names another voice; no audition is needed.`
    : '';
}

function xiaomiVoiceSuffix(): string {
  if (!liveKeys?.XIAOMI_TTS_API_KEY?.configured) return '';
  const model = liveModels?.XIAOMI_TTS_MODEL;
  if (model && model !== XIAOMI_TTS_DEFAULT_MODEL) return '';
  const voice = (liveModels?.XIAOMI_TTS_VOICE_ID ?? '').trim();
  return isXiaomiVoiceId(voice)
    ? `\nXiaomi MiMo default voice ID: ${voice}. For provider=xiaomi pass it verbatim as voiceId unless the user explicitly names another voice.`
    : '';
}

/**
 * Firecrawl also fills visual stock searches: stock.ts asks it for images when
 * the official image platforms return nothing, and for pixabay video when that
 * platform is unconfigured. It is not a `platforms` value, so a key-only setup
 * has no row in the stock list above and would otherwise look like "search is
 * on but no source is configured".
 */
function stockFirecrawlSuffix(): string {
  if (!liveKeys?.FIRECRAWL_API_KEY?.configured) return '';
  if (configuredProviders('stock').length > 0) return '';
  return '\nStock search: only FIRECRAWL_API_KEY is configured. Call search_stock_media without platforms —'
    + ' Firecrawl fills eligible image searches and the pixabay video fallback; do not pass platforms=firecrawl.';
}

/** Routing suffix for an ON capability, mode-aware:
 * user default → use it; single vendor → use it;
 * several & manual (every change confirmed) → ask once via ask_followup_questions;
 * several & auto (user delegated) → agent picks and states the reason. */
function providerSuffix(cap: CapabilityKey, mode: ApprovalMode): string {
  const on = configuredProviders(cap);
  if (on.length === 0) return '';
  const prefKey = PREFERRED_KEY[cap];
  const savedPref = prefKey ? (liveModels?.[prefKey] ?? '').trim() : '';
  const pref = savedPref || (cap === 'transcription' ? 'local' : '');
  const chosen = pref ? on.find((r) => r.arg === pref) : undefined;
  if (chosen) {
    const source = savedPref ? 'user default' : 'default';
    return ` · ${source}: ${rowTag(chosen)} — use it without asking again`;
  }
  if (on.length === 1) return ` · available: ${rowTag(on[0])} — use it directly`;
  const names = on.map(rowTag).join(', ');
  if (!prefKey) return ` · available: ${names}`;
  if (mode === 'auto') return ` · available: ${names} — no user default; auto mode: pick the most suitable one yourself and state the reason`;
  return ` · available: ${names} — no user default: before the first use of this capability in the session, use ask_followup_questions to select one provider, then keep using that choice`;
}

// label + the primary tool + a fallback hint when the capability is off.
const CAP_ROWS: { key: CapabilityKey; label: string; tool: string; fallback: string }[] = [
  { key: 'image', label: 'Image generation', tool: 'submit_image', fallback: 'use push_asset/import_url_asset for a public image, or ask the user to upload/paste one' },
  { key: 'voice', label: 'Voice/TTS', tool: 'submit_voice', fallback: 'ask the user to provide and upload/paste audio' },
  { key: 'video', label: 'Video generation', tool: 'submit_video', fallback: 'use push_asset for a public video, or ask the user to upload one' },
  { key: 'music', label: 'Music generation', tool: 'submit_music', fallback: 'use list_audio/add_audio from the library, or ask the user to upload audio' },
  { key: 'sound', label: 'Sound generation', tool: 'submit_sound', fallback: 'use list_audio/add_audio from the sound-effects library' },
  { key: 'stock', label: 'Stock-media search', tool: 'search_stock_media', fallback: 'use push_asset to import a known public URL directly' },
  { key: 'transcription', label: 'Transcription/talking-head editing', tool: 'transcribe_track', fallback: 'word-level deletion, filler cleanup, and automatic captions stay unavailable until the free local Whisper model is downloaded in Settings → Local models → Local transcription (no key needed), or a cloud transcription provider is configured' },
  { key: 'sandbox', label: 'Sandbox execution (ffmpeg/node/python)', tool: 'run_code', fallback: 'skip run_code steps; probe_media does not need the sandbox and stays available' },
  { key: 'web', label: 'Advanced web extraction', tool: 'web_map/web_crawl/web_batch_scrape and Firecrawl page formats', fallback: 'use basic web_search/web_browser excerpts, or ask the user to paste the page content' },
];

/** System-prompt section listing which key-gated tools are on/off (local editing —
 * templates/effects/transitions/zoom/etc. — never needs a key and is always on).
 * `mode` is the current proposal confirmation mode: 'manual' (default) asks the
 * user once when several providers are configured; 'auto' lets the agent choose. */
export function capabilitiesPrompt(
  caps: Record<CapabilityKey, boolean> = currentCaps(),
  mode: ApprovalMode = 'manual',
): string {
  const on: string[] = [];
  const off: string[] = [];
  for (const r of CAP_ROWS) {
    const searchOnly = r.key === 'web' && contextDevSelected();
    if (searchOnly ? liveKeys?.FIRECRAWL_API_KEY?.configured : caps[r.key]) on.push(`${r.label}(${r.tool}${providerSuffix(r.key, mode)})`);
    else if (searchOnly) off.push(`${r.label} (${r.tool}) — ask the user to paste the page content`);
    else off.push(`${r.label} (${r.tool}) — ${r.fallback}`);
  }
  return `\n\n# Available capabilities (based on configured API keys; local editing is always available without keys)\n`
    + `✅ Configured: ${on.length ? on.join(', ') : '(no key-gated capabilities)'}.\n`
    + falModelSuffix('image') + falModelSuffix('video') + doubaoSpeakerSuffix() + xiaomiVoiceSuffix() + stockFirecrawlSuffix() + '\n'
    + `⬜ Not configured — do not promise these in a plan or call them; they return "not configured" and waste a turn:\n`
    + (off.length ? off.map((s) => `  - ${s}`).join('\n') : '  (none)')
    + '\nWhen an unavailable capability is needed, follow its fallback above or tell the user that the capability is not configured'
    + ' (guide them to Settings → the matching capability page to add a provider).'
    + (liveModels?.WEB_SEARCH_PROVIDER === 'disabled'
      ? '\nBasic web_search and web_browser page reading are disabled by the server. Do not call them.'
      : contextDevSelected()
        ? (liveKeys?.CONTEXT_DEV_API_KEY?.configured
          ? '\nUse Context.dev for web_search. Source domains are optional and managed in Settings. Omit provider and filters. Do not switch after an error.'
          : '\nContext.dev search is selected but needs CONTEXT_DEV_API_KEY. Ask the user to configure it in Settings. Do not switch search providers.')
          + ' Page reads require explicit provider="firecrawl" and FIRECRAWL_API_KEY.'
      : liveModels?.WEB_SEARCH_PROVIDER === 'firecrawl'
        ? '\nBasic web_search and web_browser explicitly use Firecrawl and require FIRECRAWL_API_KEY. Do not switch providers after an error.'
        : liveModels?.WEB_SEARCH_PROVIDER === 'parallel'
          ? '\nBasic web_search and web_browser page excerpts explicitly use anonymous Parallel Search MCP without a search key. Advanced page formats still require Firecrawl.'
          : liveModels?.WEB_SEARCH_PROVIDER === 'keenable'
            ? '\nBasic web_search and web_browser page reads explicitly use Keenable without a search key. Advanced page formats still require Firecrawl.'
            : '\nBasic web_search and web_browser use Firecrawl and require FIRECRAWL_API_KEY. The anonymous Parallel Search MCP and keyless Keenable are used only when the user sets WEB_SEARCH_PROVIDER=parallel or keenable; do not pass provider="parallel" or "keenable" otherwise.')
    + '\nProvider choice: skill files only document per-provider usage details; the actual provider is decided by THIS list'
    + ' and its routing suffix (user default → single provider → ask once in manual mode → pick freely in auto mode).'
    + ' Never use a provider that is not in the list above; basic web search/page providers follow the server setting described above.';
}
