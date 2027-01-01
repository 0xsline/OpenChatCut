import { Graph } from './Graph';
import { plots, percent, money } from './plotData';
import { useId } from 'react';
import { center, column, fill, fit, ink, row, unit, type Scene } from './scene';

export function Counter({ s }: { s: Scene }) {
  const { one, get, ease, n, frame, color, title } = s;
  const amount = n('targetNumber', n('targetValue', 12345));
  const c = get('numberColor') || color;
  return (
    <div style={{ ...fill, ...center, ...s.entrance(), gap: 32 }}>
      {one(34, 164) &&
        [0, 1, 2].map((i) => (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: [18, 65, 71][i] + '%',
              top: [42, 14, 58][i] + '%',
              width: [480, 200, 115][i],
              aspectRatio: '1',
              borderRadius: one(34) ? 65 : '50%',
              transform: 'rotate(35deg) translateY(' + 25 * Math.sin(i + frame / 24) + 'px)',
              background:
                'radial-gradient(at 37% 30%,' +
                (get('sphereCenterColor') || ['#d0a348', '#a792ff', '#fd8dcf'][i]) +
                ', ' +
                (get('sphereEdgeColor') || s.bg) +
                ')',
            }}
          />
        ))}
      <div
        style={{
          ...center,
          padding: '70px 100px',
          background: one(34) ? '#ffffff19' : 'transparent',
          borderRadius: 62,
          zIndex: 1,
        }}
      >
        <strong style={{ fontSize: fit(title, 68), color: get('titleColor') || color }}>{title}</strong>
        <div
          style={{
            fontSize: one(164) ? 300 : 200,
            fontWeight: 900,
            letterSpacing: '-.04em',
            fontVariantNumeric: 'tabular-nums',
            color: c,
            textShadow: '0 0 46px ' + c,
            filter: 'blur(' + (1 - ease(10, 32)) * 12 + 'px)',
          }}
        >
          {get('prefix')}
          {money(Math.round(amount * ease(2, 52)))}
        </div>
      </div>
    </div>
  );
}

