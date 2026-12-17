import { jevSettings } from './jevSettings';
import { FAL_MODELS } from '../../../shared/fal-models';
import { IMAGINEART_IMAGE_MODELS, IMAGINEART_VIDEO_MODELS } from '../../../shared/imagineart-models';
// Set the information architecture of the panel (first-level classification → second-level capability group → third-level provider page → fields) and pure display logic.
// Three columns: Left tree = Category → Capability; Middle column = Vendor list under this capability; Right column = Configuration page of the selected vendor.
// Agent LLM saves independent API URLs, API Keys and models for each vendor; the capability to generate classes can be additionally provided
// Default provider route. Layout/interaction is in SettingsDialog.tsx, vendor icons are in vendorIcons.tsx.
// Security invariant: the secret field only has a Boolean status, and the value will never be backfilled; the model/routing field is a non-secret configuration,
// The current value is echoed through the models channel of GET /api/keys (server-side NON_SECRET_NAMES whitelist).
import { t } from '../../i18n/locale';
import {
  isLocalLlmProvider,
  llmProviderConfigNames,
} from '../../../shared/llm-providers';
import type { CodexAgentStatus } from '../../../shared/codex-agent';
import type { CopilotAgentStatus } from '../../../shared/copilot-agent';
import type { ClaudeCodeAgentStatus } from '../../../shared/claude-code-agent';
import type { VendorId } from './vendorIcons';
import {
  directory,
  modelPicker,
  modelText,
  routeSelect,
  secret,
  text,
  type KeyStatusResponse,
  type SelectOption,
  type SettingsCategory,
  type SettingsField,
  type SettingsGroup,
  type SettingsVendorPage,
} from './settingsFields';
import {
  LOCAL_ASR_SETTINGS_ROUTE,
  ROUTE_NEEDS,
  TRANSCRIPTION_SETTINGS_GROUP,
  VOICE_SETTINGS_GROUP,
  localAsrPage,
} from './settingsMediaProviders';
import { AGENT_VENDOR_PAGES_WITH_VISION, PROXY_PAGE } from './settingsAgentProviders';
import { SOUND_SETTINGS_GROUP } from './settingsSchemaSound';
import { WEB_SEARCH_VENDORS } from './settingsSchemaWeb';

export type {
  FieldKind,
  KeyState,
  KeyStatusResponse,
  SelectOption,
  SettingsCategory,
  SettingsField,
  SettingsGroup,
  SettingsVendorPage,
} from './settingsFields';

const MINIMAX_NOTE = 'MiniMax 同一个 Key，配置一次全能力（生图 / 配音 / 视频 / 音乐）通用。';
const minimaxPage = (cap: string, modelField: SettingsField, title = 'MiniMax', vendor: VendorId = 'minimax'): SettingsVendorPage => ({
  key: `${cap}/${vendor}`, vendor, title, note: MINIMAX_NOTE,
  fields: [
    secret('MINIMAX_API_KEY', 'API Key'),
    text('MINIMAX_BASE_URL', 'Base URL', '默认 https://api.minimaxi.com'),
    modelField,
  ],
});

// BytePlus ModelArk serves image (Seedream) and video (Seedance) from the same Key/Base URL,
// separate from LLM_BYTEPLUS_* (Agent chat) — same sharing convention as MiniMax above.
const BYTEPLUS_NOTE = 'BytePlus ModelArk 同一个 Key，图生 / 视频生成通用；与「Agent 大脑」的 BytePlus 配置各自独立。';
const byteplusPage = (cap: string, modelField: SettingsField, title = 'BytePlus · ModelArk'): SettingsVendorPage => ({
  key: `${cap}/byteplus`, vendor: 'byteplus', title, note: BYTEPLUS_NOTE,
  fields: [
    secret('BYTEPLUS_API_KEY', 'API Key'),
    text('BYTEPLUS_BASE_URL', 'Base URL', '默认 https://ark.ap-southeast.bytepluses.com/api/v3'),
    modelField,
  ],
});

