
import { drawings, palettes, lines } from '../../src/library/styledSceneArtwork.ts';
import { VIDEO_STYLES } from '../../src/library/videoStyleCatalog.ts';
import { getStyleDirective } from '../../src/library/styleDirectives.ts';

type Scene = { title: string; caption: string; visualDirection: string; narration: string; soundCue?: string; language?: string; illustration: string; seconds: number; styleId: string; sourceGroup?: string };
const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function validateStyledScenes(input: unknown): Scene[] {
  if (!Array.isArray(input) || input.length < 1 || input.length > 12) throw new Error('Provide 1 to 12 scenes');
  return input.map((v: any) => {
    const title = String(v?.title ?? '').trim(), caption = String(v?.caption ?? '').trim();
const illustration = String(v?.illustration ?? ''), styleId = String(v?.styleId ?? ''), sourceGroup = v?.sourceGroup == null ? undefined : String(v.sourceGroup);
    const visualDirection = String(v?.visualDirection ?? '').trim(), narration = String(v?.narration ?? '').trim(), soundCue = String(v?.soundCue ?? '').trim(), language = String(v?.language ?? 'vi');
    const seconds = Number(v?.seconds);
    if (!title || title.length > 65 || !caption || caption.length > 125 || !visualDirection || visualDirection.length > 180 || !narration || narration.length > 220 || soundCue.length > 100 ||
        !Object.hasOwn(drawings, illustration) || !VIDEO_STYLES.some(s => s.id === styleId) ||
        (sourceGroup != null && sourceGroup !== (('sourceGroup' in (VIDEO_STYLES.find(s => s.id === styleId) ?? {})) ? String((VIDEO_STYLES.find(s => s.id === styleId) as any).sourceGroup) : 'original-99')) ||
        !Number.isFinite(seconds) || seconds < 1 || seconds > 15) throw new Error('Invalid styled scene');
return { title, caption, visualDirection, narration, ...(soundCue ? { soundCue } : {}), language, illustration, styleId, sourceGroup, seconds };
  });
}

