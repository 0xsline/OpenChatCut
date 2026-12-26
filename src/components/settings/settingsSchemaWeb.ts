// Web-search vendor pages, split out of settingsSchema.ts to stay under the
// 500-line source ceiling. Display-only data: no logic lives here.
import { secret, text, type SettingsVendorPage } from './settingsFields';

export const WEB_SEARCH_VENDORS: readonly SettingsVendorPage[] = [
  { key: 'web/keenable', vendor: 'keenable', title: 'Keenable',
    note: '免账号、免 API Key 的网页检索与阅读：web_search 返回标题、URL 和摘要，web_browser 返回页面 Markdown。'
      + '在「搜索 / 网页阅读」中选择 Keenable 后，无需填 Key 即可用；匿名接口按 IP 限流（每秒 10 次、每小时 1000 次）。'
      + '可选填 Keenable API Key 仅用于提升限流，不填也能用。截图、页面动作、结构化提取、'
      + '其它格式与站点映射/爬取/批量抓取始终走 Firecrawl。',
    fields: [secret('KEENABLE_API_KEY', 'API Key（可选，仅提升限流）')] },
  { key: 'web/contextdev', vendor: 'contextdev', title: 'Context.dev',
    note: '选择 Context.dev 后，web_search 将查询、数量和可选的来源域名发送至 Context.dev，返回标题、链接、摘要和可用的发布日期。最多 100 个域名，包含子域名，留空不限。网页阅读需显式选择 Firecrawl。',
    fields: [secret('CONTEXT_DEV_API_KEY', 'API Key'), text('CONTEXT_DEV_DOMAINS', '来源域名（可选，逗号分隔）', 'example.org,example.com')] },
  { key: 'web/firecrawl', vendor: 'firecrawl', title: 'Firecrawl',
    note: '同一个 Key 也给「在线图库」兜底：官方图库没搜到的图片由 Firecrawl 补上，未配置 Pixabay 时也会补视频。它不是图库的 provider / platforms 值，搜图时不用填写。',
    fields: [secret('FIRECRAWL_API_KEY', 'API Key')] },
];
