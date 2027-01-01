// Legacy media paths remain stable as widget identifiers. No audio is served
// by these names, and loading a widget never starts a provider request.
export const AUDITION_IDS: Record<'doubao' | 'elevenlabs', readonly string[]> = {
  doubao: [
    'baqiqingshu', 'dayi', 'huiben', 'jitangnv', 'liuchang', 'morgan', 'naiqimengwa',
    'popo', 'qingcang', 'ruyayichen', 'shuanglangshaonian', 'tangseng', 'vivi',
    'wenroumama', 'xiaohe', 'xiaotian', 'yingtaowanzi', 'yuanboxiaoshu', 'yunzhou', 'zhixingnv',
  ],
  elevenlabs: [
    'alex', 'amelia', 'arabella', 'brittney', 'david', 'frederick', 'hope', 'james',
    'jane', 'jessica', 'jon', 'maria', 'mark', 'peter', 'sully',
  ],
};

export function auditionForPath(path: unknown) {
  if (typeof path !== 'string') return null;
  const match = /^\/voice-samples\/(doubao|elevenlabs)-([a-z]+)\.mp3$/.exec(path);
  if (!match) return null;
  const provider = match[1] as keyof typeof AUDITION_IDS;
  const voiceId = match[2]!;
  if (!AUDITION_IDS[provider].includes(voiceId)) return null;
  const text = provider === 'doubao'
    ? '晨光落在窗边，今天的故事从这里开始。'
    : 'A little light falls across the window, and our story begins.';
  return { path, provider, voiceId, text };
}

export type VoiceAudition = NonNullable<ReturnType<typeof auditionForPath>>;
