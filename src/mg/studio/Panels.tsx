import { Img } from 'remotion';
import { center, column, fill, fit, ink, row, unit, type Scene } from './scene';

export function Photo({
  src,
  round = false,
  opacity = 1,
}: {
  src: string;
  round?: boolean;
  opacity?: number;
}) {
  if (!/^(?:blob:|data:image\/|https?:\/\/|\/(?!\/))/.test(src)) return null;
  return (
    <Img
      src={src}
      onError={() => {}}
      style={{
        ...fill,
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        borderRadius: round ? '50%' : 0,
        opacity,
      }}
    />
  );
}

export function LowerThird({ s }: { s: Scene }) {
  const { one, get, n, accent, font, bodyFont, frame, ease } = s;
  const name = s.combine('firstName', 'lastName') || get('nameText', 'mainText', 'titleText');
  const job = get('role', 'roleText', 'subtitleText', 'subText') || (get('nameText') ? get('titleText') : '');
  const stripe = one(54, 176),
    banner = one(49, 50, 55, 153, 196),
    plain = one(47, 190);
  const paper =
    get('paperColor', 'cardColor', 'stripColor', 'panelColor', 'bgColor', 'backgroundColor') ||
    (stripe ? 'transparent' : '#fff');
  const fg = get('textColor', 'nameColor', 'inkColor', 'mainColor') || (stripe ? 'white' : ink(paper));
  const rise = ease(0, 16);
  const mark = get('blueBallColor', 'color1', 'photoBgColor') || accent;
  const w = banner ? 1720 : Math.min(1490, Math.max(640, name.length * 54 + 240, job.length * 31 + 220));
  const x = one(190) ? (1920 - w) / 2 : 126;
  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: one(50, 55, 153, 196) ? 130 : undefined,
        bottom: one(50, 55, 153, 196) ? undefined : one(190) ? 370 : 128 - n('yOffset', 0),
        width: w,
        opacity: rise,
        transform:
          'translateX(' +
          (1 - rise) * -160 +
          'px) rotate(' +
          (one(47) ? Math.sin(Math.floor(frame / n('jitterSpeed', 8))) * 0.9 : 0) +
          'deg)',
      }}
    >
      {get('introText') && (
        <div style={{ fontSize: 33, color: '#fff', textShadow: '1px 1px 5px #222', marginBottom: 14 }}>
          {get('introText')}
        </div>
      )}
      <div
        style={{
          ...row,
          background: paper,
          color: fg,
          padding: one(53) ? '26px 56px' : '34px 56px',
          borderRadius: one(53) ? 180 : one(155) ? 24 : 0,
          boxShadow: stripe ? undefined : '0 12px 50px #0002',
          border: get('borderColor') ? '4px solid ' + get('borderColor') : undefined,
          borderLeft: stripe || one(48, 52) ? '17px solid ' + mark : undefined,
          borderRight: one(176) ? '5px solid ' + get('color2') : undefined,
          clipPath: 'inset(0 ' + 100 * (1 - rise) + '% 0 -100px)',
        }}
      >
        {one(50, 51, 53, 55, 153) && (
          <div
            style={{
              ...center,
              position: 'relative',
              width: 145,
              height: 145,
              borderRadius: one(55) ? 6 : '50%',
              background: one(55) ? accent : mark,
              boxShadow: one(153) ? '18px 0 ' + get('redBallColor') : undefined,
              color: ink(mark),
              fontSize: 65,
              fontWeight: 800,
            }}
          >
            {name.charAt(0)}
            <Photo src={get('logoUrl')} round />
          </div>
        )}
        <div style={{ ...column, flex: 1, opacity: ease(4, 12), fontFamily: font }}>
          <b
            style={{
              fontSize: fit(name, n('fontSize', banner ? 108 : 84), w - 210),
              letterSpacing: '-.035em',
            }}
          >
            {one(153) ? name.slice(0, Math.ceil(name.length * ease(8, 30))) : name}
          </b>
          <span
            style={{
              fontSize: fit(job, 39, w - 184),
              fontFamily: bodyFont,
              color: get('subColor', 'subtitleColor', 'color3') || undefined,
              marginTop: 5,
            }}
          >
            {job} {get('handleText')}
          </span>
        </div>
        {!plain && !stripe && (
          <div style={{ background: get('lineColor', 'color2') || mark, width: 7, height: 100 * ease(7) }} />
        )}
      </div>
    </div>
  );
}

