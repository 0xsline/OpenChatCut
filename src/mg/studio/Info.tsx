import { center, column, fill, fit, ink, row, unit, type Scene } from './scene';

export function Info({ s }: { s: Scene }) {
  const { get, n, one, frame, ease, entrance, accent, color, bodyFont, title, sub } = s;
  const specs = one(38, 137),
    tips = one(37, 43),
    poll = one(64);
  const panel = get('cardBgColor', 'panelColor', 'cardColor') || (specs ? '#131416' : '#fff');
  const fg = get('textColor', 'titleColor') || ink(panel);
  const edge = get('borderColor') || '#19191e';
  const header = get('topBannerColor', 'topBarColor', 'headerColor', 'sourceColor') || accent;
  const progress = ease(3, 42);
  const rows = s.list(
    (i) => get('tip' + i, 'item' + i + 'Text', 'spec' + i, 'opt' + i + 'Label', 'label' + i),
    11,
  );
  if (one(45))
    return (
      <div style={{ ...fill, ...center, color, gap: 36, padding: 130 }}>
        <div style={{ width: '100%', height: 8, background: '#9997' }}>
          <div style={{ width: progress * 100 + '%', height: '100%', background: color }} />
        </div>
        <div
          style={{
            ...row,
            width: '100%',
            justifyContent: 'space-between',
            fontSize: 42,
            whiteSpace: 'pre-line',
          }}
        >
          {rows.map((x, i) => (
            <div key={i} style={entrance(i * 11)}>
              {x}
            </div>
          ))}
        </div>
      </div>
    );
  if (one(36))
    return (
      <div
        style={{
          position: 'absolute',
          top: Math.min(n('listY', 270), 1040 - 1.2 * n('fontSize', 72) - 2 * n('rowSpacing', 105)),
          left: n('listX', 170),
          color,
          fontSize: n('fontSize', 72),
          ...column,
          gap: Math.max(0, n('rowSpacing', 122) - n('fontSize', 72) * 1.18),
        }}
      >
        {rows.map((x, i) => (
          <div key={i} style={{ ...row, ...entrance(i * 9) }}>
            <b
              style={{
                ...center,
                width: 75,
                height: 75,
                border: '4px solid ' + (get('boxBorderColor') || color),
                color: accent,
              }}
            >
              {frame >= i * 9 + 10 ? '✓' : ''}
            </b>
            {x}
          </div>
        ))}
      </div>
    );
  if (one(41))
    return (
      <div style={{ ...fill, ...center, color, gap: 70 }}>
        <strong style={{ fontSize: 76 }}>{title}</strong>
        <div style={row}>
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              style={{
                ...center,
                ...entrance(i * 7, 94),
                width: 385,
                height: 450,
                borderRadius: 46,
                background: panel,
                boxShadow: '0 20px 62px #16294a18',
                fontSize: 38,
                gap: 26,
                color: ink(panel),
              }}
            >
              <span>{get('card' + i + 'Label')}</span>
              <b style={{ fontSize: 77, color: accent }}>{get('card' + i + 'Amount')}</b>
            </div>
          ))}
        </div>
      </div>
    );
  if (one(134))
    return (
      <div
        style={{
          ...fill,
          ...column,
          inset: '8%',
          color: get('titleColor') || color,
          borderLeft: one(134) ? '7px dotted ' + get('dotColor') : undefined,
          paddingLeft: 14,
        }}
      >
        {[0, 1, 2, 3, 4].map((r) => (
          <div
            key={r}
            style={{
              display: 'grid',
              gridTemplateColumns: '1.6fr repeat(5,1fr)',
              alignItems: 'center',
              gap: 23,
              padding: '41px 0',
              borderBottom: r === 0 ? '5px solid ' + accent : '1px solid #8887',
              ...entrance(r * 5, 25),
            }}
          >
            {[1, 2, 3, 4, 5, 6].map((c) => (
              <div style={{ fontSize: 31, fontWeight: c === 1 ? 750 : 400 }} key={c}>
                {r ? (
                  c === 1 ? (
                    <>
                      {get('r' + r + '_b')}
                      <br />
                      {get('r' + r + '_m')}
                    </>
                  ) : (
                    get('r' + r + '_' + c)
                  )
                ) : (
                  get('h' + c)
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
    );
  if (one(136))
    return (
      <div
        style={{
          ...column,
          ...entrance(),
          width: 615,
          height: '100%',
          background: get('bgColor') || panel,
          color: get('textColor') || ink(get('bgColor') || panel),
          padding: 65,
          boxSizing: 'border-box',
        }}
      >
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            style={{
              ...row,
              ...entrance(i * 5),
              justifyContent: 'space-between',
              borderBottom: '2px solid ' + get('dividerColor'),
              fontSize: 50,
              padding: '26px 0',
            }}
          >
            {get('l' + i + 'Label')}
            <b>{get('l' + i + 'Value')}</b>
          </div>
        ))}
      </div>
    );
  const score = one(42),
    timer = one(90);
  const bar = one(39, 40);
  const label = get('marqueeText', 'tickerText', 'topLabel', 'headerText');
  const maxVotes = Math.max(...rows.map((_, i) => n('opt' + (i + 1) + 'Value', 0)));
  const heading =
    score || timer || one(46, 44)
      ? ''
      : s.combine('headlineLine1', 'headlineLine2', 'headlineLine3') || title;
  return (
    <div
      style={{
        ...fill,
        ...center,
        justifyContent: one(35, 39, 40, 86) ? 'flex-start' : 'center',
        padding: specs || tips ? 0 : 105,
        alignItems: specs || poll ? 'flex-start' : tips ? 'flex-end' : 'center',
      }}
    >
      <div
        style={{
          ...column,
          ...entrance(0, 65),
          width: tips ? 830 : specs ? 729 : timer ? 995 : 1500,
          boxSizing: 'border-box',
          height: tips || specs ? '100%' : undefined,
          background: poll ? '#12141a' : timer ? get('bgColor') || panel : panel,
          color: poll ? 'white' : fg,
          border: poll || tips || specs ? undefined : '6px solid ' + edge,
          ...(one(35) ? { borderTop: '46px solid ' + header } : {}),
          boxShadow: one(44)
            ? '16px 16px white,22px 22px black,35px 35px white,42px 42px ' + (get('shadowColor') || 'black')
            : '19px 21px 0 ' + (get('shadowColor') || '#10101841'),
          overflow: 'hidden',
          textAlign: specs || poll || bar || one(46, 177) ? 'left' : 'center',
        }}
      >
        {label && (
          <div
            style={{
              fontSize: 37,
              background: header,
              color: get('headerTextColor', 'tickerColor') || ink(header),
              borderBottom: '5px solid ' + edge,
              padding: 19,
              fontWeight: 700,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
            }}
          >
            {get('tickerText', 'marqueeText') ? (
              <div style={{ transform: 'translateX(' + -frame * 5 + 'px)' }}>
                {(label + '     ✦     ').repeat(12)}
              </div>
            ) : (
              label
            )}
          </div>
        )}
        <div
          style={{
            ...column,
            padding: '62px 75px',
            gap: 22,
            transform: 'translateX(' + n('textOffsetX', 0) + 'px)',
          }}
        >
          {poll && (
            <span style={{ fontSize: 32, color: get('badgeColor') }}>
              {get('sourceName')} · {get('sourceTime')}
            </span>
          )}
          {get('brandText', 'sourceName') && !poll && (
            <b
              style={{
                color: get('brandColor', 'highlightColor', 'sourceColor') || accent,
                fontSize: 41,
                fontFamily: get('sourceFont') || bodyFont,
                borderBottom: one(177) ? '5px solid ' + get('sourceColor') : undefined,
              }}
            >
              {get('brandText', 'sourceName')}
            </b>
          )}
          {one(97) && <span style={{ color: get('iconColor'), fontSize: 68 }}>⌖</span>}
          {heading && (
            <strong
              style={{
                color: get('neonColor', 'primaryColor') || (specs ? accent : undefined),
                fontSize: fit(heading, specs ? 63 : 84, tips ? 670 : 1300),
                lineHeight: 1.1,
              }}
            >
              {heading}
            </strong>
          )}
          {sub && <div style={{ fontSize: 39, color: get('subtitleColor') || undefined }}>{sub}</div>}
          {score && (
            <div style={{ ...row, justifyContent: 'space-around', fontSize: 53 }}>
              {['home', 'away'].map((k) => (
                <div key={k}>
                  <div style={{ fontSize: 158 }}>{get(k + 'Score')}</div>
                  {get(k + 'Label')}
                </div>
              ))}
            </div>
          )}
          {one(44) && <strong style={{ fontSize: 190 }}>{get('mainValue')}</strong>}
          {timer && (
            <b style={{ fontSize: 264 }}>
              {Math.round(
                n('startNumber', 10) + (n('endNumber', 0) - n('startNumber', 10)) * unit(frame / 80),
              )}
            </b>
          )}
          {bar && (
            <div style={{ height: 74, border: '5px solid ' + edge, padding: 8 }}>
              <div
                style={{
                  width: progress * n('targetProgress', 90) + '%',
                  height: '100%',
                  background: get('progressColor') || accent,
                  boxShadow: '0 0 10px ' + accent,
                }}
              />
            </div>
          )}
          {rows.map((r, i) => {
            const votes = n('opt' + (i + 1) + 'Value', 0);
            return (
              <div
                key={i}
                style={{
                  ...entrance(i * (one(137) ? 14 : 4), 32),
                  position: 'relative',
                  color: get('tip' + (i + 1) + 'Color') || undefined,
                  borderLeft: one(137) ? '7px dotted ' + get('dotColor') : undefined,
                  paddingLeft: one(137) ? 24 : 0,
                  fontSize: specs ? 31 : poll ? 38 : 52,
                  fontFamily: bodyFont,
                }}
              >
                {poll && (
                  <div
                    style={{
                      ...fill,
                      background: get(votes === maxVotes ? 'barColorWinner' : 'barColorOthers'),
                      width: unit(votes / 100) * progress * 100 + '%',
                      opacity: 0.6,
                    }}
                  />
                )}
                <span style={{ position: 'relative' }}>
                  {one(46) ? i + 1 + '. ' : ''}
                  {r} {poll ? votes + '%' : ''}
                </span>
              </div>
            );
          })}
          <span
            style={{
              color: get('bylineColor') || undefined,
              fontSize: 30,
              fontFamily: get('bylineFont') || bodyFont,
            }}
          >
            {get('votesText', 'priceText', 'bylineText')}
          </span>
        </div>
      </div>
    </div>
  );
}
