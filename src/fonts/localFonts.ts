/**
 * Built-in Chinese display fonts (bundled CJK display fonts) - runtime.
 *
 * Runtime consumption method:
 * `new FontFace(family, url(<path>), { display:'swap', weight })` → document.fonts.
 * The binary is located in assets/fonts/<slug>/<file>.woff2 and the URL is /fonts/....
 *
 * Loading strategy: registerLocalFonts() only registers FontFace(unloaded) - browser and
 * @font-face has the same semantics. Woff2 will be pulled only when the family is actually used for typesetting, not at startup.
 * Full download; ensureLocalFont(family) is an explicit await version (resolved only after load is completed).
 * Headless rendering: render bundle overlay assets/, the same source /fonts path can also be loaded.
 */

/** Normalized matching key (case/whitespace/punctuation insensitive). */
export function normalizeFontKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\s_\-·.,'"`]+/g, '');
}

export interface LocalCjkFont {
  /** CSS font-family canonical name (MG/caption fontFamily uses this). */
  family: string;
  /** importName, also serves as a searchable alias. */
  importName: string;
  /** Chinese alias. */
  aliasZh: string[];
  /** Retired family names that may still occur in saved CSS or title styles. */
  legacyFamilies?: readonly string[];
  /** weight → same-origin URL (/fonts/… ← assets/fonts product static). */
  files?: Record<number, string>;
  /** Same-origin stylesheet for unicode-range variable-font shards. */
  stylesheet?: string;
  /** Inclusive CSS variable-font weight range. */
  weightRange?: readonly [number, number];
}

// License by style (all are public and free licensed fonts):
export const LOCAL_CJK_FONTS: readonly LocalCjkFont[] = [
  // Noto Sans SC v40 — SIL Open Font License 1.1. The Fontsource package
  // preserves Google Fonts' unicode-range variable WOFF2 shards, so existing
  // project weights from 100 through 900 stay offline without synthetic aliases.
  { family: 'Noto Sans SC', importName: 'NotoSansSC', aliasZh: ['Noto Sans CJK SC', '思源黑体'],
    stylesheet: '/fonts/noto-sans-sc/noto-sans-sc.css', weightRange: [100, 900] },
  // Deyihei — SIL Open Font License 1.1(github.com/atelier-anchor/smiley-sans, v2.0.1)
  { family: 'Smiley Sans', importName: 'SmileySans', aliasZh: ['得意黑'],
    files: { 400: '/fonts/smiley-sans/SmileySans-Oblique.woff2' } },
  // JasonHandwriting1 — SIL Open Font License 1.1
  { family: 'Qingsong Shouxie Ti Yi', importName: 'QingsongShouxieTiYi', aliasZh: ['轻松手写体一', '轻松手写体'],
    files: { 400: '/fonts/qingsong-shouxieti-yi/QingsongShouxietiYi-Regular.woff2' } },
  // JasonHandwriting3p — SIL Open Font License 1.1
  { family: 'Qingsong Shouxie Ti San P', importName: 'QingsongShouxieTiSanP', aliasZh: ['轻松手写体三', '轻松手写体'],
    files: { 400: '/fonts/qingsong-shouxieti-san-p/QingsongShouxietiSanP-Regular.woff2' } },
  // The actual family is shown in the picker. Pre-existing names are lookup
  // and CSS aliases only. See assets/fonts/LICENSES.md for source and mapping.
  { family: 'ZCOOL QingKe HuangYou', importName: 'ZCOOLQingKeHuangYou', aliasZh: ['站酷庆科黄油体'],
    legacyFamilies: ['Pangmen Zhengdao Biaoti Ti', 'PangmenZhengdaoBiaotiTi', '庞门正道标题体', '庞门正道', 'PangMenZhengDao'],
    files: { 400: '/fonts/zcoolqingkehuangyou/ZCOOLQingKeHuangYou-Regular.woff2' } },
  { family: 'Ma Shan Zheng', importName: 'MaShanZheng', aliasZh: ['马善政毛笔楷书'],
    legacyFamilies: ['Pangmen Zhengdao Qingsong Ti', 'PangmenZhengdaoQingsongTi', '庞门正道轻松体'],
    files: { 400: '/fonts/mashanzheng/MaShanZheng-Regular.woff2' } },
  { family: 'ZCOOL XiaoWei', importName: 'ZCOOLXiaoWei', aliasZh: ['站酷小薇体'],
    legacyFamilies: ['Huxiaobo Nanshen Ti', 'HuxiaoboNanshenTi', '胡晓波男神体', 'HuXiaoBo-NanShen'],
    files: { 400: '/fonts/zcoolxiaowei/ZCOOLXiaoWei-Regular.woff2' } },
  { family: 'ZCOOL KuaiLe', importName: 'ZCOOLKuaiLe', aliasZh: ['站酷快乐体'],
    legacyFamilies: ['Huxiaobo Saobao Ti', 'HuxiaoboSaobaoTi', '胡晓波骚包体', 'HuXiaoBao-SaoBao'],
    files: { 400: '/fonts/zcoolkuaile/ZCOOLKuaiLe-Regular.woff2' } },
  { family: 'Zhi Mang Xing', importName: 'ZhiMangXing', aliasZh: ['志莽行书'],
    legacyFamilies: ['Huxiaobo Zhenshuai Ti', 'HuxiaoboZhenshuaiTi', '胡晓波真帅体', 'HuXiaoBo-ZhenShuai'],
    files: { 400: '/fonts/zhimangxing/ZhiMangXing-Regular.woff2' } },
  // DouyinSans — SIL Open Font License 1.1. Map both weights to Bold.
  { family: 'Douyin Meihao Ti', importName: 'DouyinMeihaoTi', aliasZh: ['抖音美好体'],
    files: { 400: '/fonts/douyin-meihaoti/DouyinMeihaoti-Bold.woff2',
             700: '/fonts/douyin-meihaoti/DouyinMeihaoti-Bold.woff2' } },
];

