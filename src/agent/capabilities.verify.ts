// capabilities.verify.ts — mode-aware provider routing: on/off partition, fallback
// (no vite define) fallback of the configured-capabilities manifest.
//   npx tsx src/agent/capabilities.verify.ts
import assert from 'node:assert/strict';
import { applyLiveKeyStatus, applyLiveModels, capabilitiesPrompt, CONFIGURED_CAPS, type CapabilityKey } from './capabilities';

const ALL_OFF: Record<CapabilityKey, boolean> = {
  image: false, voice: false, video: false, music: false, sound: false,
  stock: false, transcription: false, sandbox: false, web: false,
};

// ── all-off: every gated tool listed as 未配置, none marked available ──
const off = capabilitiesPrompt(ALL_OFF);
assert.ok(off.includes('submit_image') && off.includes('submit_voice') && off.includes('run_code'), 'lists gated tools');
assert.ok(off.includes('(no key-gated capabilities)'), 'no capability marked available when all off');
assert.ok(off.includes('push_asset'), 'includes a fallback hint for an off capability');

// ── mixed: image + transcription on → they sit in the ✅ section, voice in the ⬜ section ──
const mixed = capabilitiesPrompt({ ...ALL_OFF, image: true, transcription: true });
const onIdx = mixed.indexOf('✅');
const offIdx = mixed.indexOf('⬜');
assert.ok(onIdx >= 0 && offIdx > onIdx, 'both sections present, ✅ before ⬜');
const onLine = mixed.slice(onIdx, offIdx);
assert.ok(onLine.includes('submit_image') && onLine.includes('transcribe_track'), 'configured caps in ✅ section');
assert.ok(!onLine.includes('submit_voice'), 'unconfigured cap NOT in ✅ section');
assert.ok(mixed.slice(offIdx).includes('submit_voice'), 'unconfigured cap in ⬜ section');

// ── vendor granularity + routing semantics ──
// single configured vendor → named with its tool arg and "直接用"
applyLiveKeyStatus({ KLING_API_KEY: { configured: true } });
const vendored = capabilitiesPrompt({ ...ALL_OFF, video: true });
assert.ok(vendored.includes('Kling(model=kling) — use it directly'), 'single vendor → use directly');
assert.ok(!vendored.includes('seedance2'), 'unconfigured vendor NOT listed');

applyLiveKeyStatus({ FAL_KEY: { configured: true } });
const falRouted = capabilitiesPrompt({ ...ALL_OFF, image: true, video: true });
assert.ok(falRouted.includes('Fal.ai(model=fal)'), 'Fal key enables an explicit provider');
assert.ok(!falRouted.includes('Seedance(model=seedance2)'), 'Fal does not impersonate native providers');
assert.ok(falRouted.includes('No Fal model selected'), 'unset Fal default asks for a model');
applyLiveModels({ FAL_IMAGE_MODEL: 'nano-banana-2' });
const falDefault = capabilitiesPrompt({ ...ALL_OFF, image: true });
assert.ok(falDefault.includes('Saved Fal model: nano-banana-2'), 'selected Fal model reaches the assistant');
applyLiveKeyStatus({ FAL_KEY: { configured: true }, AGNES_IMAGE_API_KEY: { configured: true } });
applyLiveModels({ PREFERRED_IMAGE_VENDOR: 'agnes-image', FAL_IMAGE_MODEL: 'nano-banana-2' });
const agnesNotFal = capabilitiesPrompt({ ...ALL_OFF, image: true });
assert.ok(agnesNotFal.includes('user default: Agnes Image(model=agnes-image)'), 'Agnes stays the image default beside a Fal key');
assert.ok(agnesNotFal.includes('Fal image models (only when calling model=fal'),
  'the Fal catalog stays reachable beside another default, scoped to model=fal');
applyLiveKeyStatus({ FAL_KEY: { configured: true }, AGNES_IMAGE_API_KEY: { configured: true }, IMAGE_API_KEY: { configured: true } });
applyLiveModels({});
assert.ok(capabilitiesPrompt({ ...ALL_OFF, image: true }).includes('Fal image models'),
  'several image vendors and no saved default still list the Fal models');
applyLiveModels({});

// one minimax key lights all its vendor rows
applyLiveKeyStatus({ MINIMAX_API_KEY: { configured: true } });
const mm = capabilitiesPrompt({ ...ALL_OFF, video: true, image: true, voice: true, music: true });
assert.ok(mm.includes('Hailuo(model=hailuo)') && mm.includes('MiniMax(model=image-01)')
  && mm.includes('MiniMax(provider=minimax)'), 'one minimax key lights all its vendor rows');

applyLiveKeyStatus({ ATLASCLOUD_API_KEY: { configured: true } });
const atlas = capabilitiesPrompt({ ...ALL_OFF, music: true });
assert.ok(atlas.includes('Atlas Cloud(provider=atlas)'), 'Atlas key lights the Atlas music route');

