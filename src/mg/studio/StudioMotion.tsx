import { Charts } from './Charts';
import { Info } from './Info';
import { LowerThird, Photo, Quote } from './Panels';
import { Showcase } from './Showcase';
import { Gallery, Points } from './Story';
import { Titles } from './Titles';
import { fill, scene, type MotionInput, type Scene } from './scene';

function Content({ s }: { s: Scene }) {
  const { v, one } = s;
  if (v <= 34 || one(112, 113, 127, 138, 139, 142, 147, 156, 164, 169, 172, 182, 188, 192, 194, 201))
    return <Charts s={s} />;
  if ((v >= 35 && v <= 46) || one(64, 82, 86, 90, 97, 134, 136, 137, 177)) return <Info s={s} />;
  if ((v >= 47 && v <= 55) || one(153, 155, 176, 190, 196)) return <LowerThird s={s} />;
  if ((v >= 57 && v <= 61) || one(165, 185)) return <Quote s={s} />;
  if ((v >= 66 && v <= 72) || one(63, 77, 95, 119, 144, 167, 168, 178, 179, 186)) return <Points s={s} />;
  if (one(56, 92, 124, 126, 128, 129, 146, 148, 149, 171, 173, 174, 198, 200, 202, 203, 205, 208))
    return <Gallery s={s} />;
  if (one(109, 111, 114, 115, 116, 117, 118, 123, 140, 141, 181, 193, 195, 210)) return <Showcase s={s} />;
  return <Titles s={s} />;
}

// All coordinates are in composition pixels. The editor and exporter both fit
// the complete clip to its destination, including portrait and nested sequences.
export function StudioMotion(input: MotionInput) {
  const s = scene(input);
  const { v, get, one, clear, bg, font, color, frame, accent, second } = s;
  const overlay =
    s.p.transparentBackground !== undefined
      ? clear
      : (v >= 47 && v <= 55) ||
        (v >= 35 && v <= 40) ||
        one(
          33,
          42,
          43,
          44,
          46,
          57,
          58,
          59,
          61,
          64,
          78,
          79,
          80,
          82,
          83,
          84,
          85,
          86,
          90,
          92,
          96,
          97,
          98,
          100,
          104,
          105,
          106,
          107,
          132,
          135,
          136,
          137,
          151,
          152,
          153,
          154,
          155,
          162,
          163,
          165,
          176,
          185,
          190,
          196,
          197,
          206,
          207,
          208,
          209,
        );
  const end = get('bgEnd', 'bgGradientEnd', 'gradientMid');
  const soft =
    (v >= 125 && v <= 130) ||
    (v >= 145 && v <= 150) ||
    (v >= 157 && v <= 161) ||
    (v >= 170 && v <= 175) ||
    (v >= 199 && v <= 204) ||
    one(94, 99, 101, 123, 144, 166, 167, 169, 192, 193);
  const glow =
    get(
      'bloomColor',
      'washColor1',
      'blobColor',
      'blobColor1',
      'washPink',
      'bgGlowColor',
      'bgAccent1',
      'glowColorMain',
    ) || accent;
  const highlight = get('washColor2', 'blobColor2', 'washBlue', 'bgAccent2', 'glowColorSoft') || second;
  const base = bg;
  const stops = [
    base,
    get('paperColor'),
    get('bgColorCenter', 'gradientColor1', 'washPeach'),
    get('bgAmber'),
    get('bgOrange'),
    get('bgGray'),
    get('bgPurple'),
    get('bgTeal'),
    get('gradientColor2'),
    end,
  ].filter(Boolean);
  const gradient = stops.length > 1 ? 'linear-gradient(118deg,' + stops.join(',') + ')' : base;
  return (
    <div
      style={{
        ...fill,
        overflow: 'hidden',
        background: overlay ? 'transparent' : gradient,
        color,
        fontFamily: font,
        lineHeight: 1.18,
        overflowWrap: 'anywhere',
        isolation: 'isolate',
      }}
    >
      {!overlay && soft && (
        <div
          style={{
            ...fill,
            opacity: 0.63,
            background:
              'radial-gradient(ellipse at ' +
              (73 + Math.sin(frame / 26) * 9) +
              '% 37%, ' +
              glow +
              ', transparent 52%), radial-gradient(at 40% 76%, ' +
              highlight +
              ', transparent 57%)',
          }}
        />
      )}
      {!overlay && get('blobColor3', 'washColor3', 'washFlower') && (
        <div
          style={{
            ...fill,
            opacity: 0.5,
            background:
              'radial-gradient(at 15% 20%,' +
              get('blobColor3', 'washColor3', 'washFlower') +
              ',transparent 54%)',
          }}
        />
      )}
      {!overlay && one(63) && (
        <div
          style={{
            ...fill,
            background:
              'repeating-linear-gradient(0deg,transparent 0 140px,#69758a22 140px ' +
              (140 + s.n('ruleWidth', 4)) +
              'px)',
            borderLeft: s.n('marginWidth', 5) + 'px solid ' + accent,
            left: 90,
          }}
        />
      )}
      {one(113, 122) && (
        <svg viewBox="0 0 1920 1080" style={{ ...fill, opacity: 0.32 }}>
          <path d="M0 835Q450 555 960 840 T1920 720V1080H0Z" fill={get('waveColor')} />
        </svg>
      )}
      {one(156) && (
        <div
          style={{
            ...fill,
            opacity: s.n('noiseIntensity', 0.08),
            background: 'radial-gradient(#1b1d23 1px, transparent 2px) 0 0 / 5px 5px',
          }}
        />
      )}
      {!clear && <Photo src={get('bgImage', 'backgroundImage')} opacity={0.6} />}
      <Content s={s} />
    </div>
  );
}
