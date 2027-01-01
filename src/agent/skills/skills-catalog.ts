import { getPluginSkill } from './plugin-skills';
import type { SkillDefinition } from './skill-types';

interface CreativeSkillMetadata {
  id: string;
  slug: string;
  name: string;
  nameZh: string;
  summary: string;
  scenarios: string[];
}

export const CREATIVE_SKILL_METADATA: CreativeSkillMetadata[] = [
  {
    id: 'creative-livestream-to-clips',
    slug: 'livestream-to-clips',
    name: 'Livestream to Clips',
    nameZh: '直播智能切片',
    summary: '把带货、游戏、访谈、教学、娱乐、体育、音乐或混合直播录屏剪成有证据、可发布的高光切片。',
    scenarios: [
      'livestream-to-clips',
      'live-highlights',
      'stream-clips',
      'gaming-highlights',
      'commerce-clips',
      '直播切片'
    ]
  },
  {
    id: 'creative-long-video-to-shorts',
    slug: 'long-video-to-shorts',
    name: 'Long Video to Shorts',
    nameZh: '长视频转短视频',
    summary: '把一条长播客、访谈、课程或直播剪成适合社媒发布的短视频和高光。',
    scenarios: [
      'long-video-to-shorts',
      'reels',
      'tiktok',
      'shorts',
      'social-clips',
      'highlight-reel'
    ]
  },
  {
    id: 'creative-multi-clips-to-reels',
    slug: 'multi-clips-to-reels',
    name: 'Multi Clips to Reels',
    nameZh: '多素材剪 Reels',
    summary: '把产品、活动、旅行或游戏素材剪成适合社媒发布的 Reels。',
    scenarios: [
      'multi-clips-to-reels',
      'multi-clips-to-shorts',
      'raw-clips',
      'reels',
      'tiktok',
      'shorts'
    ]
  },
  {
    id: 'creative-ai-cinematic-short-film',
    slug: 'ai-cinematic-short-film',
    name: 'AI Cinematic Short Film',
    nameZh: 'AI 电影感短片',
    summary: '规划并制作 AI 电影感短片，覆盖故事、镜头、提示词、连续性和最终检查。',
    scenarios: [
      'ai-film',
      'cinematic',
      'seedance',
      'story',
      'short-film',
      'video-generation'
    ]
  },
  {
    id: 'creative-product-ad-video-script',
    slug: 'product-ad-video-script',
    name: 'Product Ad Video Script',
    nameZh: '产品广告脚本',
    summary: '把产品或页面转成广告角度、开头钩子、分镜、字幕、CTA 和视觉方向。',
    scenarios: [
      'ad',
      'e-commerce',
      'landing-page',
      'marketing',
      'product',
      'script'
    ]
  },
  {
    id: 'creative-explainer-video',
    slug: 'explainer-video',
    name: 'Explainer Video',
    nameZh: '解说视频制作',
    summary: '把主题、脚本、配音、产品逻辑或数据做成完整解说视频。',
    scenarios: [
      'concept',
      'course',
      'data',
      'education',
      'explainer',
      'explainer-video'
    ]
  },
  {
    id: 'creative-motion-graphic-placement',
    slug: 'motion-graphic-placement',
    name: 'Motion Graphic Placement',
    nameZh: '动效点缀指南',
    summary: '在合适时机添加动效，强化表达且不遮挡内容。',
    scenarios: [
      'creator-video',
      'interview',
      'lecture',
      'motion-graphic-placement',
      'motion-graphics',
      'podcast'
    ]
  },
  {
    id: 'creative-storyboard-shot-breakdown',
    slug: 'storyboard-shot-breakdown',
    name: 'Storyboard Shot Breakdown',
    nameZh: '拉片分镜图',
    summary: '逐镜拆解镜头语言，并生成分镜参考图。',
    scenarios: [
      'cinematography',
      'director-logic',
      'film-analysis',
      'shot-analysis',
      'shot-breakdown',
      'storyboard'
    ]
  },
  {
    id: 'creative-video-thumbnail-generator',
    slug: 'video-thumbnail-generator',
    name: 'Video Thumbnail Generator',
    nameZh: '视频封面生成',
    summary: '基于视频内容和真实画面生成适合平台的封面图。',
    scenarios: [
      'bilibili-cover',
      'cover-image',
      'poster',
      'shorts-cover',
      'thumbnail',
      'video-cover'
    ]
  },
  {
    id: 'creative-news-rough-cut',
    slug: 'news-rough-cut',
    name: 'News Rough Cut',
    nameZh: '新闻智能粗剪',
    summary: '把新闻素材粗剪为一条内容完整、逻辑清晰、节奏紧凑的新闻短视频，不加任何外部声音。',
    scenarios: [
      'news-rough-cut',
      'news-cut',
      '新闻剪辑',
      '粗剪新闻',
      'news footage',
      'rough-cut-news'
    ]
  },
  {
    id: 'creative-skill-creator',
    slug: 'skill-creator',
    name: 'Skill Creator',
    nameZh: '技能创作器',
    summary: '把重复流程或想法做成可复用的自定义技能（SKILL.md），并安装到本机技能目录。',
    scenarios: [
      'create-skill',
      'skill-creator',
      'make-a-skill',
      'new-skill',
      'workflow-capture',
      '创建技能',
      '写技能',
      '把流程做成技能'
    ]
  },
  {
    id: 'creative-cut-review',
    slug: 'cut-review',
    name: 'Cut Review',
    nameZh: 'AI 审片',
    summary: '对当前时间线成片做有证据的审片：技术 QA、画面抽帧、音频试听与结构化问题清单，可一键修复后复验。',
    scenarios: [
      'cut-review',
      'review-cut',
      'ai-review',
      'quality-check',
      'final-check',
      '审片',
      '成片检查',
      '导出前检查'
    ]
  }
];