// Doubao needs its API key: unconfigured status hides the vendor
applyLiveKeyStatus({});
const half = capabilitiesPrompt({ ...ALL_OFF, voice: true });
assert.ok(!half.includes('Doubao(provider=doubao)'), 'doubao without API key stays hidden');

// saved Doubao default speaker reaches the agent so it can be passed verbatim
applyLiveKeyStatus({ DOUBAO_TTS_API_KEY: { configured: true }, DOUBAO_TTS_VOICE_ID: { configured: true } });
applyLiveModels({ DOUBAO_TTS_VOICE_ID: 'S_5wulnA7i2' });
const doubaoDefault = capabilitiesPrompt({ ...ALL_OFF, voice: true });
assert.ok(doubaoDefault.includes('Doubao(provider=doubao)'), 'configured Doubao is selectable');
assert.ok(doubaoDefault.includes('Doubao default speaker ID: S_5wulnA7i2'), 'saved speaker reaches the agent');
applyLiveKeyStatus({});
applyLiveModels({});

// several vendors + NO user default → agent must ask before first use
applyLiveKeyStatus({ KLING_API_KEY: { configured: true }, SEEDANCE_API_KEY: { configured: true } });
applyLiveModels({});
const askFirst = capabilitiesPrompt({ ...ALL_OFF, video: true });
assert.ok(askFirst.includes('ask_followup_questions'), 'no default + several vendors → ask the user first');
assert.ok(askFirst.includes('Seedance(model=seedance2)') && askFirst.includes('Kling(model=kling)'), 'options listed');

// user default set → use it, never ask
applyLiveModels({ PREFERRED_VIDEO_VENDOR: 'kling' });
const preferred = capabilitiesPrompt({ ...ALL_OFF, video: true });
assert.ok(preferred.includes('user default: Kling(model=kling) — use it without asking again'), 'user default honored');
assert.ok(!preferred.includes('ask_followup_questions'), 'no ask when default set');

// default points at an UNCONFIGURED vendor → falls back to ask (not blindly honored)
applyLiveModels({ PREFERRED_VIDEO_VENDOR: 'hailuo' });
const stalePref = capabilitiesPrompt({ ...ALL_OFF, video: true });
assert.ok(stalePref.includes('ask_followup_questions'), 'default for unconfigured vendor → ask instead');

// several vendors + AUTO mode (user delegated) → agent picks freely, no forced ask
applyLiveKeyStatus({ KLING_API_KEY: { configured: true }, SEEDANCE_API_KEY: { configured: true } });
applyLiveModels({});
const autoMode = capabilitiesPrompt({ ...ALL_OFF, video: true }, 'auto');
assert.ok(!autoMode.includes('ask_followup_questions'), 'auto mode → no forced ask before first use');
assert.ok(autoMode.includes('pick the most suitable one yourself'), 'auto mode → agent picks and states the reason');

// several vendors + MANUAL mode → still asks (regression)
const manualMode = capabilitiesPrompt({ ...ALL_OFF, video: true }, 'manual');
assert.ok(manualMode.includes('ask_followup_questions'), 'manual mode → ask before first use');

// the provider-choice rule names the routing ladder and pins choice to the list
assert.ok(autoMode.includes('user default → single provider → ask once in manual mode → pick freely in auto mode'),
  'provider-choice rule documents the routing ladder');
assert.ok(autoMode.includes('Never use a provider that is not in the list above'), 'choice pinned to configured list');
assert.ok(autoMode.includes('guide them to Settings'), 'unconfigured capability points to Settings');

// ── tsx (no vite define): CONFIGURED_CAPS falls back to all-false without throwing ──
assert.equal(typeof CONFIGURED_CAPS.image, 'boolean', 'CONFIGURED_CAPS resolves under tsx (all-false fallback, no ReferenceError)');
assert.equal(CONFIGURED_CAPS.image, false, 'fallback is all-false outside Vite');

applyLiveKeyStatus({ LLM_OFOX_API_KEY: { configured: true }, IMAGE_API_KEY: { configured: true } });
applyLiveModels({ PREFERRED_VIDEO_VENDOR: 'ofox' });
const ofox = capabilitiesPrompt({ ...ALL_OFF, video: true, image: true });
assert.ok(ofox.includes('Video generation(submit_video · user default: OFox(model=ofox)'));
assert.ok(ofox.includes('Image generation(submit_image · available: gpt-image(model=gpt-image-2) — use it directly)'));
applyLiveKeyStatus({});
assert.ok(!capabilitiesPrompt({ ...ALL_OFF, video: true }).includes('OFox(model=ofox)'), 'unconfigured OFox stays hidden');

