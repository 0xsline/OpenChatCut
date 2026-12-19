
import { drawings, palettes, lines } from '../../src/library/styledSceneArtwork.ts';
import { VIDEO_STYLES } from '../../src/library/videoStyleCatalog.ts';

type Scene = { title: string; caption: string; illustration: string; seconds: number; styleId: string };
const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function validateStyledScenes(input: unknown): Scene[] {
  if (!Array.isArray(input) || input.length < 1 || input.length > 12) throw new Error('Provide 1 to 12 scenes');
  return input.map((v: any) => {
    const title = String(v?.title ?? '').trim(), caption = String(v?.caption ?? '').trim();
    const illustration = String(v?.illustration ?? ''), styleId = String(v?.styleId ?? '');
    const seconds = Number(v?.seconds);
    if (!title || title.length > 65 || !caption || caption.length > 125 ||
        !Object.hasOwn(drawings, illustration) || !VIDEO_STYLES.some(s => s.id === styleId) ||
        !Number.isFinite(seconds) || seconds < 1 || seconds > 15) throw new Error('Invalid styled scene');
    return { title, caption, illustration, styleId, seconds };
  });
}

export function styledSceneSvg(scene: Scene): string {
  const style = VIDEO_STYLES.find(s => s.id === scene.styleId)!;
  const [paper, ink, accent, secondary] = palettes[style.category] ?? palettes.Illustration;
  const pencil = ['Illustration', 'Handmade Materials', 'Print & Surface'].includes(style.category);
  const title = lines(scene.title, 24, 3).map((s,i) => '<text x="596" y="' + (220+i*68) + '" font-family="DejaVu Serif" font-size="50" font-weight="bold" fill="' + ink + '">' + xml(s) + '</text>').join('');
  const caption = lines(scene.caption, 42, 3).map((s,i) => '<text x="598" y="' + (455+i*35) + '" font-family="DejaVu Sans" font-size="25" fill="' + ink + '">' + xml(s) + '</text>').join('');
  return '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">' +
    '<defs><pattern id="grain" width="11" height="13" patternUnits="userSpaceOnUse"><path d="M0 2 L11 8 M-3 9 L5 13" stroke="' + ink + '" stroke-width=".8" opacity=".12"/></pattern></defs>' +
    '<rect width="1280" height="720" fill="' + paper + '"/><rect width="1280" height="720" fill="url(#grain)" opacity="' + (pencil ? 1 : .28) + '"/>' +
    '<path d="M64 64 H1216 M64 656 H1216" stroke="' + ink + '" stroke-width="2" opacity=".45"/><path d="M64 64 H310" stroke="' + accent + '" stroke-width="7"/>' +
    '<rect x="66" y="130" width="475" height="450" rx="12" fill="' + secondary + '" opacity=".19"/><circle cx="302" cy="354" r="180" fill="' + accent + '" opacity=".18"/>' +
    '<g transform="translate(122 174)" stroke="' + ink + '" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none">' + drawings[scene.illustration] + '</g>' +
    '<path d="M96 551 H220 M96 562 H174" stroke="' + accent + '" stroke-width="4"/>' + title + caption + '</svg>';
}
