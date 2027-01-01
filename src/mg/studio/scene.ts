import type { CSSProperties } from 'react';
import type { MgItem } from '../../template-host';

// Variant numbers are part of the clip format. Never infer them from catalog order.
export type MotionInput = { item: MgItem; variant: number; frame: number };
export const unit = (x: number) => Math.min(1, Math.max(0, x));
export const smooth = (t: number) => 1 - (1 - unit(t)) ** 3;
export const fill: CSSProperties = { position: 'absolute', inset: 0 };
export const column: CSSProperties = { display: 'flex', flexDirection: 'column', justifyContent: 'center' };
export const center: CSSProperties = { ...column, alignItems: 'center', textAlign: 'center' };
export const row: CSSProperties = { display: 'flex', alignItems: 'center', gap: 28 };
export const fit = (s: string, size: number, width = 1550) => {
  const units = Math.max(
    1,
    ...s
      .split('\n')
      .map((line) =>
        Array.from(line).reduce(
          (sum, c) =>
            sum + (c.charCodeAt(0) > 127 ? 1 : /[WMO@]/.test(c) ? 0.9 : /[ .,il]/.test(c) ? 0.29 : 0.62),
          0,
        ),
      ),
  );
  return Math.min(size, Math.max(28, width / units));
};
export function ink(color: string) {
  const [r, g, b] = color.startsWith('#')
    ? color.length === 4
      ? color
          .slice(1)
          .split('')
          .map((x) => parseInt(x + x, 16))
      : [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
    : (color.match(/\d+/g) || []).map(Number);
  return r * 0.27 + g * 0.64 + b * 0.09 > 153 ? '#17191d' : '#fafaff';
}
export function scene({ item, variant: v, frame }: MotionInput) {
  const p = item.props || {};
  const get = (...keys: string[]) => {
    for (const k of keys) {
      const x = p[k];
      if (typeof x === 'number' || (typeof x === 'string' && x.trim())) return String(x);
    }
    return '';
  };
  const n = (k: string, fallback: number) => {
    const x = get(k);
    return x && Number.isFinite(Number(x)) ? Number(x) : fallback;
  };
  const one = (...ids: number[]) => ids.includes(v);
  const clock = frame * Math.max(0.1, n('animSpeed', n('animationSpeed', 1)));
  const ease = (start = 0, length = 16) => smooth((clock - start) / Math.max(length, 1));
  const entrance = (start = 0, lift = 60, span = 15): CSSProperties => {
    const x = ease(start, span);
    return { opacity: x, transform: 'translateY(' + (1 - x) * lift + 'px)' };
  };
  const clear = p.transparentBackground === true || p.transparentBackground === 'true';
  const bg =
    get(
      'bgColor',
      'backgroundColor',
      'bgStart',
      'bgGradientStart',
      'appBgColor',
      'bgBaseColor',
      'bgColorOuter',
      'gradientStart',
      'bgBlue',
    ) ||
    (one(63, 95)
      ? one(63)
        ? '#fffaf1'
        : '#dceee3'
      : one(15, 16, 17, 18, 87, 88)
        ? '#f6f0e5'
        : one(24, 34, 74, 99, 131, 143, 157, 158, 159, 160, 161)
          ? '#0b121d'
          : '#131421');
  const color =
    get('textColor', 'inkColor', 'titleColor', 'mainColor', 'labelColor', 'color', 'textPrimaryColor') ||
    ink(bg);
  const accent =
    get(
      'accentColor',
      'primaryColor',
      'accentColor1',
      'highlightColor',
      'barColor',
      'lineColor',
      'barColorStart',
      'ringColor',
      'accentCopper',
      'primaryTextColor',
      'neonColor',
      'accentLineColor',
      'checkColor',
      'color1',
      'goldColor',
      'seriesAPos',
      'themeColor',
      'hotColor1',
    ) || (ink(bg) === '#17191d' ? '#3764cb' : '#92e4cb');
  const second =
    get(
      'accentColor2',
      'secondaryColor',
      'color2',
      'line2Color',
      'chartColor2',
      'accentTeal',
      'blobColor2',
      'hotColor2',
      'bgAmber',
    ) || '#ec8472';
  const font =
    get(
      'fontFamily',
      'titleFontFamily',
      'fontFamilyTitle',
      'titleFont',
      'headlineFont',
      'fontTitle',
      'fontHeading',
      'mainFont',
      'fontFamilyMain',
      'primaryFont',
      'serifFont',
      'sansFont',
      'fontSans',
      'textFont',
      'labelFont',
    ) ||
    (one(
      47,
      49,
      56,
      58,
      60,
      73,
      87,
      103,
      108,
      121,
      125,
      126,
      127,
      128,
      129,
      130,
      170,
      171,
      172,
      173,
      174,
      175,
      187,
      188,
      189,
      190,
      191,
      209,
    )
      ? 'Georgia, serif'
      : 'Arial, sans-serif');
  const bodyFont =
    get(
      'bodyFont',
      'bodyFontFamily',
      'fontFamilyBody',
      'textFontFamily',
      'fontBody',
      'labelFontFamily',
      'descFont',
      'listFont',
      'subtitleFontFamily',
      'subtitleFont',
      'fontFamilySeries',
      'fontAccent',
    ) || font;
  const combine = (...keys: string[]) =>
    keys
      .map((k) => get(k))
      .filter(Boolean)
      .join(' ');
  const title =
    get(
      'titleText',
      'mainTitle',
      'chapterTitle',
      'mainText',
      'title',
      'textTitle',
      'headlineText',
      'primaryText',
      'questionText',
      'headerText',
      'textContent',
      'priceText',
      'promptText',
      'nameText',
    ) ||
    combine(
      'titleLine1',
      'titleLine2',
      'line1Text',
      'line2Text',
      'line3Text',
      'line4Text',
      'line1',
      'line2',
      'textLine1',
      'textLine2',
      'chapterText1',
      'chapterText2',
      'chapterTitle1',
      'chapterTitle2',
      'chapterTitleSans1',
      'chapterTitleSerif',
      'chapterTitleSans2',
      'titleWord1',
      'titleWord2',
      'titleTop',
      'titleBottom',
      'titleW1S',
      'titleW1',
      'titleW2',
      'titleW2S',
      'titleW2_2',
      'titleW3S1',
      'titleW3',
      'titleW3S2',
    );
  const sub = get(
    'subtitleText',
    'subTitleText',
    'subtitle',
    'subText',
    'taglineText',
    'textSubtitle',
    'chapterSubtitle',
    'sourceText',
    'labelText',
    'seriesTitle',
    'noteText',
    'roleText',
  );
  const list = (key: (i: number) => string, count = 6) =>
    Array.from({ length: count }, (_, i) => key(i + 1)).filter(Boolean);
  return {
    v,
    frame,
    clock,
    p,
    get,
    n,
    one,
    ease,
    entrance,
    clear,
    bg,
    color,
    accent,
    second,
    font,
    bodyFont,
    combine,
    title,
    sub,
    list,
  };
}
export type Scene = ReturnType<typeof scene>;
