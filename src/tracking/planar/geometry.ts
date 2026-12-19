/** Coordinates are fractions of the decoded frame in TL, TR, BR, BL order. */
export interface Point { x: number; y: number }
export type Quad = [Point, Point, Point, Point]
export interface Pixels { data: Uint8ClampedArray; width: number; height: number }

export function validQuad(points: Quad): boolean {
  return points.every((a, i) => {
    const b = points[(i + 1) % 4]
    const c = points[(i + 2) % 4]
    return a.x >= 0 && a.x <= 1 && a.y >= 0 && a.y <= 1 &&
      (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) > 0.001
  })
}

/** Invert the unit square → quadrilateral homography by its adjugate.
 * The determinant cancels in the perspective divide. */
function inverse([a, b, c, d]: Quad) {
  const sx = a.x - b.x + c.x - d.x
  const sy = a.y - b.y + c.y - d.y
  const det = (b.x - c.x) * (d.y - c.y) - (d.x - c.x) * (b.y - c.y)
  const g = (sx * (d.y - c.y) - sy * (d.x - c.x)) / det
  const h = (sy * (b.x - c.x) - sx * (b.y - c.y)) / det
  const xx = b.x * (1 + g) - a.x
  const xy = d.x * (1 + h) - a.x
  const yx = b.y * (1 + g) - a.y
  const yy = d.y * (1 + h) - a.y
  return [
    yy - a.y * h, a.x * h - xy, xy * a.y - a.x * yy,
    a.y * g - yx, xx - a.x * g, a.x * yx - xx * a.y,
    yx * h - yy * g, xy * g - xx * h, xx * yy - xy * yx,
  ]
}

/** Sample at pixel centres. Bilinear filtering uses premultiplied alpha to
 * prevent black halos on antialiased artwork. Camera frames are opaque. */
export function replaceScreen(frame: Pixels, screen: Pixels, quad: Quad) {
  if (!validQuad(quad)) throw new RangeError("Invalid screen corners")
  const m = inverse(quad)
  const xs = quad.map(p => p.x * frame.width)
  const ys = quad.map(p => p.y * frame.height)
  const left = Math.floor(Math.min(...xs))
  const right = Math.ceil(Math.max(...xs))
  const bottom = Math.ceil(Math.max(...ys))
  const src = screen.data
  const dst = frame.data
  for (let row = Math.floor(Math.min(...ys)); row < bottom; row++) {
    const y = (row + 0.5) / frame.height
    for (let col = left; col < right; col++) {
      const x = (col + 0.5) / frame.width
      const w = m[6] * x + m[7] * y + m[8]
      const u = (m[0] * x + m[1] * y + m[2]) / w
      const v = (m[3] * x + m[4] * y + m[5]) / w
      if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) continue
      const px = Math.max(0, u * screen.width - 0.5)
      const py = Math.max(0, v * screen.height - 0.5)
      const fx = px - Math.floor(px)
      const fy = py - Math.floor(py)
      const i = (Math.floor(py) * screen.width + Math.floor(px)) * 4
      const j = px >= screen.width - 1 ? i : i + 4
      const dy = py >= screen.height - 1 ? 0 : screen.width * 4
      const k = i + dy
      const l = j + dy
      const a = (1 - fx) * (1 - fy) * src[i + 3] / 255
      const b = fx * (1 - fy) * src[j + 3] / 255
      const c = (1 - fx) * fy * src[k + 3] / 255
      const d = fx * fy * src[l + 3] / 255
      const out = (row * frame.width + col) * 4
      for (let ch = 0; ch < 3; ch++) {
        dst[out + ch] = src[i + ch] * a + src[j + ch] * b + src[k + ch] * c +
          src[l + ch] * d + dst[out + ch] * (1 - a - b - c - d)
      }
    }
  }
}