const falPage = (cap: 'image' | 'video'): SettingsVendorPage => ({
  key: `${cap}/fal`, vendor: 'fal', title: 'Fal.ai',
  note: '选择 Fal.ai 作为默认厂商，然后选择模型。聊天中指定的模型优先于此默认值。',
  fields: [
    secret('FAL_KEY', 'API Key'),
    {
      name: cap === 'image' ? 'FAL_IMAGE_MODEL' : 'FAL_VIDEO_MODEL',
      label: cap === 'image' ? '生图模型' : '视频模型', kind: 'select',
      options: [
        { value: '', label: '每次询问（默认）' },
        ...FAL_MODELS.filter((model) => model.kind === cap).map(({ id, label }) => ({ value: id, label })),
      ],
    },
  ],
});

// ImagineArt serves image and video from the same key; the model lists are
// the curated catalog in shared/imagineart-models.ts.
const imagineArtPage = (cap: 'image' | 'video'): SettingsVendorPage => ({
  key: `${cap}/imagineart`, vendor: 'imagineart', title: 'ImagineArt',
  note: cap === 'image'
    ? 'ImagineArt 文生图（2.0 / 1.5 Pro / 1.5），一个 Key 与视频通用。仅文生图，不支持参考图；提示词上限 2000 字，每次最多 4 张。'
    : 'ImagineArt 上的 Seedance 合作模型，一个 Key 与生图通用。仅文生视频，4–15 秒；时长/分辨率按模型由 API 校验。',
  fields: [
    secret('IMAGINE_API_KEY', 'API Key'),
    text('IMAGINEART_BASE_URL', 'Base URL', '默认 https://api.imagine.art/v1'),
    modelPicker(
      cap === 'image' ? 'IMAGINEART_IMAGE_MODEL' : 'IMAGINEART_VIDEO_MODEL',
      cap === 'image' ? '生图模型' : '视频模型',
      cap === 'image' ? 'imagineart-2.0' : 'seedance-2.0',
      (cap === 'image' ? IMAGINEART_IMAGE_MODELS : IMAGINEART_VIDEO_MODELS).map(({ id }) => id),
    ),
  ],
});

// Basic web research provider (web_search / web_browser). Parallel is the keyless
// Search MCP compiled into the server; Firecrawl needs its API key. One select keeps
// the value in the WEB_SEARCH_PROVIDER keystore slot, so a future provider (e.g.
// Keenable) is one more option here and no wiring changes.
export const WEB_SEARCH_PROVIDER_FIELD: SettingsField = {
  name: 'WEB_SEARCH_PROVIDER',
  label: '网页搜索提供商',
  kind: 'select',
  note: 'Parallel 免 Key 即可搜索网页；Firecrawl 需要 API Key。停用后 web_search / web_browser 直接报错。留空等同 Firecrawl。',
  options: [
    { value: '', label: '默认（Firecrawl，需 Key）' },
    { value: 'firecrawl', label: 'Firecrawl（需 Key）' },
    { value: 'parallel', label: 'Parallel（免 Key）' },
    { value: 'keenable', label: 'Keenable（免 Key）' },
    { value: 'disabled', label: '停用网页搜索' },
  ],
};