export function Quote({ s }: { s: Scene }) {
  const { get, n, one, ease, frame, bodyFont, accent } = s;
  const tweet = one(61);
  const message = get('tweetText', 'quoteText') || s.title;
  const bg =
    (tweet && get('theme') === 'dark'
      ? '#142235'
      : get('cardBackgroundColor', 'cardColor', 'cardBgColor', 'bgColor')) ||
    (tweet && get('theme') === 'dark' ? '#15202b' : '#fff');
  const fg = get('textColor') || ink(bg);
  const compact = one(57, 61, 165, 185);
  const width = compact ? 910 : 1570;
  const words = message.split(/\s+/);
  const delay = n('wordDelay', n('wordSpeed', 2));
  const span = Math.min(95, Math.max(5, delay < 1 ? delay * 30 * words.length : delay * words.length));
  return (
    <div
      style={{
        ...fill,
        ...center,
        alignItems: one(57) ? 'flex-end' : one(185) ? 'flex-start' : 'center',
        padding: 120,
      }}
    >
      <div
        style={{
          ...column,
          ...s.entrance(0, 130, n('slideInDuration', 17)),
          background: one(165) ? 'transparent' : bg,
          color: get('quoteColor', 'primaryColor') || fg,
          width,
          textAlign: compact ? 'left' : 'center',
          padding: '84px 87px',
          gap: 34,
          boxSizing: 'border-box',
          overflow: 'hidden',
          borderRadius: n('cardBorderRadius', one(59) ? 0 : 42),
          outline: one(60) ? '4px solid ' + accent : undefined,
          border: one(59)
            ? '8px solid ' + (get('borderColor') || 'black')
            : get('borderColor')
              ? '4px solid ' + get('borderColor')
              : undefined,
          boxShadow: one(165) ? undefined : '0 14px 63px ' + (get('glowColor', 'shadowColor') || '#0003'),
          opacity: ease(0, 16) * n('cardOpacity', 1),
        }}
      >
        {one(59) && (
          <div style={{ background: get('headerColor'), fontSize: 40, padding: 18 }}>{get('tickerText')}</div>
        )}
        {get('authorName') && (
          <div style={{ ...row, fontFamily: bodyFont }}>
            <div
              style={{
                ...center,
                position: 'relative',
                height: 89,
                width: 89,
                background: accent,
                color: ink(accent),
                fontSize: 49,
                borderRadius: '50%',
              }}
            >
              {get('authorName')[0]}
              <Photo src={get('avatarUrl')} round />
            </div>
            <div>
              <b style={{ fontSize: 34 }}>
                {get('authorName')} {s.p.isVerified ? '✓' : ''}
              </b>
              <div style={{ fontSize: 27, opacity: 0.67 }}>{get('handle', 'authorRole')}</div>
            </div>
          </div>
        )}
        <div
          style={{
            fontWeight: one(60) ? 650 : 500,
            fontSize: Math.min(
              n('fontSize', compact ? 54 : 88) * (one(58) ? 3.4 : 1),
              Math.sqrt(((width - 175) * 590) / Math.max(1, message.length)),
            ),
            lineHeight: 1.21,
            letterSpacing: '-.012em',
          }}
        >
          {words.map((word, i) => (
            <span key={i} style={{ opacity: 0.06 + 0.94 * ease(4 + (span * i) / words.length, 6) }}>
              {word}{' '}
            </span>
          ))}
        </div>
        {tweet && (
          <>
            {get('mediaUrl') && (
              <div style={{ position: 'relative', height: 210, overflow: 'hidden', borderRadius: 24 }}>
                <Photo src={get('mediaUrl')} />
              </div>
            )}
            <span style={{ fontSize: 24, opacity: 0.64 }}>
              {get('dateText')} · {get('viewCount')} views
            </span>
            <div
              style={{
                ...row,
                justifyContent: 'space-between',
                borderTop: '1px solid #8887',
                paddingTop: 20,
                fontSize: 28,
              }}
            >
              {['reply', 'retweet', 'like', 'bookmark'].map((x, i) => (
                <span key={x}>
                  {['↩', '↻', '♡', '⌑'][i]} {get(x + 'Count')}
                </span>
              ))}
            </div>
          </>
        )}
        {one(165) && (
          <div style={{ fontSize: 125, textAlign: 'right', lineHeight: 0.5, opacity: unit(frame / 14) }}>
            ”
          </div>
        )}
      </div>
    </div>
  );
}
