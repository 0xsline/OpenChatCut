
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
  let [paper, ink, accent, secondary] = palettes[style.category] ?? palettes.Illustration;
  const hints = (style.id + ' ' + style.name + ' ' + style.look).toLowerCase();
  const pencil = /pencil|cross-tone|botanical|field-guide|pressed-flower|handmade|gouache/.test(hints);
  const pixel = /pixel|voxel|arcade|low-poly|handheld/.test(hints);
  const blueprint = /blueprint|grid|terminal|dashboard|instrument|survey|radar|data|diagram|mechanism/.test(hints);
  const neon = /neon|laser|electric|signal|firefly|aurora|phosphor|luminous/.test(hints);
  const newsprint = /newsprint|archive|monochrome|silent-era|investigation|woodgrain|carved/.test(hints);
  if (style.id === 'colored-pencil-atlas' || /natural-history|field-guide|botanical/.test(hints)) {
    paper = '#f4edda'; ink = '#40392e'; accent = '#b26842'; secondary = '#72866d';
  } else if (style.id === 'ink-and-wash' || /translucent pools|ink impression/.test(hints)) {
    paper = '#f3eee4'; ink = '#30383c'; accent = '#517f85'; secondary = '#9ab7ad';
  } else if (style.id === 'sunlit-gouache' || /sunlit|warm afternoon|soft pigment/.test(hints)) {
    paper = '#f5e3bd'; ink = '#543c32'; accent = '#d17145'; secondary = '#8fa27c';
  } else if (pixel) {
    paper = '#26243a'; ink = '#fff0c2'; accent = '#ff7b72'; secondary = '#4fc5b9';
  } else if (neon) {
    paper = '#141223'; ink = '#f2edff'; accent = '#e56de1'; secondary = '#4c86ba';
  } else if (blueprint) {
    paper = '#122d43'; ink = '#d9f0f8'; accent = '#5bd5db'; secondary = '#4c7890';
  } else if (/midnight|noir/.test(hints)) {
    paper = '#222027'; ink = '#f1e8d7'; accent = '#d4924a'; secondary = '#6f6a65';
  }
  const title = lines(scene.title, 24, 3).map((s,i) => '<text x="596" y="' + (240+i*64) + '" font-family="DejaVu Serif" font-size="50" font-weight="bold" fill="' + ink + '">' + xml(s) + '</text>').join('');
  const caption = lines(scene.caption, 42, 3).map((s,i) => '<text x="598" y="' + (458+i*34) + '" font-family="DejaVu Sans" font-size="24" fill="' + ink + '">' + xml(s) + '</text>').join('');
  const grid = blueprint ? '<pattern id="surface" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0 H0 V40" fill="none" stroke="' + accent + '" stroke-width="1" opacity=".3"/></pattern>' : '';
  const halftone = newsprint ? '<pattern id="surface" width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.2" fill="' + ink + '" opacity=".28"/></pattern>' : '';
  const pixelGrid = pixel ? '<pattern id="surface" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M24 0 H0 V24" fill="none" stroke="' + ink + '" stroke-width="2" opacity=".2"/></pattern>' : '';
  const pencilGrain = pencil ? '<pattern id="surface" width="13" height="15" patternUnits="userSpaceOnUse"><path d="M0 2 L13 8 M-4 10 L7 15 M5 0 L12 4" stroke="' + ink + '" stroke-width=".8" opacity=".22"/></pattern>' : '';
  const surfacePattern = pencilGrain || pixelGrid || grid || halftone
    || '<pattern id="surface" width="11" height="13" patternUnits="userSpaceOnUse"><path d="M0 2 L11 8 M-3 9 L5 13" stroke="' + ink + '" stroke-width=".8" opacity=".1"/></pattern>';
  const glow = neon ? '<filter id="glow"><feGaussianBlur stdDeviation="7" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' : '';
  const edge = pixel ? '<rect x="64" y="64" width="1152" height="592" fill="none" stroke="' + accent + '" stroke-width="10"/>' : '<path d="M64 64 H1216 M64 656 H1216" stroke="' + ink + '" stroke-width="2" opacity=".45"/>';
  const pencilNotes = style.id === 'colored-pencil-atlas'
    ? '<path d="M360 202 L488 172 M360 460 L488 488" stroke="' + accent + '" stroke-width="2" fill="none"/><text x="390" y="160" font-family="DejaVu Sans" font-size="13" fill="' + ink + '">FIELD NOTE 01</text><text x="382" y="516" font-family="DejaVu Sans" font-size="13" fill="' + ink + '">SPECIMEN / DETAIL</text>'
    : '';
  const drawFilter = neon ? ' filter="url(#glow)"' : '';
  return '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">' +
    '<defs>' + surfacePattern + glow + '</defs>' +
    '<rect width="1280" height="720" fill="' + paper + '"/><rect width="1280" height="720" fill="url(#surface)" opacity="' + (pencil ? '.72' : '.38') + '"/>' +
    edge + '<path d="M64 64 H310" stroke="' + accent + '" stroke-width="7"/>' +
    '<text x="598" y="166" font-family="DejaVu Sans" font-size="17" letter-spacing="3" fill="' + accent + '">' + xml(style.name.toUpperCase()) + '</text>' +
    '<rect x="66" y="130" width="475" height="450" rx="12" fill="' + secondary + '" opacity=".19"/><circle cx="302" cy="354" r="180" fill="' + accent + '" opacity=".18"/>' +
    '<g transform="translate(122 174)" stroke="' + ink + '" stroke-width="' + (pixel ? '7' : '5') + '" stroke-linecap="round" stroke-linejoin="round" fill="none"' + drawFilter + '>' + drawings[scene.illustration] + '</g>' +
    pencilNotes + '<path d="M96 551 H220 M96 562 H174" stroke="' + accent + '" stroke-width="4"/>' + title + caption + '</svg>';
}
