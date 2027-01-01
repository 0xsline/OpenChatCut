import { TitleCard } from './TitleCard';
import { useId } from 'react';
import { Photo } from './Panels';
import { center, column, fill, fit, ink, row, unit, type Scene } from './scene';

function Ribbon({ s }: { s: Scene }) {
  const { get, ease, frame, color, title, sub } = s;
  const gradient = useId();
  const text = get('bodyText') || title + '     ✦     ' + sub;
  if (s.one(166)) {
    const stroke = get('ribbonColorMid') || s.accent;
    return (
      <div style={{ ...fill, ...center }}>
        <svg style={fill} viewBox="0 0 1920 1080">
          <defs>
            <linearGradient id={gradient}>
              <stop stopColor={get('ribbonColorStart') || stroke} />
              <stop offset="50%" stopColor={stroke} />
              <stop offset="100%" stopColor={get('ribbonColorEnd') || stroke} />
            </linearGradient>
          </defs>
          <path
            d="M-40 520 Q375 -198 660 541 T1210 707 T2010 246"
            fill="none"
            stroke={'url(#' + gradient + ')'}
            strokeWidth="175"
            strokeLinecap="round"
            pathLength="1"
            strokeDasharray={ease(0, 45) + ' 2'}
          />
        </svg>
        <b style={{ zIndex: 1, fontSize: fit(text, 108), textShadow: '0 8px 32px #0007' }}>{text}</b>
      </div>
    );
  }
  return (
    <div style={{ ...fill, ...center }}>
      {[1, -1].map((x) => (
        <div
          key={x}
          style={{
            whiteSpace: 'pre',
            fontSize: 92,
            fontWeight: 900,
            color,
            borderBottom: '2px solid',
            padding: 19,
            transform: 'translateX(' + x * frame * 7 + 'px)',
          }}
        >
          {('    ' + text + '    ✦').repeat(8)}
        </div>
      ))}
    </div>
  );
}
function Search({ s }: { s: Scene }) {
  const { get, ease, accent, color, one, title } = s;
  const copy = get('searchText', 'promptText') || title;
  const card = get('cardColor') || '#fff';
  return (
    <div style={{ ...fill, ...center, gap: 48, ...s.entrance() }}>
      {one(62) ? (
        <div
          style={{
            width: 1350,
            height: 742,
            position: 'relative',
            background: '#fff',
            borderRadius: 28,
            padding: 48,
            boxShadow: '0 28px 65px rgba(0,0,0,' + s.n('cardShadowOpacity', 0.32) + ')',
          }}
        >
          <div style={{ ...row, height: 56, gap: 14 }}>
            {[get('dotColor') || accent, s.second, '#87bf98'].map((shade, i) => (
              <span key={i} style={{ width: 24, height: 24, borderRadius: '50%', background: shade }} />
            ))}
          </div>
          <div
            style={{
              ...center,
              background: '#edf0f7',
              height: 578,
              position: 'relative',
              fontSize: 135,
              color: '#617495',
            }}
          >
            {get('screenshotImage') ? (
              <Photo src={get('screenshotImage')} />
            ) : (
              <div style={{ ...column, gap: 28, width: '88%', textAlign: 'left' }}>
                <b style={{ fontSize: 51 }}>Weekly activity</b>
                <div style={{ ...row, alignItems: 'end', height: 310 }}>
                  {[36, 53, 42, 75, 60, 89, 95].map((h, i) => (
                    <div
                      key={i}
                      style={{
                        flex: 1,
                        height: h * s.ease(i * 3 + 4, 26) + '%',
                        background: i === 6 ? '#25557a' : '#93b6d8',
                        borderRadius: '12px 12px 0 0',
                      }}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          <div
            style={{
              fontSize: 112,
              fontWeight: 800,
              color: get('highlightColor') || color,
              letterSpacing: -6,
            }}
          >
            {one(65) ? 'Search' : get('highlightWord')}
          </div>
          <div
            style={{
              ...row,
              width: 1368,
              padding: '39px 62px',
              borderRadius: 70,
              border: '3px solid #9996',
              boxShadow: '0 14px 40px #0002',
              background: String(s.p.showCardBackground) === 'false' ? 'transparent' : card,
              color: ink(card),
              fontSize: fit(copy, 58, 1170),
            }}
          >
            <span style={{ color: accent, fontSize: 65 }}>⌕</span>
            {copy.slice(0, Math.ceil(copy.length * ease(4, 55)))}
            <span style={{ opacity: s.frame % 26 < 13 ? 1 : 0 }}>│</span>
          </div>
          {one(110) && (
            <div style={row}>
              {s
                .list((i) => get('segment' + i))
                .map((x, i) => (
                  <div
                    key={i}
                    style={{
                      ...s.entrance(8 * i + 5),
                      fontSize: 38,
                      padding: 30,
                      border: '2px solid',
                      borderRadius: 18,
                    }}
                  >
                    {x}
                  </div>
                ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function Titles({ s }: { s: Scene }) {
  const { get, n, one, entrance, ease, accent, color, sub, bodyFont, frame } = s;
  if (one(62, 65, 110)) return <Search s={s} />;
  if (one(79, 166)) return <Ribbon s={s} />;
  if (one(104))
    return (
      <div style={{ ...fill, ...center }}>
        {[0, 1, 2, 3, 4].map((i) => {
          const a = (n('spread', 100) * (i / 4 - 0.5) * Math.PI) / 180;
          const r = n('arcRadius', 180);
          return (
            <b
              key={i}
              style={{
                position: 'absolute',
                fontSize: 109,
                color: get('fillColor'),
                WebkitTextStroke: n('strokeWidth', 8) + 'px ' + get('strokeColor'),
                paintOrder: 'stroke fill',
                transform:
                  'translate(' +
                  Math.sin(a) * r +
                  'px,' +
                  (r * (1 - Math.cos(a)) + n('bobAmplitude', 10) * Math.sin(frame / 8 + i)) +
                  'px) rotate(' +
                  a +
                  'rad) scale(' +
                  (s.p.introAnimation === false ? 1 : ease(i * 3)) +
                  ')',
              }}
            >
              {get('markText')}
            </b>
          );
        })}
      </div>
    );
  if (one(78)) {
    const words = s.list((i) => get('word' + i));
    const progress = (frame * words.length) / 90;
    return (
      <div
        style={{
          ...fill,
          ...center,
          fontSize: 115,
          textTransform: 'uppercase',
          fontWeight: 900,
          overflow: 'hidden',
        }}
      >
        {words.map((x, i) => (
          <div
            key={i}
            style={{
              position: 'absolute',
              opacity: unit(1.3 - Math.abs(progress - i - 0.5) * 1.6),
              transform: 'translateY(' + (i + 0.5 - progress) * 170 + 'px)',
            }}
          >
            {x}
          </div>
        ))}
      </div>
    );
  }
  if (one(91))
    return (
      <div style={{ ...fill, ...column, paddingLeft: 236, gap: 128 }}>
        {sub && (
          <div style={{ position: 'absolute', bottom: 80, left: 558, fontSize: 39, ...entrance(13) }}>
            {sub}
          </div>
        )}
        {[get('prevTitle'), get('mainTitle'), get('nextTitle')].map((x, i) => (
          <div
            key={i}
            style={{
              ...row,
              ...entrance(i * 5),
              fontSize: i === 1 ? fit(x, 109, 1210) : 59,
              opacity: i === 1 ? 1 : 0.52,
              transform: 'translateX(' + (i === 1 ? 140 * ease(5) : 0) + 'px)',
            }}
          >
            <span
              style={{
                ...center,
                width: 142,
                height: 142,
                background: i === 1 ? accent : get('trackColor'),
                borderRadius: '50%',
              }}
            >
              {get(['prevEmoji', 'emoji', 'nextEmoji'][i])}
            </span>
            {x}
          </div>
        ))}
      </div>
    );
  if (one(151, 154, 180, 206, 207)) {
    const lines = [
      get('line1Text', 'headlineText'),
      s.combine('line2PreText', 'line2Text', 'line2TextNormal', 'subtitleLine1'),
      get('line3Text', 'subtitleLine2'),
      get('line4aText'),
    ].filter(Boolean);
    const highlight = get('highlightedWords', 'line2TextHighlight', 'line4bText');
    return (
      <div
        style={{
          ...fill,
          ...column,
          justifyContent: one(154) ? 'flex-end' : 'center',
          background: one(154) ? 'linear-gradient(transparent 43%,' + get('gradientColor') + ')' : undefined,
          alignItems: one(206) ? 'flex-start' : 'center',
          padding: 110,
        }}
      >
        {lines.map((x, i) => (
          <div
            key={i}
            style={{
              ...entrance(n('wordDelay', 5) * i, 36, n('slideDuration', 16)),
              fontFamily: i ? bodyFont : s.font,
              fontWeight: one(154) ? 500 : 850,
              color: one(154) ? get('primaryColor') : color,
              fontSize: fit(x + highlight, one(206) ? 142 : 102, 1680),
              lineHeight: 1.28,
            }}
          >
            {one(151, 207) ? x.slice(0, Math.ceil(x.length * ease(i * 12, 24))) : x}{' '}
            {i === lines.length - 1 && (
              <span
                style={{
                  color: ink(get('highlightColor') || accent),
                  background: get('highlightColor') || accent,
                  opacity: ease(n('revealAt', 24), 7),
                }}
              >
                {highlight}
              </span>
            )}
          </div>
        ))}
      </div>
    );
  }
  return <TitleCard s={s} />;
}