export const CREATIVE_SKILLS: SkillDefinition[] = CREATIVE_SKILL_METADATA.flatMap((metadata) => {
  const file = getPluginSkill(metadata.slug);
  if (!file) {
    if (typeof import.meta.env !== 'undefined') {
      throw new Error(`Creative skill metadata references missing SKILL.md: ${metadata.slug}`);
    }
    return [];
  }
  return [{
    ...metadata,
    description: file.description,
    body: file.body,
    files: file.files,
    source: 'builtin',
  }];
});

let customSkills: SkillDefinition[] = [];

export function setCustomSkills(list: SkillDefinition[]): void {
  customSkills = list;
}

/** Built-in then custom skills shown in the Creative Mode picker. */
export function allCreativeSkills(): SkillDefinition[] {
  return [...CREATIVE_SKILLS, ...customSkills];
}

// Old project preferences stored the workflow number in the UUID tail.
const retiredWorkflows: Record<number, string> = {
  15: 'creative-livestream-to-clips',
  4: 'creative-long-video-to-shorts',
  12: 'creative-multi-clips-to-reels',
  5: 'creative-ai-cinematic-short-film',
  6: 'creative-product-ad-video-script',
  11: 'creative-explainer-video',
  8: 'creative-motion-graphic-placement',
  9: 'creative-storyboard-shot-breakdown',
  10: 'creative-video-thumbnail-generator',
  14: 'creative-news-rough-cut',
  13: 'creative-skill-creator',
  16: 'creative-cut-review',
};

export function canonicalSkillId(id: string): string {
  const match = /^11111111-1240-4000-8000-(\d{12})$/.exec(id);
  return match ? retiredWorkflows[Number(match[1])] ?? id : id;
}

export function findSkill(id: string | null | undefined): SkillDefinition | undefined {
  if (!id) return undefined;
  const active = canonicalSkillId(id);
  return CREATIVE_SKILLS.find((skill) => skill.id === active) ?? customSkills.find((skill) => skill.id === id);
}