function Rings({ s }: { s: Scene }) {
  const { get, one, ease, accent, color, title, bodyFont, sub } = s;
  const { data } = plots(s);
  const sum = data.reduce((n, d) => n + Math.max(d.value, 0), 0) || 1;
  const id = useId();
  const concentric = one(14, 27, 29, 147);
  const legendLeft = one(13, 14, 127, 138, 172);
  const pie = one(30, 138, 172);
  const sweep = ease(5, 38);
  const metric = get('centerMainText', 'centerText', 'kpiText') || percent(data[0].value / sum);
  return (
    <div
      style={{
        ...row,
        height: '100%',
        justifyContent: 'space-evenly',
        flexDirection: legendLeft ? 'row-reverse' : 'row',
      }}
    >
      <div
        style={{
          position: 'relative',
          width: 680,
          height: 680,
          background: one(30) ? get('baseColor') : undefined,
          borderRadius: '50%',
        }}
      >
        <svg viewBox="0 0 700 700" width="100%" height="100%" style={{ transform: 'rotate(-90deg)' }}>
          {data.map(({ hue, value }, i) => {
            const offset = data.slice(0, i).reduce((a, k) => a + Math.max(k.value, 0), 0) / sum;
            const radius = concentric ? 308 - i * 39 : pie ? 160 : 260;
            const width = concentric ? 27 : pie ? 320 : one(27, 31) ? 133 : 81;
            const arc =
              (concentric ? unit(s.n('ring' + 'ABC'[i] + 'Val', value) / 100) : Math.max(value, 0) / sum) *
              100;
            return (
              <g key={i} fill="none" strokeWidth={width}>
                {get('color' + (i + 1) + 'End') && (
                  <defs>
                    <linearGradient id={id + '-s' + i} x2="1" y2="1">
                      <stop stopColor={hue} />
                      <stop offset="100%" stopColor={get('color' + (i + 1) + 'End')} />
                    </linearGradient>
                  </defs>
                )}
                {(concentric || (i === 0 && get('trackColor'))) && (
                  <circle
                    cx={350}
                    cy={350}
                    r={radius}
                    stroke={get('trackColor') || 'currentColor'}
                    opacity=".13"
                  />
                )}
                <circle
                  cx={350}
                  cy={350}
                  r={radius}
                  pathLength={100}
                  stroke={
                    get('color' + (i + 1) + 'End')
                      ? 'url(#' + id + '-s' + i + ')'
                      : get('ring' + 'ABC'[i] + 'Color') ||
                        (one(27) && get('ringRgb')
                          ? 'rgba(' + get('ringRgb') + ',' + (1 - 0.16 * i) + ')'
                          : one(29) && !i
                            ? get('ringColor')
                            : hue)
                  }
                  strokeDasharray={Math.max(0, sweep * arc - (pie ? 0 : 0.35)) + ' 100'}
                  strokeDashoffset={concentric ? 0 : -offset * 100}
                />
              </g>
            );
          })}
          {pie && (
            <circle
              cx={350}
              cy={350}
              r={321}
              fill="none"
              stroke={get('sliceStrokeColor', 'baseColor') || 'transparent'}
              strokeWidth={4}
            />
          )}
        </svg>
        {!pie && (
          <div
            style={{
              ...fill,
              ...center,
              color: get('kpiColor') || color,
              textShadow: get('ringColor') ? '0 2px 16px ' + get('ringColor') : undefined,
              fontSize: fit(metric, 88, concentric ? 180 : 350),
              fontWeight: 750,
            }}
          >
            {metric}
            <small style={{ fontSize: 28 }}>{get('centerSubText')}</small>
          </div>
        )}
      </div>
      <div style={{ width: '43%', ...column, gap: 26, color }}>
        <strong style={{ color: get('titleColor') || color, fontSize: fit(title, 72, 654) }}>{title}</strong>
        {sub && <div style={{ fontSize: 32, opacity: 0.75 }}>{sub}</div>}
        {get('segmentDesc') && <div style={{ fontSize: 32 }}>{get('segmentDesc')}</div>}
        {data.map((d, i) => (
          <div
            key={i}
            style={{
              ...row,
              ...s.entrance(4 + i * 3),
              fontSize: 34,
              fontFamily: get('labelFont') || bodyFont,
              color: get('labelColor') || color,
            }}
          >
            <span style={{ background: d.hue || accent, width: 23, height: 23, borderRadius: 9 }} />
            {one(182) ? d.label.replace(/^[\d.]+%\s*/, '') : d.label}
            <b style={{ marginLeft: 'auto' }}>
              {percent((concentric ? d.value / 100 : d.value / sum) * sweep)}
            </b>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Charts({ s }: { s: Scene }) {
  const { get, n, one, color, title, sub, accent, ease, bodyFont } = s;
  if (one(33, 34, 164, 194)) return <Counter s={s} />;
  if (one(11))
    return (
      <div
        style={{
          ...fill,
          ...column,
          ...s.entrance(),
          padding: 150,
          color: '#fff',
          fontFamily: 'monospace',
          background: 'repeating-linear-gradient(0deg,#111 0 1px,#090909 2px 62px)',
        }}
      >
        <span style={{ fontSize: 44 }}>{title}</span>
        <b style={{ fontSize: 205 }}>{(n('temperature', 0) * ease(0, 35)).toFixed(1)}°</b>
        <span style={{ fontSize: 116 }}>{(n('pressure', 0) * ease(0, 29)).toFixed(1)} hPa</span>
      </div>
    );
  const panel = get('cardColor', 'cardBg', 'cardBgColor');
  const kpi = [
    ['kpi1Value', 'kpi1Label'],
    ['kpi2Value', 'kpi2Label'],
    ['kpiValue', 'kpiLabel'],
    ['kpiValueA', 'productALabel'],
    ['kpiValueB', 'productBLabel'],
  ].filter(([k]) => get(k));
  const horizontal = one(7, 9, 10, 201);
  const { data, max } = plots(s);
  return (
    <div
      style={{
        ...fill,
        ...column,
        ...s.entrance(0, 22),
        borderBottom: one(3) ? '4px solid ' + get('accentColor2') : undefined,
        borderTop: one(0, 19, 192) ? '4px solid ' + accent : undefined,
        inset: panel ? '10% 12%' : '7%',
        borderRadius: 40,
        padding: panel ? '55px 68px' : 10,
        background: panel || undefined,
        color: panel ? ink(panel) : color,
        boxShadow: panel ? '0 12px 60px #10112415' : undefined,
      }}
    >
      {one(12, 13, 14, 27, 28, 29, 30, 31, 127, 138, 147, 172, 182) ? (
        <Rings s={{ ...s, color: panel ? ink(panel) : color }} />
      ) : (
        <>
          <div style={{ ...row, justifyContent: 'space-between', marginBottom: 34 }}>
            <div>
              <div
                style={{
                  fontWeight: 800,
                  fontSize: fit(title, 62, kpi.length ? 790 : 1400),
                  color: get('titleColor') || undefined,
                }}
              >
                {title || s.combine('formula1', 'formula2', 'formula3prefix', 'formula3result')}
              </div>
              <div style={{ fontFamily: bodyFont, opacity: 0.69, fontSize: 31, marginTop: 9 }}>
                {[
                  sub,
                  s.combine(
                    'seriesALabel',
                    'seriesBLabel',
                    'descText',
                    'blueText',
                    'pinkText',
                    'moreAboveLabel',
                    'moreBelowLabel',
                    'kpiSubtext1',
                    'kpiSubtext2',
                  ),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            </div>
            {get('watermarkSymbol') && (
              <b style={{ fontSize: 78, opacity: 0.38, color: get('accentColor2') }}>
                {get('watermarkSymbol')}
              </b>
            )}
            {kpi.map(([k, l], i) => (
              <div key={k} style={{ textAlign: 'right' }}>
                <b
                  style={{
                    fontSize: 67,
                    color: get('kpi' + (i + 1) + 'Color', 'kpiColor', 'productAColor') || accent,
                  }}
                >
                  {get(k)}
                </b>
                <div style={{ fontSize: 25 }}>{get(l)}</div>
              </div>
            ))}
          </div>
          {horizontal ? (
            <div style={{ ...column, gap: 28 }}>
              {data.map((d, i) => (
                <div key={i} style={{ ...row, ...s.entrance(i * 3) }}>
                  <div style={{ width: 360, fontSize: 32 }}>
                    {d.label}
                    <div style={{ fontSize: 24, opacity: 0.6, color: get('subtextColor') || undefined }}>
                      {get('g' + (i + 1) + 'Chip')}
                    </div>
                  </div>
                  <div style={{ flex: 1, background: get('trackColor') || undefined }}>
                    {[d.value, n('g' + (i + 1) + 'Multi', 0)].map((z, j) =>
                      z !== 0 ? (
                        <div
                          key={j}
                          style={{
                            background:
                              'linear-gradient(90deg,' +
                              (j
                                ? get('multiColorStart') || s.second
                                : get('singleColorStart', 'gradientStart') || accent) +
                              ',' +
                              (j
                                ? get('multiColorEnd') || s.second
                                : get('singleColorEnd', 'gradientEnd') || d.hue) +
                              ')',
                            width: percent(
                              unit(z / Math.max(max, n('g1Multi', 0), n('g2Multi', 0), n('g3Multi', 0))) *
                                ease(i * 4 + 2, 28),
                            ),
                            height: 42,
                            borderRadius: 8,
                            marginBottom: 6,
                          }}
                        />
                      ) : null,
                    )}
                  </div>
                  <b style={{ fontSize: 35, textAlign: 'right' }}>
                    {money(d.value)}
                    {get('g' + (i + 1) + 'Multi') && (
                      <div style={{ color: get('subtextColor') || undefined, fontSize: 30 }}>
                        {money(n('g' + (i + 1) + 'Multi', 0))}
                      </div>
                    )}
                  </b>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ minHeight: 0, flex: 1 }}>
              <Graph s={s} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