applyLiveKeyStatus({ AGNES_IMAGE_API_KEY: { configured: true }, AGNES_VIDEO_API_KEY: { configured: true } });
applyLiveModels({ PREFERRED_IMAGE_VENDOR: 'agnes-image', PREFERRED_VIDEO_VENDOR: 'agnes-video' });
const agnes = capabilitiesPrompt({ ...ALL_OFF, image: true, video: true });
assert.ok(agnes.includes('user default: Agnes Image(model=agnes-image) — use it without asking again'));
assert.ok(agnes.includes('user default: Agnes Video(model=agnes-video) — use it without asking again'));
// Xiaomi MiMo TTS lights its vendor row from its own key; the saved default voice reaches the agent
applyLiveKeyStatus({ XIAOMI_TTS_API_KEY: { configured: true }, XIAOMI_TTS_VOICE_ID: { configured: true } });
applyLiveModels({ XIAOMI_TTS_VOICE_ID: '冰糖' });
const xiaomi = capabilitiesPrompt({ ...ALL_OFF, voice: true });
assert.ok(xiaomi.includes('Xiaomi MiMo(provider=xiaomi)'), 'configured Xiaomi MiMo is selectable');
assert.ok(xiaomi.includes('Xiaomi MiMo default voice ID: 冰糖'), 'saved default voice reaches the agent');
applyLiveModels({ XIAOMI_TTS_VOICE_ID: 'data:audio/wav;base64,UklGRg==' });
assert.ok(!capabilitiesPrompt().includes('data:audio'), 'never include voice samples in agent instructions');
applyLiveModels({ XIAOMI_TTS_MODEL: 'mimo-v2.5-tts-voiceclone', XIAOMI_TTS_VOICE_ID: '冰糖' });
assert.ok(!capabilitiesPrompt().includes('default voice ID: 冰糖'), 'cloning ignores the saved preset');
applyLiveKeyStatus({});
applyLiveModels({});

console.log('capabilities.verify: ok');

applyLiveModels({ WEB_SEARCH_PROVIDER: 'disabled' });
assert.match(capabilitiesPrompt(ALL_OFF), /page reading are disabled by the server/);
applyLiveModels({});
assert.match(capabilitiesPrompt(ALL_OFF), /use Firecrawl and require FIRECRAWL_API_KEY\. The anonymous Parallel Search MCP and keyless Keenable are used only when the user sets WEB_SEARCH_PROVIDER=parallel or keenable/,
  'keyless providers stay opt-in when the setting is empty');
applyLiveModels({ WEB_SEARCH_PROVIDER: 'firecrawl' });
assert.match(capabilitiesPrompt(ALL_OFF), /explicitly use Firecrawl and require FIRECRAWL_API_KEY/);
applyLiveModels({ WEB_SEARCH_PROVIDER: 'parallel' });
assert.match(capabilitiesPrompt(ALL_OFF), /explicitly use anonymous Parallel/);
applyLiveModels({ WEB_SEARCH_PROVIDER: 'keenable' });
assert.match(capabilitiesPrompt(ALL_OFF), /explicitly use Keenable without a search key/);
applyLiveModels({ WEB_SEARCH_PROVIDER: 'contextdev' });
applyLiveKeyStatus({});
assert.match(capabilitiesPrompt(ALL_OFF), /needs CONTEXT_DEV_API_KEY/);
applyLiveKeyStatus({ CONTEXT_DEV_API_KEY: { configured: true } });
const searchOnly = capabilitiesPrompt({ ...ALL_OFF, web: true });
assert.match(searchOnly, /Use Context.dev for web_search/);
assert.match(searchOnly.split('⬜')[1]!, /Advanced web extraction/);
assert.doesNotMatch(searchOnly, /web_search\/web_browser excerpts/);
applyLiveKeyStatus({ CONTEXT_DEV_API_KEY: { configured: true }, FIRECRAWL_API_KEY: { configured: true } });
assert.match(capabilitiesPrompt({ ...ALL_OFF, web: true }).split('⬜')[0]!, /Advanced web extraction/);
applyLiveModels({});

// ── stock routing names the tool's real argument and explains Firecrawl's fallback ──
applyLiveKeyStatus({ PEXELS_API_KEY: { configured: true } });
const stock = capabilitiesPrompt({ ...ALL_OFF, stock: true });
assert.ok(stock.includes('Pexels(platforms=pexels) — use it directly'),
  'stock routing names platforms=, the argument search_stock_media accepts');
assert.ok(!stock.includes('Pexels(provider=pexels)'),
  'no stock routing tag names a provider arg the tool does not accept');

applyLiveKeyStatus({ FIRECRAWL_API_KEY: { configured: true } });
const firecrawlStock = capabilitiesPrompt({ ...ALL_OFF, stock: true });
assert.ok(firecrawlStock.includes('only FIRECRAWL_API_KEY is configured'),
  'a Firecrawl-only stock setup explains its fallback role instead of listing no provider');
assert.ok(firecrawlStock.includes('do not pass platforms=firecrawl'),
  'Firecrawl is not advertised as a platforms value');
applyLiveKeyStatus({});
