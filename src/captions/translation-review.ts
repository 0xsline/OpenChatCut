import { reviewTranslations } from '../decision/editor';
import { t } from '../i18n/locale';
import { showAppToast } from '../ui/appToast';

// Delivery of the translation never waits for a secondary model. No review writes to the timeline.
export async function notifyTranslationReview(sources: string[] | undefined, texts: string[], lang: string, single = false) {
  if (!sources) return;
  const issues = await reviewTranslations(sources, texts, lang);
  if (!issues?.length) return;
  const lines = issues.slice(0, 8).join(', ') + (issues.length > 8 ? '…' : '');
  showAppToast(single ? t('请核对刚翻译的字幕，原文与译文可能有出入。')
    : t('建议复查刚翻译的第 {lines} 条字幕，原意可能有变化。', { lines }), { ms: 8500 });
}