export const SETTINGS_CATEGORIES: readonly SettingsCategory[] = [
  {
    key: 'agent', title: 'Agent 模型', icon: 'sparkles',
    groups: [
      { key: 'llm', title: 'Agent 大脑',
        hint: '对话与工具调用的核心，未配置无法对话。',
        vendors: AGENT_VENDOR_PAGES_WITH_VISION },
    ],
  },
  { key: 'decision', title: '决策模型', icon: 'sliders', groups: [jevSettings] },
  {
    key: 'proxy', title: '网络代理', icon: 'plug',
    groups: [
      { key: 'proxy', title: '网络代理', hint: '统一配置服务端访问海外 API 使用的代理地址。', vendors: [PROXY_PAGE] },
    ],
  },
  {
    key: 'generation', title: 'AI 生成', icon: 'image',
    groups: [
      { key: 'image', title: '生图', hint: 'submit_image · 文生图 / 图生图，任一厂商即可。',
        route: routeSelect('PREFERRED_IMAGE_VENDOR', [
          { value: 'fal', label: 'Fal.ai' },
          { value: 'gpt-image-2', label: 'OpenAI gpt-image' },
          { value: 'nano-banana', label: 'Gemini Nano Banana' },
          { value: 'image-01', label: 'MiniMax' },
          { value: 'wavespeed', label: 'WaveSpeed' },
          { value: 'byteplus', label: 'BytePlus · Seedream' },
          { value: 'grok-imagine', label: 'xAI Grok Imagine' },
          { value: 'agnes-image', label: 'Agnes Image' },
          { value: 'imagineart', label: 'ImagineArt' },
        ]),
        vendors: [
          { key: 'image/openai', vendor: 'openai', title: 'OpenAI', fields: [
            secret('IMAGE_API_KEY', 'API Key（gpt-image）'),
            text('IMAGE_BASE_URL', 'Base URL', '默认 https://api.openai.com'),
          ] },
          { key: 'image/gemini', vendor: 'gemini', title: 'Google Gemini', fields: [
            secret('GEMINI_API_KEY', 'API Key（Nano Banana）'),
            text('GEMINI_BASE_URL', 'Base URL', '默认 https://generativelanguage.googleapis.com'),
            modelText('GEMINI_IMAGE_MODEL', '生图模型', 'gemini-3.1-flash-image'),
          ] },
          falPage('image'),
          minimaxPage('image', modelPicker('MINIMAX_IMAGE_MODEL', '生图模型', 'image-01', ['image-01', 'image-01-live'])),
          { key: 'image/wavespeed', vendor: 'wavespeed', title: 'WaveSpeed', fields: [
            secret('WAVESPEED_API_KEY', 'API Key'),
            text('WAVESPEED_BASE_URL', 'Base URL', '默认 https://api.wavespeed.ai'),
            modelText('WAVESPEED_IMAGE_MODEL', '生图模型', 'bytedance/seedream-v5.5'),
          ] },
          byteplusPage('image', modelText('BYTEPLUS_IMAGE_MODEL', '生图模型', 'seedream-4-5-251128',
            '测试连接后可直接选择接口返回的模型，也可以手动填写模型 ID。', true), 'BytePlus · Seedream'),
          { key: 'image/xai', vendor: 'xai', title: 'xAI · Grok Imagine',
            note: '使用 xAI 订阅会话（SuperGrok / X Premium+，优先）或 LLM_XAI_API_KEY 生成图片。文生图：最多 4 张，1K / 2K。',
            fields: [
              modelText('XAI_IMAGE_MODEL', '生图模型', 'grok-imagine-image-2.0',
                '测试连接后可直接选择接口返回的模型，也可以手动填写模型 ID。', true),
            ] },
          { key: 'image/agnes', vendor: 'agnes', title: 'Agnes AI',
            note: 'Agnes Image 2.5 Flash，文生图与图生图。尺寸档位 1K/2K/3K/4K，支持多种宽高比。',
            fields: [
              secret('AGNES_IMAGE_API_KEY', 'API Key'),
              text('AGNES_IMAGE_BASE_URL', 'Base URL', '默认 https://apihub.agnes-ai.com/v1'),
              modelText('AGNES_IMAGE_MODEL', '生图模型', 'agnes-image-2.5-flash'),
            ] },
          imagineArtPage('image'),
        ] },
      VOICE_SETTINGS_GROUP,
      { key: 'video', title: '生视频', hint: 'submit_video · 文 / 图生视频，任一厂商即可。',
        route: routeSelect('PREFERRED_VIDEO_VENDOR', [
          { value: 'fal', label: 'Fal.ai' },
          { value: 'seedance2', label: 'Seedance' },
          { value: 'kling', label: '可灵' },
          { value: 'hailuo', label: 'MiniMax 海螺' },
          { value: 'byteplus', label: 'BytePlus · Seedance' },
          { value: 'grok-imagine-video', label: 'xAI Grok Imagine' },
          { value: 'gemini-omni', label: 'Google · Gemini Omni' },
          { value: 'ofox', label: 'OFox · 多模型' },
          { value: 'agnes-video', label: 'Agnes Video' },
          { value: 'imagineart', label: 'ImagineArt · Seedance' },
        ]),
        vendors: [
          falPage('video'),
          { key: 'video/seedance', vendor: 'seedance', title: 'Seedance · 火山', fields: [
            secret('SEEDANCE_API_KEY', 'API Key'),
            text('SEEDANCE_BASE_URL', 'Base URL', '默认 https://ark.cn-beijing.volces.com/api/v3'),
            modelText('SEEDANCE_VIDEO_MODEL', '视频模型', 'doubao-seedance-2-0-260128'),
          ] },
          { key: 'video/kling', vendor: 'kling', title: '可灵 Kling', fields: [
            secret('KLING_API_KEY', 'API Key'),
            text('KLING_BASE_URL', 'Base URL', '默认 https://api-singapore.klingai.com'),
            modelText('KLING_VIDEO_MODEL', '视频模型', 'kling-v3-omni'),
          ] },
          minimaxPage('video', modelPicker('MINIMAX_VIDEO_MODEL', '视频模型', 'MiniMax-Hailuo-02',
            ['MiniMax-Hailuo-02', 'MiniMax-Hailuo-2.3', 'MiniMax-Hailuo-2.3-Fast', 'S2V-01']), 'MiniMax 海螺', 'hailuo'),
          byteplusPage('video', modelText('BYTEPLUS_VIDEO_MODEL', '视频模型', 'seedance-1-5-pro-251215',
            '测试连接后可直接选择接口返回的模型，也可以手动填写模型 ID。', true), 'BytePlus · Seedance'),
          { key: 'video/xai', vendor: 'xai', title: 'xAI · Grok Imagine (视频)',
            note: '使用 xAI 订阅会话（SuperGrok / X Premium+，优先）或 LLM_XAI_API_KEY 生成视频。文生视频：1–15 秒，自带音轨，480p / 720p / 1080p。',
            fields: [
              modelText('XAI_VIDEO_MODEL', '视频模型', 'grok-imagine-video-1.5',
                '测试连接后可直接选择接口返回的模型，也可以手动填写模型 ID。', true),
            ] },
          { key: 'video/gemini-omni', vendor: 'gemini', title: 'Google · Gemini Omni Flash',
            note: '使用 GEMINI_API_KEY（与 Nano Banana 生图相同）。文生视频 / 图生视频 / 首尾帧 / 最多 6 张参考图；比例仅 16:9 与 9:16；分辨率 360p / 720p / 1080p / 4k；时长 3–15 秒（首尾帧 3–10 秒，不填默认 10 秒）。默认模型 gemini-omni-1.2-flash。',
            fields: [
              secret('GEMINI_API_KEY', 'API Key'),
              text('GEMINI_BASE_URL', 'Base URL', '默认 https://generativelanguage.googleapis.com'),
              modelText('GEMINI_OMNI_VIDEO_MODEL', '视频模型', 'gemini-omni-1.2-flash',
                'Google AI Studio / Gemini API 的 Omni 视频模型 ID。'),
            ] },
          { key: 'video/ofox', vendor: 'ofox', title: 'OFox · 多模型网关',
            note: '使用 LLM_OFOX_API_KEY（在 Agent 供应商里配置 OFox）生成视频。一个 Key 覆盖 Seedance、Wan 等视频模型；支持文生视频、首帧/首尾帧图生视频与图片参考（最多 9 张）；时长/分辨率按模型由 API 校验，2–30 秒。',
            fields: [
              modelText('OFOX_VIDEO_MODEL', '视频模型', 'bytedance/seedance-2.0-fast',
                '测试连接后可直接选择接口返回的模型，也可以手动填写模型 ID。', true),
            ] },
          { key: 'video/agnes', vendor: 'agnes', title: 'Agnes AI',
            note: 'Agnes Video 2.5 Flash，文生视频、首尾帧控制与图片/音频参考。固定 720P，时长 4–12 秒。',
            fields: [
              secret('AGNES_VIDEO_API_KEY', 'API Key'),
              text('AGNES_VIDEO_BASE_URL', 'Base URL', '默认 https://apihub.agnes-ai.com/v1'),
              modelText('AGNES_VIDEO_MODEL', '视频模型', 'agnes-video-2.5-flash'),
            ] },
          imagineArtPage('video'),
        ] },
      { key: 'music', title: '生音乐', hint: 'submit_music · 文字 / 成片生成配乐，任一厂商即可。',
        route: routeSelect('PREFERRED_MUSIC_VENDOR', [
          { value: 'mureka', label: 'Mureka' },
          { value: 'minimax', label: 'MiniMax' },
          { value: 'atlas', label: 'Atlas Cloud' },
          { value: 'sonilo', label: 'Sonilo' },
        ]),
        vendors: [
          { key: 'music/mureka', vendor: 'mureka', title: 'Mureka', fields: [
            secret('MUREKA_API_KEY', 'API Key'),
            text('MUREKA_BASE_URL', 'Base URL', '默认 https://api.mureka.ai'),
            modelText('MUREKA_MUSIC_MODEL', '音乐模型', 'auto'),
          ] },
          minimaxPage('music', modelPicker('MINIMAX_MUSIC_MODEL', '音乐模型', 'music-2.6',
            ['music-3.0', 'music-2.6', 'music-3.0-free', 'music-2.6-free', 'music-cover', 'music-cover-free'])),
          { key: 'music/atlas', vendor: 'atlas', title: 'Atlas Cloud', fields: [
            secret('ATLASCLOUD_API_KEY', 'API Key'),
            text('ATLASCLOUD_API_BASE', 'Base URL', '默认 https://api.atlascloud.ai/api/v1'),
            modelPicker('ATLASCLOUD_MUSIC_MODEL', '音乐模型', 'minimax/music-2.6', ['minimax/music-2.6']),
          ] },
          { key: 'music/sonilo', vendor: 'sonilo', title: 'Sonilo',
            note: '按成片生成：把渲染好的视频交给 Sonilo，配乐跟着画面节奏走（可选一句风格提示，不填也行）。'
              + '配乐自带授权、可商用（以条款为准）；每条音轨附 license_id 留档。'
              + '同一个 Key 也用于按成片生成音效（submit_sound，免版税）。',
            fields: [
              secret('SONILO_API_KEY', 'API Key'),
              text('SONILO_BASE_URL', 'Base URL', '默认 https://api.sonilo.com'),
            ] },
        ] },
      SOUND_SETTINGS_GROUP,
    ],
  },
  {
    key: 'assets', title: '素材 · 转写', icon: 'folder',
    groups: [
      { key: 'stock', title: '在线图库', hint: 'search_stock_media · 搜索可商用图片 / 视频素材。',
        vendors: [
          { key: 'stock/pexels', vendor: 'pexels', title: 'Pexels', fields: [secret('PEXELS_API_KEY', 'API Key')] },
          { key: 'stock/pixabay', vendor: 'pixabay', title: 'Pixabay', fields: [secret('PIXABAY_API_KEY', 'API Key')] },
          { key: 'stock/unsplash', vendor: 'unsplash', title: 'Unsplash', fields: [secret('UNSPLASH_ACCESS_KEY', 'Access Key')] },
          { key: 'stock/freesound', vendor: 'freesound', title: 'Freesound', fields: [secret('FREESOUND_API_KEY', 'API Key')] },
        ] },
      TRANSCRIPTION_SETTINGS_GROUP,
    ],
  },
  {
    key: 'cloud', title: '存储', icon: 'cloud',
    groups: [
      { key: 'storage', title: '默认工程位置', hint: '新工程和生成素材的默认保存位置，以及可选的 R2 云备份。',
        vendors: [
          { key: 'storage/projects', vendor: 'localdisk', title: '默认工程位置',
            note: '新建工程、历史版本和应用生成的素材保存在这里。桌面端从外部拖入的文件和文件夹保留在原位置，'
              + '工程只建立引用；浏览器运行时会上传托管副本。修改后重启应用生效。',
            fields: [
              directory('OPENCHATCUT_DATA_DIR', '默认工程位置', '应用默认数据目录',
                '桌面端选择目录后保存，确认迁移清单，再关闭工程库并重启迁移。清除后迁回默认目录。'),
              directory('MEDIA_DIR', '媒体保存位置', '跟随默认工程位置',
                '上传副本、兼容视频及生成素材保存在这里。引用原文件仍可能生成兼容文件；清除后跟随工程位置。'),
            ] },
          { key: 'storage/r2', vendor: 'r2', title: 'Cloudflare R2',
            note: '未配置时素材只存本机。配置后：每次上传同步写入 R2（桶保持私有，'
              + '读取经本地服务回源，src 路径不变）；本机缺文件时自动从云端取回。改动即时生效。'
              + 'R2 控制台建桶 → R2 API Token（Object Read & Write）即可拿到下面四个值。',
            fields: [
              { name: 'R2_ENABLED', label: '云同步', kind: 'toggle',
                note: '停用后新上传只存本地（密钥保留、已上云文件不受影响）；重新启用即恢复写穿。' },
              secret('R2_ACCOUNT_ID', 'Account ID'),
              secret('R2_ACCESS_KEY_ID', 'Access Key ID'),
              secret('R2_SECRET_ACCESS_KEY', 'Secret Access Key'),
              secret('R2_BUCKET', 'Bucket 名'),
            ] },
        ] },
    ],
  },
  {
    key: 'tools', title: '增强工具', icon: 'sliders',
    groups: [
      { key: 'sandbox', title: '沙箱执行', hint: 'run_code · 云端沙箱运行 ffmpeg / node / python。',
        vendors: [
          { key: 'sandbox/e2b', vendor: 'e2b', title: 'E2B',
            note: '云端隔离 Linux 沙箱，不触碰本机文件。Agent 用它跑 run_code：ffprobe 探测素材时长 / '
              + '尺寸编码、ffmpeg 转码 / 抽帧 / 加工音视频、执行 node / python 技能脚本，结果回传后'
              + '由本地工具应用到时间线。未配置只影响这些工具，剪辑与预览不受影响。',
            fields: [
              secret('E2B_API_KEY', 'API Key'),
              text('E2B_TEMPLATE', '模板 ID（可选）', undefined,
                '默认模板不带 ffmpeg；转码 / 抽帧类任务需自建含 ffmpeg 的模板并填其 ID。'),
            ] },
        ] },
      { key: 'web', title: '网页抓取', hint: 'web_browser · web_search · 网页检索与抓取（Keenable 免 Key）。',
        route: WEB_SEARCH_PROVIDER_FIELD,
        vendors: WEB_SEARCH_VENDORS,
      },
      { key: 'publish', title: '发布到社交平台', hint: 'publish_to_social · 把导出的成片发布到 TikTok、Instagram、YouTube 等平台。',
        vendors: [
          { key: 'publish/upload-post', vendor: 'uploadpost', title: 'Upload-Post',
            note: '一个 Key 发布到 TikTok、Instagram、YouTube、LinkedIn、Facebook、X、Threads、Pinterest、Bluesky。'
              + '先在 Upload-Post 创建一个 Profile 并连接各平台账号，再把 Profile 名称填在下面。'
              + 'Agent 发布前总会先预览平台、标题与视频，等你确认后才上传；YouTube 默认私密。',
            fields: [
              secret('UPLOAD_POST_API_KEY', 'API Key'),
              text('UPLOAD_POST_PROFILE', 'Profile', undefined, '在 Upload-Post 控制台创建、已连接社交账号的 Profile 名称。'),
              text('UPLOAD_POST_BASE_URL', 'Base URL', '默认 https://api.upload-post.com',
                '自建 / 代理部署时填写自己的 Upload-Post 地址。'),
            ] },
        ] },
    ],
  },
  {
    key: 'interface', title: '界面', icon: 'layoutPanel',
    groups: [
      { key: 'display', title: '显示', hint: '界面缩放与显示相关设置。',
        vendors: [
          { key: 'display/scale', vendor: 'localasr', title: '界面缩放',
            note: '调整整个编辑器的缩放比例（80%–150%）。桌面版保存后立即生效，也可用 Ctrl/Cmd + +/- 快速调整、Ctrl/Cmd + 0 复位。浏览器版请使用浏览器自带缩放。',
            fields: [
              { name: 'UI_SCALE', label: '界面缩放', kind: 'select', defaultLabel: '100%',
                options: [
                  { value: '0.8', label: '80%' },
                  { value: '0.9', label: '90%' },
                  { value: '1', label: '100%' },
                  { value: '1.1', label: '110%' },
                  { value: '1.25', label: '125%' },
                  { value: '1.5', label: '150%' },
                ] },
            ] },
        ] },
    ],
  },
  {
    key: 'local', title: '本地模型', icon: 'database',
    groups: [
      { key: 'local', title: '本地模型', hint: '本地转写、节拍与音乐分析、画面语义搜索。模型按需安装，数据不出本机。',
        vendors: [
          { key: LOCAL_ASR_SETTINGS_ROUTE, vendor: 'localasr', title: '本地转写', icon: 'mic', kind: 'local-models', fields: localAsrPage.fields },
          { key: 'local/music/packs', vendor: 'localasr', title: '节拍与音乐分析', icon: 'music', kind: 'local-models', fields: [] },
          { key: 'local/semantic/setup', vendor: 'localasr', title: '画面语义搜索', icon: 'search', kind: 'local-models', fields: [] },
        ] },
    ],
  },
];