/** family / importName / Chinese alias → entry (normalized matching). */
export function findLocalFont(name: string): LocalCjkFont | undefined {
  const key = normalizeFontKey(name);
  if (!key) return undefined;
  return LOCAL_CJK_FONTS.find(
    (f) =>
      normalizeFontKey(f.family) === key ||
      normalizeFontKey(f.importName) === key ||
      f.aliasZh.some((a) => normalizeFontKey(a) === key) ||
      f.legacyFamilies?.some((a) => normalizeFontKey(a) === key),
  );
}

const hasDom = (): boolean => typeof FontFace !== 'undefined' && typeof document !== 'undefined';

// family → FontFace instance registered in document.fonts (single instance, preventing repeated registration).
const registeredFaces = new Map<string, FontFace[]>();

function facesOf(font: LocalCjkFont): FontFace[] {
  let faces = registeredFaces.get(font.family);
  if (!faces) {
    // A saved template can use a raw CSS family string without going
    // through findLocalFont. Prefer an installed original for such projects.
    const legacy = font.legacyFamilies ?? [];
    const local = legacy.map((name) => `local("${name}"), `).join('');
    faces = [font.family, ...legacy].flatMap((family) =>
      Object.entries(font.files ?? {}).map(([weight, url]) =>
        new FontFace(family, `${family === font.family ? '' : local}url(${url}) format('woff2')`, {
          weight,
          style: 'normal',
          display: 'swap',
        }),
      ),
    );
    for (const face of faces) document.fonts.add(face);
    registeredFaces.set(font.family, faces);
  }
  return faces;
}

const stylesheetPromises = new Map<string, Promise<void>>();

function registerStylesheet(font: LocalCjkFont): Promise<void> {
  if (!font.stylesheet) return Promise.resolve();
  const cached = stylesheetPromises.get(font.family);
  if (cached) return cached;
  const promise = new Promise<void>((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = font.stylesheet!;
    link.dataset.localFontFamily = font.family;
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => {
      link.remove();
      reject(new Error(`font stylesheet failed: ${font.family}`));
    }, { once: true });
    document.head.append(link);
  });
  stylesheetPromises.set(font.family, promise);
  void promise.catch(() => { stylesheetPromises.delete(font.family); });
  return promise;
}

async function loadFaces(font: LocalCjkFont): Promise<void> {
  if (!font.stylesheet) {
    await Promise.all(facesOf(font).map((face) => face.load()));
    return;
  }
  await registerStylesheet(font);
  const faces: FontFace[] = [];
  document.fonts.forEach((face) => {
    if (face.family === font.family) faces.push(face);
  });
  if (faces.length === 0) throw new Error(`font stylesheet registered no faces: ${font.family}`);
  await Promise.all(faces.map((face) => face.load()));
}

/**
 * Register all local fonts (unloaded FontFace, the browser pulls bytes on demand). Idempotent.
 * Called by googleFonts.loadProjectFonts() → The preview and headless rendering take effect in the same path.
 */
export function registerLocalFonts(): void {
  if (!hasDom()) return;
  for (const font of LOCAL_CJK_FONTS) {
    if (font.stylesheet) void registerStylesheet(font).catch(() => undefined);
    else facesOf(font);
  }
}

// family → Explicit loading in progress/completed (Promise cache, idempotent).
const loadPromises = new Map<string, Promise<void>>();

/**
 * Explicitly load a local font (accept family/importName/Chinese alias).
 * Resolve after loading all weights; non-local fonts or no DOM environment resolve directly.
 * Failures are removed from the cache for retry and thrown to the caller.
 */
export function ensureLocalFont(family: string): Promise<void> {
  const font = findLocalFont(family);
  if (!font) return Promise.resolve();
  const cached = loadPromises.get(font.family);
  if (cached) return cached;
  const promise = hasDom()
    ? loadFaces(font).catch((err: unknown) => {
        loadPromises.delete(font.family);
        throw err instanceof Error ? err : new Error(`font load failed: ${font.family}`);
      })
    : Promise.resolve();
  loadPromises.set(font.family, promise);
  return promise;
}
