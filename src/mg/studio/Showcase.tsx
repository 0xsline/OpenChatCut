import { column, fill, fit, row, unit, type Scene } from './scene';

export function Showcase({ s }: { s: Scene }) {
  const { get, accent, color, bodyFont, entrance, ease, title, combine, one, list } = s;
  const label = combine(
    'nameFirst',
    'nameTagTitle',
    'nameText',
    'nameTag',
    'nameTitle',
    'nameTagBrand',
    'nameTagLeft',
    'nameTagTop',
    'nameTagInit',
  );
  const details = combine(
    'nameRole',
    'nameTagSubtitle',
    'roleText',
    'roleTag',
    'nameSubtitle',
    'nameTagEvent',
    'nameTagRight',
    'nameTagBottom',
  );
  const chart = list((i) => get('chartLabel' + i, 'bar' + i + 'Label', 'chartL' + i, 'chartT' + i));
  const bullets = list((i) => get('bullet' + i, 'bullet' + i + 'Text', 'b' + i));
  const marks = list((i) =>
    get('timeline' + i, 'time' + i, 'timeline' + i + 'Text', 'timelineY' + i, 'tlYear' + i, 't' + i),
  );
  const values = chart.map(
    (_, i) =>
      Number.parseFloat(
        get('chartValue' + (i + 1), 'chartVal' + (i + 1), 'chartV' + (i + 1), 'bar' + (i + 1) + 'Value'),
      ) || [86, 57, 72][i % 3],
  );
  const left = one(111, 116, 123, 181);
  const heading =
    (one(116)
      ? [
          get('titleW1S') + get('titleW1'),
          get('titleW2') + get('titleW2S') + get('titleW2_2'),
          get('titleW3S1') + get('titleW3') + get('titleW3S2'),
        ].join('\n')
      : '') ||
    combine('chapterTitleSans1', 'chapterTitleSerif', 'chapterTitleSans2') ||
    combine('chapterText1', 'chapterText2') ||
    title ||
    get('chapterTitle1');
  const paints = ['cCobalt', 'cYellow', 'cRed', 'cTeal', 'cOrange'].map((k) => get(k)).filter(Boolean);
  const tone = [
    get('accentCopper', 'accentCoral', 'primaryColor') || accent,
    get('accentAmber', 'accentGold') || s.second,
    get('accentTan', 'accentPink') || color,
  ];
  const barFill = (i: number) => {
    const paint = get('chartFill' + (i + 1), 'chartColor');
    return paint && Number.isNaN(Number(paint)) ? paint : paints[i] || tone[i % 3];
  };
  return (
    <div
      style={{
        ...fill,
        padding: 116,
        display: 'grid',
        gap: 60,
        gridTemplateColumns: left ? '1fr 1.3fr' : '1.3fr 1fr',
        alignContent: 'center',
      }}
    >
      <div
        style={{
          ...column,
          ...entrance(0, 100),
          gap: 33,
          color,
          borderLeft: get('primaryColor') ? '9px solid ' + get('primaryColor') : undefined,
          paddingLeft: get('primaryColor') ? 45 : 0,
          order: left ? 2 : 1,
        }}
      >
        <div
          style={{
            fontSize: 34,
            letterSpacing: 6,
            fontFamily: get('sansFont') || bodyFont,
            background: get('badgeBgColor') || undefined,
          }}
        >
          {combine('badgeText', 'estdText', 'chapterSubtitle', 'studioText')}
        </div>
        <strong
          style={{
            fontFamily: get('fontScript', 'scriptFont', 'fontSerif') || s.font,
            color: get('creamColor') || color,
            fontSize: fit(heading, 142, 1540),
            lineHeight: 1,
            whiteSpace: 'pre-line',
            textShadow: one(114, 117) ? '0 0 47px ' + (get('glowColor') || accent) : undefined,
          }}
        >
          {heading}
        </strong>
        <div
          style={{
            ...entrance(11),
            fontFamily: get('quoteFontFamily') || undefined,
            color: get('textSecondaryColor') || undefined,
            fontStyle: 'italic',
            fontSize: 43,
            lineHeight: 1.25,
          }}
        >
          {get('quoteText', 'quote')}
        </div>
        <div style={{ fontSize: 39, fontFamily: bodyFont, ...entrance(18) }}>
          <b>{label}</b>　{details}
        </div>
      </div>
      <div style={{ ...column, order: left ? 1 : 2, fontFamily: get('monoFontFamily') || bodyFont, gap: 27 }}>
        <b style={{ fontSize: 41, color: accent }}>{get('chartTitle')}</b>
        {chart.map((x, i) => (
          <div style={{ ...entrance(4 + i * 4), fontSize: 33 }} key={i}>
            <div style={{ ...row, justifyContent: 'space-between' }}>
              {x}
              <strong>{get('chartValue' + (i + 1)) || values[i]}</strong>
            </div>
            <div style={{ background: get('accentTeal') || '#9994', height: 18, marginTop: 12 }}>
              <div
                style={{
                  background: barFill(i),
                  width:
                    unit(s.n('chartFill' + (i + 1), (values[i] / Math.max(1, ...values)) * 100) / 100) *
                      ease(i * 5 + 4, 24) *
                      100 +
                    '%',
                  height: '100%',
                }}
              />
            </div>
          </div>
        ))}
        <div style={{ ...column, gap: 10, fontSize: 36 }}>
          {bullets.map((b, i) => (
            <div
              key={i}
              style={{
                ...entrance(16 + i * 4),
                borderLeft: paints.length ? '8px solid ' + paints[(i + 3) % paints.length] : undefined,
              }}
            >
              •　{b}
            </div>
          ))}
        </div>
        {!!marks.length && (
          <div
            style={{
              ...row,
              ...entrance(26),
              justifyContent: 'space-between',
              borderTop: '3px solid',
              paddingTop: 23,
              fontSize: 26,
            }}
          >
            {marks.map((m, i) => (
              <div key={i}>
                {m}
                <br />
                {get('tlText' + (i + 1))}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