/** Temporary changes: field name in map = temporary storage; '' = clear explicitly (model fields will return to default).*/
export type StagedValues = Record<string, string>;

export function omitKey(obj: StagedValues, name: string): StagedValues {
  return Object.fromEntries(Object.entries(obj).filter(([k]) => k !== name));
}

/** '' is explicitly cleared and sent as is; non-null values ​​are sent after trimming; pure blank input is regarded as unchanged (to prevent misclearing).*/
export function buildPatch(values: StagedValues): Record<string, string> {
  const patch: Record<string, string> = {};
  for (const [name, raw] of Object.entries(values)) {
    if (raw === '') patch[name] = '';
    else if (raw.trim() !== '') patch[name] = raw.trim();
  }
  return patch;
}

export function savedMessage(): string {
  return t('已保存 · 工具即时生效，Agent 下一条消息即可感知');
}

/** Whether the field goes through the non-confidential models value channel (current value echo; temporary baseline = current value on the server; clear = return to default).*/
export function isModelField(field: SettingsField): boolean {
  return field.kind === 'select' || field.kind === 'toggle' || field.defaultLabel !== undefined;
}

/** Current model/routing value on the server ('' = not set = use default).*/
export function modelValue(status: KeyStatusResponse | null, name: string): string {
  return status?.models?.[name] ?? '';
}

