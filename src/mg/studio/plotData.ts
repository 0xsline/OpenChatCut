import type { Scene } from './scene';

const demo = [28, 46, 38, 66, 59, 82];
const split = (s: string) =>
  s
    .split(/[,，|;]/)
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 20);
export const values = (s: string) => split(s).map((x) => Number.parseFloat(x) || 0);
export const percent = (n: number) => Math.round(n * 100) + '%';
export const money = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 1 });

export function plots(s: Scene) {
  const { get, n, one, list, accent, second } = s;
  const colors = [accent, second, '#5c9eea', '#deb54c', '#ad88e9', '#66b9a6'];
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const weeks = one(8);
  const a = values(get('dataValues', 'line1Data'));
  const labels = split(get('xLabels', 'xAxisLabels'));
  const keys = list((i) =>
    get(
      'val' + i,
      'seg' + i + 'Value',
      'seg' + i + 'Val',
      'm' + i + 'Value',
      'm' + i + 'Val',
      'g' + i + 'Single',
      'chartValue' + i,
    ),
  );
  const share = Math.min(100, Math.max(0, n('percentage', 57)));
  const sample = one(28)
    ? [share, 100 - share]
    : one(142)
      ? [18, -16, -8, 23, 12, -22]
      : one(156)
        ? [n('womenValue', 25), n('menValue', 32)]
        : one(182)
          ? [parseFloat(get('label1')) || 45, parseFloat(get('label2')) || 55]
          : one(147)
            ? [65, 75, 82, 68]
            : demo;
  const nums = weeks
    ? days.map((d) => n('val' + d, 0))
    : a.length
      ? a
      : keys.length
        ? keys.map((v) => parseFloat(v) || 0)
        : sample;
  const data = nums.map((value, i) => {
    const k = i + 1;
    const label =
      (one(28) ? (i ? 'Other' : get('segmentLabel')) : '') ||
      get(
        'label' + k,
        'cat' + k,
        'seg' + k + 'Label',
        'm' + k + 'Label',
        'yr' + k,
        'g' + k + 'Phone',
        'chartLabel' + k,
      ) ||
      labels[i] ||
      (weeks
        ? days[i]
        : one(156)
          ? ['Women', 'Men'][i]
          : one(15, 16, 17, 18, 27, 28, 29, 30)
            ? ['North', 'East', 'South', 'West', 'Central', 'Other'][i]
            : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][i] ||
              String(k));
    const hue =
      get('barColor' + k, 'seg' + k + 'Color', 'color' + k + 'Start', 'chartColor' + k) ||
      (one(156)
        ? get(i ? 'menColor' : 'womenColor')
        : one(8)
          ? get(value < 0 ? 'negColor' : 'posColor')
          : one(142)
            ? get('series' + (i % 2 ? 'B' : 'A') + (value < 0 ? 'Neg' : 'Pos'))
            : one(113, 138, 172, 182, 188)
              ? get('color' + k)
              : '') ||
      colors[i % colors.length];
    return { value, label, hue };
  });
  return {
    data,
    colors,
    max: Math.max(
      1,
      n('yMax', 0),
      n('yAxisMax', 0),
      ...nums.map(Math.abs),
      ...values(get('line2Data')).map(Math.abs),
    ),
  };
}
