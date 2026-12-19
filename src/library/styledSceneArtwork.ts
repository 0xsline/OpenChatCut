export const drawings: Record<string, string> = {
  globe: '<circle cx="180" cy="180" r="132"/><ellipse cx="180" cy="180" rx="60" ry="132"/><path d="M48 180 H312 M65 115 Q180 150 295 115 M65 245 Q180 210 295 245"/>',
  conversation: '<path d="M42 72 Q42 45 72 45 H260 Q290 45 290 75 V180 Q290 210 260 210 H140 L85 255 V210 H72 Q42 210 42 180 Z"/><path d="M85 95 H245 M85 130 H215 M85 165 H170 M190 250 H280 L315 285 V215"/>',
  people: '<circle cx="110" cy="105" r="42"/><circle cx="250" cy="105" r="42"/><path d="M35 285 V245 Q35 168 110 168 Q185 168 185 245 V285 Z M175 285 V245 Q175 168 250 168 Q325 168 325 245 V285 Z"/>',
  document: '<path d="M72 35 H230 L290 95 V315 H72 Z M230 35 V95 H290 M105 140 H250 M105 180 H250 M105 220 H220 M105 260 H195"/>',
  compass: '<circle cx="180" cy="180" r="130"/><path d="M180 65 L218 180 L180 295 L142 180 Z M65 180 H105 M255 180 H295 M180 75 V110 M180 250 V285"/>',
  heart: '<path d="M180 292 C135 250 44 193 44 120 C44 52 130 38 180 101 C230 38 316 52 316 120 C316 193 225 250 180 292 Z"/>',
};
export const palettes: Record<string, string[]> = {
  Illustration: ['#f5ead3','#473b30','#a95e41','#648579'],
  'Print & Surface': ['#eee0c9','#302c28','#b34d38','#867558'],
  'Shapes & Typography': ['#f1f0e9','#202b37','#2166a5','#db7942'],
  'Film & Motion': ['#172029','#f3e8d5','#e0ad63','#718d9c'],
  '3D Worlds': ['#252640','#f1e8ff','#b19ae8','#72bbbc'],
  'Data & Places': ['#edf0df','#283c31','#487e61','#b68242'],
  'Screens & Interfaces': ['#14212d','#e4f1fa','#4ca5cf','#a9c97d'],
  'Light & Signal': ['#151224','#f5e9ff','#db71e0','#53cddd'],
  Documentary: ['#e5ded0','#302c27','#b66e3e','#657c76'],
  'Characters & Panels': ['#f7edda','#41312e','#cb6946','#65799b'],
  'Handmade Materials': ['#eadbc0','#4d392e','#a2623b','#71876a'],
  'Science & Instruments': ['#142b36','#e4f2ec','#4fc5b5','#ddae65'],
  'Retro Play': ['#282340','#fce6bd','#f17676','#65c6bd'],
  'Product & Space': ['#e9e9e5','#292e35','#467d9c','#ab8a63'],
  'Abstract Motion': ['#191925','#f2edf6','#d75b9b','#65b8ce'],
};

export function lines(text: string, width: number, limit: number): string[] {
  const result: string[] = [];
  for (const word of text.trim().split(/\s+/)) {
    const last = result.length - 1;
    if (last < 0 || result[last].length + word.length + 1 > width) result.push(word);
    else result[last] += ' ' + word;
  }
  return result.slice(0, limit);
}