/** provider page "Configured": Every secret field on the page is configured; */
export function vendorConfigured(
  status: KeyStatusResponse | null,
  page: SettingsVendorPage,
  codexStatus?: CodexAgentStatus | null,
  copilotStatus?: CopilotAgentStatus | null,
  claudeCodeStatus?: ClaudeCodeAgentStatus | null,
): boolean {
  if (page.connection === 'codex') {
    return Boolean(codexStatus?.installed && codexStatus.account?.type === 'chatgpt');
  }
  if (page.connection === 'copilot') {
    return Boolean(copilotStatus?.installed && copilotStatus.supported && copilotStatus.authenticated);
  }
  if (page.connection === 'claude-code') {
    return Boolean(claudeCodeStatus?.installed && claudeCodeStatus.account?.loggedIn);
  }
  if (page.connection === 'xai-oauth') {
    return Boolean(status?.keys?.LLM_XAI_OAUTH_API_KEY?.configured);
  }
  if (!status) return false;
  if (isLocalLlmProvider(page.vendor)) {
    const names = llmProviderConfigNames(page.vendor);
    return Boolean(status.models[names.model]?.trim());
  }
  const secrets = page.fields.filter((f) => f.kind === 'secret');
  if (secrets.length === 0) return page.fields.some((f) => Boolean(status.keys[f.name]?.configured));
  return secrets.every((f) => Boolean(status.keys[f.name]?.configured));
}
/** Determination of configured capability group: LLM and proxy are page-backed; others use server capability flags. */
export function groupConfigured(
  status: KeyStatusResponse | null,
  group: SettingsGroup,
  codexStatus?: CodexAgentStatus | null,
  copilotStatus?: CopilotAgentStatus | null,
  claudeCodeStatus?: ClaudeCodeAgentStatus | null,
): boolean {
  if (group.key === 'llm' || group.key === 'proxy' || group.key === 'jev') {
    return group.vendors.some((page) =>
      vendorConfigured(status, page, codexStatus, copilotStatus, claudeCodeStatus));
  }
  return status ? Boolean(status.caps[group.key]) : false;
}