export function styledSceneSvg(scene: Scene): string {
  const style = VIDEO_STYLES.find(s => s.id === scene.styleId)!;
  const directive = getStyleDirective(style.id);
  const seed = [...style.id].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
  let [paper, ink, accent, secondary] = palettes[style.category] ?? palettes.Illustration;
  const sourceDetails = "sourceDetails" in style ? style.sourceDetails as Record<string, any> : undefined;
  const sourcePalette = sourceDetails?.palette as Record<string, any> | undefined;
  const color = (value: unknown): string | undefined => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : undefined;
  const sourcePaper = color(sourcePalette?.paper) ?? color(sourcePalette?.bg);
  const sourceInk = color(sourcePalette?.ink) ?? color(sourcePalette?.fg);
  const sourceAccent = color(sourcePalette?.accent);
  const sourceMuted = color(sourcePalette?.muted) ?? (Array.isArray(sourcePalette?.extra) ? color(sourcePalette.extra[0]) : undefined);
  if (sourcePaper) paper = sourcePaper;
  if (sourceInk) ink = sourceInk;
  if (sourceAccent) accent = sourceAccent;
  if (sourceMuted) secondary = sourceMuted;
  const hints = (style.id + ' ' + style.name + ' ' + style.look + ' ' + JSON.stringify(sourceDetails ?? '')).toLowerCase();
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
  const signatureDots = /dot|halftone|pointill|dither|screen/.test(directive.surface.toLowerCase()) ? '<pattern id="surface" width="' + (7 + seed % 8) + '" height="' + (7 + seed % 8) + '" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.2" fill="' + ink + '" opacity=".36"/></pattern>' : '';
  const signatureWeave = /fiber|woven|paper|cloth|fabric/.test(directive.surface.toLowerCase()) ? '<pattern id="surface" width="19" height="19" patternUnits="userSpaceOnUse"><path d="M0 3 H19 M3 0 V19" stroke="' + ink + '" stroke-width=".6" opacity=".16"/></pattern>' : '';
  const surfacePattern = pencilGrain || signatureDots || signatureWeave || pixelGrid || grid || halftone
    || '<pattern id="surface" width="11" height="13" patternUnits="userSpaceOnUse"><path d="M0 2 L11 8 M-3 9 L5 13" stroke="' + ink + '" stroke-width=".8" opacity=".1"/></pattern>';
  const glow = neon ? '<filter id="glow"><feGaussianBlur stdDeviation="7" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>' : '';
  const edge = pixel ? '<rect x="64" y="64" width="1152" height="592" fill="none" stroke="' + accent + '" stroke-width="10"/>' : '<path d="M64 64 H1216 M64 656 H1216" stroke="' + ink + '" stroke-width="2" opacity=".45"/>';
  const pencilNotes = style.id === 'colored-pencil-atlas'
    ? '<path d="M360 202 L488 172 M360 460 L488 488" stroke="' + accent + '" stroke-width="2" fill="none"/><text x="390" y="160" font-family="DejaVu Sans" font-size="13" fill="' + ink + '">FIELD NOTE 01</text><text x="382" y="516" font-family="DejaVu Sans" font-size="13" fill="' + ink + '">SPECIMEN / DETAIL</text>'
    : '';
  const drawFilter = neon ? ' filter="url(#glow)"' : '';
  const direction = lines(scene.visualDirection, 48, 2).map(s => '<text x="598" y="580" font-family="DejaVu Sans" font-size="14" fill="' + secondary + '" opacity=".94">' + xml(s) + '</text>').join('');
  const motif = style.category === 'Data & Places'
    ? '<path d="M620 405 C735 325 770 510 890 375 S1060 340 1160 245" fill="none" stroke="' + accent + '" stroke-width="5" stroke-dasharray="12 8"/><circle cx="620" cy="405" r="8" fill="' + accent + '"/><circle cx="890" cy="375" r="8" fill="' + secondary + '"/><circle cx="1160" cy="245" r="8" fill="' + accent + '"/>'
    : style.category === 'Screens & Interfaces'
      ? '<rect x="570" y="195" width="620" height="360" rx="18" fill="none" stroke="' + accent + '" stroke-width="2"/><path d="M570 240 H1190 M608 218 H650 M668 218 H710" stroke="' + accent + '" stroke-width="5"/><circle cx="1150" cy="218" r="5" fill="' + secondary + '"/>'
    : style.category === 'Science & Instruments'
      ? '<circle cx="1080" cy="340" r="112" fill="none" stroke="' + accent + '" stroke-width="2"/><circle cx="1080" cy="340" r="76" fill="none" stroke="' + secondary + '" stroke-width="1"/><path d="M1080 215 V465 M955 340 H1205 M1000 260 L1160 420 M1160 260 L1000 420" stroke="' + accent + '" stroke-width="1" opacity=".7"/>'
    : style.category === 'Characters & Panels'
      ? '<path d="M570 195 H765 V365 H570 Z M777 195 H970 V365 H777 Z M982 195 H1190 V365 H982 Z" fill="none" stroke="' + accent + '" stroke-width="3"/><path d="M570 385 H1190" stroke="' + ink + '" stroke-width="2" opacity=".4"/>'
    : style.category === 'Retro Play'
      ? '<path d="M590 195 H1170 V525 H590 Z M590 250 H1170 M650 195 V525 M710 195 V525 M770 195 V525 M830 195 V525 M890 195 V525 M950 195 V525 M1010 195 V525 M1070 195 V525 M1130 195 V525" fill="none" stroke="' + accent + '" stroke-width="2" opacity=".42"/>'
    : style.category === '3D Worlds'
      ? '<path d="M585 445 L875 290 L1170 445 L875 590 Z M585 445 V505 L875 650 L1170 505 V445 M875 290 V350" fill="' + secondary + '" fill-opacity=".08" stroke="' + accent + '" stroke-width="2" opacity=".75"/>'
    : style.category === 'Light & Signal'
      ? '<path d="M585 365 C630 365 630 245 675 245 S720 480 765 480 S810 300 855 300 S900 425 945 425 S990 215 1035 215 S1080 500 1125 500 S1150 365 1190 365" fill="none" stroke="' + accent + '" stroke-width="4" opacity=".75"' + drawFilter + '/>'
    : style.category === 'Shapes & Typography'
      ? '<path d="M585 220 H1190 M585 245 H1190 M585 520 H1190" stroke="' + accent + '" stroke-width="2" opacity=".35"/><circle cx="1070" cy="355" r="92" fill="' + secondary + '" opacity=".18"/><rect x="1080" y="270" width="96" height="96" fill="none" stroke="' + accent + '" stroke-width="4" transform="rotate(12 1128 318)"/>'
    : style.category === 'Handmade Materials' || style.category === 'Print & Surface'
      ? '<path d="M590 230 L1110 200 L1175 485 L640 525 Z" fill="' + secondary + '" opacity=".13" stroke="' + accent + '" stroke-width="3"/><path d="M610 245 L1125 215 M655 500 L1150 465" stroke="' + ink + '" stroke-width="2" opacity=".38"/>'
    : style.category === 'Abstract Motion'
      ? '<circle cx="1000" cy="360" r="155" fill="none" stroke="' + accent + '" stroke-width="3"/><ellipse cx="1000" cy="360" rx="205" ry="78" fill="none" stroke="' + secondary + '" stroke-width="2" transform="rotate(-24 1000 360)"/><circle cx="1000" cy="360" r="22" fill="' + accent + '"/>'
    : style.category === 'Product & Space'
      ? '<ellipse cx="1000" cy="490" rx="215" ry="38" fill="' + ink + '" opacity=".10"/><path d="M780 480 Q1000 535 1220 480" fill="none" stroke="' + accent + '" stroke-width="3"/><circle cx="1120" cy="250" r="100" fill="' + secondary + '" opacity=".1"/>'
    : style.category === 'Documentary'
      ? '<path d="M575 205 H635 M575 205 V265 M1185 205 H1125 M1185 205 V265 M575 525 H635 M575 525 V465 M1185 525 H1125 M1185 525 V465" fill="none" stroke="' + accent + '" stroke-width="4"/><text x="1035" y="555" font-size="13" font-family="DejaVu Sans" fill="' + secondary + '">SOURCE / CONTEXT</text>'
    : '<path d="M600 500 C750 460 880 500 1175 455 M600 518 C780 480 930 525 1175 480" fill="none" stroke="' + accent + '" stroke-width="2" opacity=".35"/>';

  return '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">' +
    '<defs>' + surfacePattern + glow + '</defs>' +
    '<rect width="1280" height="720" fill="' + paper + '"/><rect width="1280" height="720" fill="url(#surface)" opacity="' + (pencil ? '.72' : '.38') + '"/>' +
    motif + edge + '<path d="M64 64 H310" stroke="' + accent + '" stroke-width="7"/>' +
    '<text x="598" y="166" font-family="DejaVu Sans" font-size="17" letter-spacing="3" fill="' + accent + '">' + xml(style.name.toUpperCase()) + '</text>' +
    '<rect x="66" y="130" width="475" height="450" rx="12" fill="' + secondary + '" opacity=".19"/><circle cx="302" cy="354" r="180" fill="' + accent + '" opacity=".18"/>' +
    '<g transform="translate(122 174)" stroke="' + ink + '" stroke-width="' + (pixel ? '7' : '5') + '" stroke-linecap="round" stroke-linejoin="round" fill="none"' + drawFilter + '>' + drawings[scene.illustration] + '</g>' +
    pencilNotes + direction + '<path d="M96 551 H220 M96 562 H174" stroke="' + accent + '" stroke-width="4"/>' + title + caption + '</svg>';
}
