import { Photo } from './Panels';
import { center, column, fill, fit, ink, row, type Scene } from './scene';

export function Gallery({ s }: { s: Scene }) {
  const { one, get, title, color, accent, entrance, ease, bodyFont, sub } = s;
  const milestones = one(129, 149, 174, 203, 205, 208);
  const profile = one(56, 124, 126, 146, 171, 200);
  if (profile) {
    const headline = s.combine('firstName', 'lastName') || title;
    const image = get('photoUrl', 'bgImage');
    return (
      <div
        style={{ ...fill, ...row, padding: 136, gap: 110, flexDirection: one(124) ? 'row-reverse' : 'row' }}
      >
        <div style={{ ...column, ...entrance(2, 80), flex: 1, gap: 42 }}>
          <div style={{ height: 9, width: 180 * ease(0, 24), background: accent }} />
          <strong
            style={{
              fontSize: fit(headline, 143, one(146, 200) ? 1900 : 1450),
              letterSpacing: '-.04em',
              color: get('titleColor') || color,
              whiteSpace: 'pre-line',
              lineHeight: 1.07,
              fontStyle: one(146, 171) ? 'italic' : 'normal',
            }}
          >
            {headline}
          </strong>
          <div
            style={{
              ...entrance(10, 45),
              maxWidth: 1000,
              fontSize: 51,
              lineHeight: 1.31,
              color: get('bodyColor') || color,
              fontFamily: bodyFont,
            }}
          >
            {get('role', 'bodyText') || sub}
          </div>
        </div>
        {one(56, 124) && (
          <div
            style={{
              width: 745,
              height: 855,
              background: get('leftPanelColor') || accent,
              position: 'relative',
              overflow: 'hidden',
              borderRadius: one(56) ? '50% 50% 6px 6px' : 4,
              ...entrance(5, 48),
            }}
          >
            <div style={{ ...fill, ...center, fontSize: 310, color: ink(get('leftPanelColor') || accent) }}>
              {headline.slice(0, 1)}
            </div>
            <Photo src={image} opacity={s.n('imageOpacity', 1)} />
          </div>
        )}
      </div>
    );
  }
  if (milestones) {
    const vertical = one(208);
    const stops = s.list((i) =>
      get('year' + i, 'm' + i + 'Year', 'phase' + i + 'Title', 'text' + i, 'text' + i + 'line1'),
    );
    return (
      <div
        style={{ ...fill, ...column, gap: 48, padding: 141, alignItems: vertical ? 'flex-start' : undefined }}
      >
        {title && (
          <b
            style={{ fontFamily: get('titleFontFamily') || s.font, fontSize: fit(title, 96), ...entrance() }}
          >
            {title}
          </b>
        )}
        {sub && <span style={{ fontSize: 48, fontFamily: bodyFont }}>{sub}</span>}
        <div
          style={{
            display: 'flex',
            position: 'relative',
            flexDirection: vertical ? 'column' : 'row',
            gap: 34,
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: 15,
              top: 15,
              background: get('lineColor', 'dotColor') || accent,
              width: vertical ? 5 : ease(1, 43) * 92 + '%',
              height: vertical ? ease(1, 43) * 88 + '%' : 5,
            }}
          />
          {stops.map((x, i) => (
            <div
              key={i}
              style={{
                ...entrance(2 + 8 * i, 25),
                flex: 1,
                display: 'flex',
                gap: 26,
                flexDirection: vertical ? 'row' : 'column',
              }}
            >
              <span
                style={{
                  width: 36,
                  height: 36,
                  background: get('dotColor', 'lineColor') || accent,
                  borderRadius: '50%',
                }}
              />
              <strong style={{ fontSize: fit(x, vertical ? 68 : 55, vertical ? 1050 : 376) }}>{x}</strong>
              <span style={{ color: get('descColor') || color, fontSize: 35, fontFamily: bodyFont }}>
                {get(
                  'desc' + (i + 1),
                  'text' + (i + 1) + 'line2',
                  'm' + (i + 1) + 'Text',
                  'm' + (i + 1) + 'Desc',
                  'phase' + (i + 1) + 'Desc',
                ) || (!vertical ? get('text' + (i + 1)) : '')}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }
  const count = one(92) ? 2 : 3;
  return (
    <div style={{ ...fill, ...center, gap: 80 }}>
      <b style={{ fontSize: 94, fontFamily: get('titleFontFamily') || s.font, ...entrance() }}>{title}</b>
      <div style={{ ...row, gap: 76 }}>
        {Array.from({ length: count }, (_, i) => {
          const k = i + 1,
            m = 'm' + k,
            member = 'member' + k,
            side = i ? 'right' : 'left';
          const name = get(m + 'Name', member + 'Name', 'name' + k, side + 'NameText');
          const job = get(m + 'Role', member + 'Role', 'role' + k, side + 'SubtitleText');
          const photo = get(m + 'Image', member + 'Image', member + 'Img', 'image' + k);
          const tint = get(side + 'AvatarColor', 'color' + k, 'boxColor') || [accent, s.second, '#7a92cb'][i];
          const paper = get('cardBgColor');
          return (
            <div
              key={i}
              style={{
                ...center,
                ...entrance(i * 7, 68),
                width: 457,
                padding: 22,
                background: paper,
                color: paper ? ink(paper) : color,
              }}
            >
              <div
                style={{
                  ...center,
                  position: 'relative',
                  width: 316,
                  height: 316,
                  background: tint,
                  color: ink(tint),
                  fontSize: 146,
                  border: '4px solid ' + (get('borderColor', 'frameColor') || color),
                  borderRadius: one(198) ? 10 : '50%',
                  overflow: 'hidden',
                }}
              >
                {name[0]}
                <Photo src={photo} />
              </div>
              <b style={{ fontSize: fit(name, 61, 430), marginTop: 35 }}>{name}</b>
              <span
                style={{
                  fontSize: fit(job, 35, 420),
                  fontFamily: get('sansFont') || bodyFont,
                  marginTop: 14,
                  color: get('textSecColor'),
                }}
              >
                {job}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Points({ s }: { s: Scene }) {
  const { get, n, one, v, title, entrance, accent, color, bodyFont } = s;
  const split = v >= 66 && v <= 73;
  const ring = one(144);
  const items = s.list((i) =>
    get(
      'text' + i,
      'bullet' + i,
      'bullet' + i + 'Text',
      'listItem' + i,
      'row' + i + 'Text',
      'item' + i + 'Text',
      'q' + i + 'Text',
      'line' + i + 'Text',
    ),
  );
  const paint = one(66, 67, 68, 69, 70, 71)
    ? ['#8795bf', '#65efa7', '#ed779e', '#eee8d4', '#bb6bc6', '#e969a8'][v - 66]
    : accent;
  if (one(119, 186, 95)) {
    const count = one(95) ? 3 : one(119) ? 4 : 2;
    return (
      <div style={{ ...fill, ...column, inset: '9%', gap: 56 }}>
        <strong style={{ fontSize: 81 }}>{title}</strong>
        <div style={{ display: 'grid', gridTemplateColumns: one(95) ? 'repeat(3,1fr)' : '1fr 1fr', gap: 47 }}>
          {Array.from({ length: count }, (_, i) => {
            const k = i + 1,
              part = 'part' + k,
              header = one(186) ? (i ? 'right' : 'left') : part;
            const card = get('cardColor');
            return (
              <div
                key={k}
                style={{
                  ...column,
                  ...entrance(i * 6),
                  padding: 63,
                  background: card || '#ffffff1f',
                  color: card ? ink(card) : color,
                  border: '3px solid ' + (get('cardBorderColor') || '#9995'),
                  borderRadius: 46,
                  gap: 16,
                }}
              >
                <span
                  style={{
                    fontSize: 44,
                    color: get('labelColor'),
                    fontFamily: get('labelFont', 'subtitleFont') || bodyFont,
                  }}
                >
                  {get(part + 'Label', header + 'Header', 'row' + k + 'w1')}{' '}
                  <span style={{ background: get('iconBadgeColor') || undefined, borderRadius: '50%' }}>
                    {get(part + 'Icon')}
                  </span>
                </span>
                <b style={{ fontSize: 60, fontFamily: get('subtitleFont') || bodyFont }}>
                  {get(part + 'Text', 'row' + k + 'w2')}
                </b>
                {one(186) ? (
                  s
                    .list((j) => get(header + 'B' + j))
                    .map((x, j) => (
                      <span key={j} style={{ fontSize: 37, ...entrance(8 + j * 4) }}>
                        {x}
                      </span>
                    ))
                ) : (
                  <span style={{ fontSize: 32, color: get('subtitleColor') }}>{get('note' + k)}</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }
  return (
    <div style={{ ...fill, ...column, padding: '95px 128px', gap: 30 }}>
      {ring && (
        <div style={{ ...fill, ...center }}>
          <div
            style={{
              height: 853,
              outline: Math.max(1, n('dotDensity', 8) / 3) + 'px dotted ' + paint,
              outlineOffset: 30,
              width: 853,
              border: '15px solid ' + paint,
              borderRadius: '50%',
              boxShadow: '0 0 ' + n('glowIntensity', 5) * 16 + 'px ' + paint,
              transform: 'scale(' + s.ease(0, 24) + ')',
            }}
          />
        </div>
      )}
      {split && (
        <div
          style={{
            position: 'absolute',
            right: 82,
            top: 88,
            width: 526,
            height: 904,
            border: '4px solid ' + paint,
            borderRadius: 45,
            background: '#12121b2b',
            ...entrance(3),
          }}
        />
      )}
      {!one(63) && title && <strong style={{ fontSize: fit(title, 82), ...entrance() }}>{title}</strong>}
      <div
        style={{
          ...column,
          alignSelf: ring ? 'center' : undefined,
          width: ring ? 780 : split ? 1030 : 1540,
          gap: one(63) ? Math.max(0, n('lineSpacing', 145) - 104) : 23,
        }}
      >
        {items.map((x, i) => {
          const shade = get('badge' + (i + 1) + 'Color', 'badgeColor', 'iconColor') || paint;
          return (
            <div
              key={i}
              style={{
                ...row,
                ...entrance(2 + i * n('wordDelay', 7), 45),
                fontFamily: bodyFont,
                fontSize: fit(x, n('fontSize', one(168) ? 108 : 58), split ? 890 : 1320),
                padding: split ? '18px 25px' : 14,
                background: split ? '#8882' : get('bandColor') || undefined,
                borderRadius: one(68, 70) ? 55 : 12,
              }}
            >
              <span
                style={{
                  ...center,
                  minWidth: 74,
                  height: 74,
                  fontSize: 41,
                  borderRadius: '50%',
                  background: shade,
                  color: get('numberColor') || ink(shade),
                }}
              >
                {one(168) ? '▶' : one(63) ? '✳' : i + 1}
              </span>
              <span
                style={{
                  fontWeight: one(63, 168) ? 740 : 520,
                  boxShadow: one(63)
                    ? 'inset 0 ' + Math.min(-2, n('highlightPad', -18)) + 'px ' + paint
                    : undefined,
                  lineHeight: n('lineSpacing', 1.16) > 3 ? 1.2 : n('lineSpacing', 1.16),
                }}
              >
                {x}
              </span>
            </div>
          );
        })}
      </div>
      {one(77) && <span style={{ fontSize: 46 }}>{s.combine('tag1Text', 'tag2Text')}</span>}
    </div>
  );
}

// Motion-board layouts combine staggered typography, a short series and a timeline.