/** Classification logo: Number of configured capabilities/Total number of capabilities (capability level count).*/
export function categoryGroupStats(
  status: KeyStatusResponse | null,
  category: SettingsCategory,
  codexStatus?: CodexAgentStatus | null,
  copilotStatus?: CopilotAgentStatus | null,
  claudeCodeStatus?: ClaudeCodeAgentStatus | null,
): { done: number; total: number } {
  return {
    done: category.groups
      .filter((group) =>
        groupConfigured(status, group, codexStatus, copilotStatus, claudeCodeStatus)).length,
    total: category.groups.length,
  };
}

/** Select key → ability group in the left tree (the group key is globally unique); if not found, fall back to the first group.*/
export function findGroup(key: string): SettingsGroup {
  return SETTINGS_CATEGORIES.flatMap((c) => c.groups).find((g) => g.key === key)
    ?? SETTINGS_CATEGORIES[0].groups[0];
}

/** Complete options for select rendering: insert "default (xxx)" before model select; routing select comes with "ask every time".*/
export function selectOptions(field: SettingsField): readonly SelectOption[] {
  const base = field.options ?? [];
  if (field.defaultLabel === undefined) return base;
  return [{ value: '', label: t('默认（{name}）', { name: t(field.defaultLabel) }) }, ...base];
}

