import { Photo } from './Panels';
import { center, column, fill, fit, ink, row, unit, type Scene } from './scene';

export function TitleCard({ s }: { s: Scene }) {
  const { get, n, one, entrance, ease, accent, second, color, title, sub, bodyFont, frame, clock } = s;
  const mind = s.v >= 157 && s.v <= 161;
  const badge = get(
    'chapterLabel',
    'gradeText',
    'textChapter',
    'chapterText',
    'badgeText',
    'labelPrefixText',
    'seriesTitle',
    'iconEmoji',
    'headerLabel1',
    'estdText',
  );
  const number = get('chapterNumber', 'numberText', 'sphereNumber', 'labelNumberText');
  const layered = one(76, 81, 89, 99);
  const black = one(83, 84, 85, 98, 209);
  const inline = one(80, 96, 100, 105, 106, 107, 120, 132, 135, 197);
  const showcase = one(130, 150, 175, 191, 204);
  const heading = one(162, 163, 209)
    ? [get('line1Text'), get('line2Text')].join('\n')
    : one(122)
      ? s.combine('line1Text', 'line2Highlight', 'line2NormalAfter')
      : one(73)
        ? [
            get('line1Text'),
            get('line2Text'),
            get('line2AccentText'),
            get('line3Text'),
            get('line4Text'),
          ].join('\n')
        : title;
  const line = heading || get('mainTitle', 'bodyText', 'titleLine1');
  const hasOverlay = get('cardColor', 'boxColor', 'subtitleBgColor');
  const paper = get('headerColor') || hasOverlay || (one(83, 100, 107) ? '#11121a' : 'transparent');
  const fg = mind
    ? '#fff'
    : get('headerTextColor', 'nameColor', 'titleColor', 'textColor', 'primaryColor') ||
      (hasOverlay ? ink(hasOverlay) : color);
  const crop = one(108) ? Math.ceil(line.length * ease(5, 45)) : line.length;
  const stutter = one(74) && frame % 23 < 3;
  const size = fit(
    line,
    n('fontSize', n('baseFontSize', inline ? 87 : mind ? 144 : one(81, 152, 163) ? 201 : 143)),
    inline ? 1210 : one(73) ? 960 : one(133) ? 850 : 1650,
  );
  const exit = n('exitDuration', 0);
  const narrow = one(73, 133);
  return (
    <div
      style={{
        ...fill,
        ...center,
        padding: 118,
        alignItems: one(132) ? 'flex-end' : narrow || mind || one(80, 197) ? 'flex-start' : 'center',
        justifyContent: mind || one(132, 154, 197) ? 'flex-end' : one(80, 105, 107) ? 'flex-start' : 'center',
        textAlign: narrow || mind ? 'left' : 'center',
        overflow: 'hidden',
      }}
    >
      {one(183, 184) && (
        <div
          style={{
            ...center,
            width: 130,
            height: 130,
            borderRadius: 26,
            marginBottom: 38,
            fontSize: 73,
            background: get('cardColor', 'badgeBgColor'),
            color: get('iconPrimaryColor', 'dotColor'),
            border: '4px solid ' + get('iconStrokeColor'),
            boxShadow: '0 10px 24px ' + get('iconSecondaryColor'),
            ...entrance(),
          }}
        >
          {one(183) ? '•' : '▣'}
        </div>
      )}
      {one(73) && (
        <div
          style={{
            position: 'absolute',
            inset: '85px 90px 85px auto',
            width: 700,
            background: '#16171b22',
            borderRadius: 56,
            border: '3px solid #7776',
          }}
        />
      )}
      {(mind || one(133)) && (
        <div
          style={{
            position: 'absolute',
            right: 200,
            top: -95,
            fontSize: 1080,
            fontWeight: 900,
            lineHeight: 1,
            opacity: mind ? 0.8 : 1,
            background: one(133) ? accent : undefined,
            padding: one(133) ? '0 64px' : undefined,
            borderRadius: 24,
            color: get('numColor', 'primaryColor') || accent,
            WebkitTextStroke: one(133) ? '5px ' + accent : undefined,
            textShadow: '0 0 170px ' + second,
            ...{ transform: 'translateY(' + (1 - ease(0, 41)) * 245 + 'px)' },
          }}
        >
          {number}
        </div>
      )}
      {one(76, 89) && (
        <div
          style={{
            ...row,
            position: 'absolute',
            left: 95,
            right: 95,
            top: 70,
            justifyContent: 'space-between',
            fontSize: 34,
            color: get('primaryColor') || color,
          }}
        >
          {[1, 2, 3].map((i) => (
            <span key={i} style={entrance(4 * i)}>
              {get('headerLabel' + i)}
            </span>
          ))}
        </div>
      )}
      {layered &&
        [-2, -1, 1, 2].map((k, i) => (
          <div
            key={k}
            style={{
              position: 'absolute',
              whiteSpace: 'nowrap',
              fontWeight: 900,
              fontSize: 160,
              opacity: 0.09,
              transform: 'translate(' + k * frame * 2 + 'px,' + k * 193 + 'px) rotate(-6deg)',
            }}
          >
            {(get('repeatText', 'bgText' + (i + 1)) || line).repeat(5)}
          </div>
        ))}
      {one(101, 131, 152, 162, 163, 183, 184) && (
        <div
          style={{
            position: 'absolute',
            width: 840,
            height: 335,
            filter: 'blur(105px)',
            borderRadius: '50%',
            background: get('glowColor', 'curveColor') || accent,
            opacity: 0.27,
            transform: 'scale(' + ease(0, 35) + ')',
          }}
        />
      )}
      {showcase && (
        <div style={{ ...row, width: '100%', justifyContent: 'space-between', textAlign: 'left' }}>
          <div style={{ maxWidth: 810, ...entrance() }}>
            <strong
              style={{
                fontSize: fit(get('anchorTitle'), 148, 1480),
                lineHeight: 1.06,
                whiteSpace: 'pre-line',
              }}
            >
              {get('anchorTitle')}
            </strong>
            <div style={{ fontSize: 48, fontFamily: bodyFont, marginTop: 50, ...entrance(8) }}>
              {get('anchorBody')}
            </div>
          </div>
          <div style={{ ...column, width: 620, gap: 66 }}>
            {[72, 40, 93].map((fallback, i) => {
              const pct = Math.round(
                unit(n('percent' + (i + 1), fallback) / 100) * ease(5 + i * 6, 31) * 100,
              );
              const shade = get('chartColor' + (i + 1)) || [accent, second, color][i];
              return (
                <div key={i} style={{ ...column, gap: 18, ...entrance(3 + i * 6) }}>
                  <div
                    style={{ ...row, justifyContent: 'space-between', fontFamily: bodyFont, fontSize: 42 }}
                  >
                    <span>{get('metric' + (i + 1))}</span>
                    <b>{pct}%</b>
                  </div>
                  <div style={{ background: '#8882' }}>
                    <div style={{ background: shade, width: pct + '%', height: 28 }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      <div
        style={{
          ...column,
          position: 'relative',
          maxWidth: narrow ? 950 : 1640,
          gap: 23,
          opacity: ease(0, 9) * (exit ? unit((90 - frame) / exit) : 1),
          transform:
            'translateY(' +
            (1 - ease(0)) * 75 +
            'px) skewX(' +
            n('skewAngle', one(107) ? -9 : 0) +
            'deg) scale(' +
            (one(98, 87) ? 0.87 + 0.15 * ease(0, 67) : 1) +
            ')',
        }}
      >
        {badge && (
          <div
            style={{
              fontSize: 47,
              background: get('badgeBgColor') || undefined,
              alignSelf: 'center',
              padding: get('badgeBgColor') ? '7px 18px' : undefined,
              letterSpacing: 3,
              color: get('chapterColor', 'badgeColor') || undefined,
              fontFamily: get('sansFont') || bodyFont,
            }}
          >
            {badge}
          </div>
        )}
        {number && !mind && !one(133) && (
          <strong
            style={{
              fontFamily: get('numberFont', 'sansFont') || s.font,
              fontSize: 122,
              color: get('numColor', 'chapterColor') || accent,

              ...entrance(1, 40),
            }}
          >
            {number}
          </strong>
        )}
        <div
          style={{
            padding: inline || one(83) ? '25px 55px' : 0,
            background: inline || one(83) ? paper : undefined,
            border: one(83, 106, 100) ? '3px solid ' + (get('borderColor') || '#ffffff66') : undefined,
            borderRadius: one(135) ? 43 : 0,
          }}
        >
          <div
            style={{
              fontSize: size,
              fontWeight: (black && one(209)) || one(87, 103, 108, 170) ? 500 : 840,
              color: one(162) ? get('whiteColor') : fg,
              letterSpacing: '-.035em',
              textTransform: one(74, 81, 83, 84, 85) ? 'uppercase' : undefined,
              whiteSpace: 'pre-line',
              lineHeight: one(73) ? 1 + n('lineSpacing', 12) / 100 : 1.11,
              textShadow: stutter
                ? '9px 1px #ff2869,-11px -2px #13ebfe'
                : one(74, 101, 131, 152, 209)
                  ? '0 4px 27px ' + (get('shadowColor', 'glowColor') || '#8888')
                  : undefined,
            }}
          >
            {one(73, 162, 163)
              ? line.split('\n').map((word, i) => (
                  <div
                    key={i}
                    style={{
                      ...entrance(i * 4),
                      fontFamily: one(162) && !i ? get('scriptFont') : undefined,
                      color: one(73) && i === 2 ? accent : one(162) && i === 0 ? get('pinkColor') : undefined,
                    }}
                  >
                    {word}
                  </div>
                ))
              : one(84, 122, 152)
                ? Array.from(line).map((ch, i) => (
                    <span
                      key={i}
                      style={{
                        display: 'inline-block',
                        whiteSpace: 'pre',
                        ...entrance((i * 30) / Math.max(line.length, 1), -105),
                      }}
                    >
                      {ch}
                    </span>
                  ))
                : line.slice(0, crop)}
            {one(108) && clock % 24 < 13 ? '│' : ''}
          </div>
          {(black || one(75, 87, 102, 103, 108, 121, 157, 158, 159, 160, 161, 170, 187, 189)) && (
            <div
              style={{
                margin: '29px auto 4px',
                height: 5,
                width: ease(7, 22) * 68 + '%',
                background: accent,
              }}
            />
          )}
        </div>
        {one(81, 122, 197) && (
          <div
            style={{ height: 7, background: get('highlightColor') || accent, width: ease(5, 18) * 100 + '%' }}
          />
        )}
        {one(162) && (
          <div style={{ ...row, justifyContent: 'center' }}>
            {Array.from({ length: 7 }, (_, i) => (
              <b
                key={i}
                style={{
                  ...center,
                  ...entrance(i * 4 + 12, 30),
                  height: 76,
                  width: 76,
                  fontSize: 44,
                  background: get('buttonColor'),
                  borderRadius: 14,
                }}
              >
                ✓
              </b>
            ))}
          </div>
        )}
        {sub && sub !== badge && (
          <div
            style={{
              fontFamily: bodyFont,
              background: get('subtitleBgColor') || undefined,
              color: get('subtitleTextColor', 'subtitleColor', 'bodyColor') || undefined,
              fontSize: fit(sub, 51),
              ...entrance(9, 30),
            }}
          >
            {sub}
          </div>
        )}
        {get('bodyText', 'footerText', 'textSubtitle') !== sub &&
          get('bodyText', 'footerText', 'textSubtitle') && (
            <div style={{ fontSize: 44, fontFamily: bodyFont, ...entrance(13, 45) }}>
              {get('bodyText', 'footerText', 'textSubtitle')}
            </div>
          )}
        {get('logoUrl') && (
          <div style={{ position: 'relative', alignSelf: 'center', height: 120, width: 120 }}>
            <Photo src={get('logoUrl')} />
          </div>
        )}
      </div>
    </div>
  );
}
