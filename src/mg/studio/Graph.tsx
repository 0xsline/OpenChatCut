import { useId } from 'react';
import { fit, type Scene } from './scene';
import { plots, values, money } from './plotData';

export function Graph({ s }: { s: Scene }) {
  const { get, one, ease, accent, second } = s;
  const { data, max } = plots(s);
  const id = useId();
  const ticks = Math.max(1, Math.min(12, Math.round(s.n('yAxisSteps', 4))));
  const alt = values(get('line2Data'));
  const trace = one(15, 19, 20, 21, 22, 23, 24, 25, 26, 32, 139, 192);
  const twin = one(4, 6, 18);
  const baseline = data.some((d) => d.value < 0) ? 310 : 548;
  const lineColor =
    get('line1Color', 'lineColorStart', 'lineColor', 'elementColor', 'blueColor', 'color1') || accent;
  const pitch = 1460 / data.length;
  const point = (value: number, i: number) => [
    90 + pitch * (i + 0.5),
    baseline - (value / max) * (baseline - 65),
  ];
  const series = [data.map((d) => d.value)];
  if (alt.length || one(15, 19, 20, 22, 25, 26, 139))
    series.push(alt.length ? alt : [20, 27, 48, 45, 52, 61]);
  if (one(26)) series.push([10, 14, 23, 21, 25, 41]);
  const sweep = ease(3, 45);
  if (one(16)) {
    const vertex = (i: number, r: number) =>
      [820 + 290 * r * Math.sin((i * Math.PI) / 3), 307 - 290 * r * Math.cos((i * Math.PI) / 3)].join(',');
    return (
      <svg width="100%" height="100%" viewBox="0 0 1640 655">
        {[1, 0.8, 0.6, 0.4, 0.2].map((k) => (
          <polygon
            key={k}
            points={data.map((_, i) => vertex(i, k)).join(' ')}
            fill="none"
            stroke="currentColor"
            opacity=".28"
            strokeWidth="2"
          />
        ))}
        {[accent, second].map((k, j) => (
          <polygon
            key={j}
            points={data
              .map((_, i) => vertex(i, (sweep * data[(i + j) % data.length].value) / max))
              .join(' ')}
            fill={k}
            fillOpacity=".35"
            stroke={k}
            strokeWidth="5"
          />
        ))}
      </svg>
    );
  }
  const grid = get('gridColor', 'axisColor') || 'currentColor';
  return (
    <svg
      width="100%"
      height="100%"
      viewBox="0 0 1640 655"
      overflow="visible"
      style={{ fontFamily: s.bodyFont, fontSize: 25 }}
    >
      <defs>
        {['bar', 'line', 'fill'].map((part) => {
          const start =
            part === 'bar'
              ? get('barColorStart')
              : part === 'line'
                ? lineColor
                : get('fillColorStart') || lineColor;
          return (
            <linearGradient
              key={part}
              id={id + part}
              x2={part === 'line' ? 1 : 0}
              y2={part === 'line' ? 0 : 1}
            >
              <stop stopColor={start || accent} />
              <stop offset="100%" stopColor={get(part + 'ColorEnd') || start || accent} />
            </linearGradient>
          );
        })}
      </defs>
      {Array.from({ length: ticks + 1 }, (_, i) => i).map((i) => (
        <g key={i} opacity=".32">
          <path
            d={'M85 ' + (548 - i * (488 / ticks)) + 'h1480'}
            stroke={grid}
            strokeWidth={1.8}
            strokeDasharray="7 9"
          />
          <text x="68" y={555 - i * (488 / ticks)} textAnchor="end" fill="currentColor">
            {money((max * (baseline - 548 + i * (488 / ticks))) / (baseline - 65))}
          </text>
        </g>
      ))}
      <path d={'M85 ' + baseline + 'h1480'} stroke={grid} strokeWidth="2" opacity=".5" />
      {data.map(({ value, label, hue }, i) => {
        const [x, y] = point(value, i);
        const a = ease(3 + i * 2, 22),
          h = Math.abs(y - baseline) * a;
        const w = Math.min(137, pitch * 0.56);
        const c =
          get('actualColor', 'productAColor', 'barColor', 'barColorStart') ||
          (one(1, 8, 113, 142, 156, 188) ? hue : accent);
        return (
          <g key={i} textAnchor="middle" fill="currentColor">
            <text x={x} y={605} fontSize={fit(label, 28, pitch * 0.87)}>
              {label}
            </text>
            {one(17)
              ? Array.from({ length: 10 }, (_, j) => (
                  <circle
                    key={j}
                    cx={x + Math.sin(i * 12 + j * 17) * 85}
                    cy={y + Math.cos(i * 17 + j * 11) * 65}
                    r={7 * a}
                    fill={hue}
                  />
                ))
              : !trace && (
                  <>
                    {get('trackColor') && (
                      <rect
                        x={x - w / 2}
                        y={62}
                        width={w}
                        height={486}
                        fill={get('trackColor')}
                        opacity=".28"
                      />
                    )}
                    <rect
                      x={x - w / 2}
                      y={value < 0 ? baseline : baseline - h}
                      width={twin ? w * 0.46 : w}
                      height={h}
                      rx="6"
                      fill={
                        get('barColorEnd')
                          ? 'url(#' + id + 'bar)'
                          : one(112) && i < data.length - 1
                            ? get('barDarkColor')
                            : c
                      }
                    />
                    {twin && (
                      <rect
                        x={x + w * 0.05}
                        y={baseline - h * 0.8}
                        width={w * 0.45}
                        height={h * 0.8}
                        rx="6"
                        fill={get('targetColor', 'productBColor') || second}
                      />
                    )}
                    <text
                      x={x}
                      y={baseline + (value < 0 ? h + 38 : -h - 16)}
                      fontSize="27"
                      fontWeight="bold"
                      opacity={a}
                    >
                      {money(value * a)}
                      {get('valueSuffix', 'unit', 'unitText')}
                    </text>
                  </>
                )}
          </g>
        );
      })}
      {trace &&
        series.map((values, j) => {
          const coords = values.map(point);
          const stroke = [lineColor, get('line2Color', 'pinkColor') || second, get('color3')][j];
          const start = coords[0][0],
            end = coords.at(-1)![0];
          const d = 'M' + coords.join(' L');
          return (
            <g key={j}>
              {one(23, 24, 32, 139, 192) && (
                <path
                  d={d + ' V548 H' + start + ' Z'}
                  fill={
                    get('fillColorEnd')
                      ? 'url(#' + id + 'fill)'
                      : get('fillColorStart', 'yellowColor') || stroke
                  }
                  opacity={0.2 * sweep}
                />
              )}
              <path
                d={d}
                strokeWidth={one(192, 32) ? 9 : 5}
                fill="none"
                stroke={get('lineColorEnd') ? 'url(#' + id + 'line)' : stroke}
                strokeLinejoin="round"
                strokeLinecap="round"
                pathLength="1"
                strokeDasharray={sweep + ' 2'}
                style={{ filter: one(192, 32) ? 'drop-shadow(0 0 19px ' + stroke + ')' : undefined }}
              />
              {coords.map(([x, y], i) => (
                <circle key={i} cx={x} cy={y} fill={stroke} r={x <= start + sweep * (end - start) ? 7 : 0} />
              ))}
            </g>
          );
        })}
    </svg>
  );
}