// Routing requirements live beside the provider groups so settings and capability
// expansion share one focused provider-data surface.

/** Routing drop-down option copy: Add the "(not configured)" suffix when the provider has not configured it, and it is still optional (there is a fallback inquiry guardrail on the Agent side).
 * Non-routing select (model drop-down) returns unchanged.*/
export function selectOptionLabel(
  status: KeyStatusResponse | null, field: SettingsField, opt: SelectOption,
): string {
  if (!field.name.startsWith('PREFERRED_') || opt.value === '') return t(opt.label);
  const needs = ROUTE_NEEDS[opt.value];
  const has = (n: string): boolean => Boolean(status?.keys[n]?.configured);
  const ok = Boolean(needs?.some((group) => group.every(has)));
  return ok ? t(opt.label) : t('{name}（未配置）', { name: t(opt.label) });
}

/** Input box placeholder: secret / Ordinary text never backfills, only describes the status; model text describes the default value.*/
export function fieldPlaceholder(field: SettingsField, configured: boolean, stagedClear: boolean): string {
  if (isModelField(field)) {
    if (stagedClear) return t('恢复默认 · 保存后生效');
    return field.defaultLabel ? t('默认 {name}', { name: t(field.defaultLabel) }) : t('默认');
  }
  if (stagedClear) return t('将清除 · 保存后生效');
  if (configured) return field.placeholder ? t('已自定义 · 留空保持不变') : t('已配置 · 留空保持不变');
  return field.placeholder ? t(field.placeholder) : t('未配置 · 粘贴以启用');
}
