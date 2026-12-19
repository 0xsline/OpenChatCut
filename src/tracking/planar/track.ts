import { validQuad, type Pixels, type Point, type Quad } from "./geometry"

const R = 7
const SIDE = R * 2 + 1
const COUNT = SIDE * SIDE
const SEARCH = 15
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi))

export class LostCorner extends Error {
  corner: number
  constructor(corner: number) {
    super("Screen tracking lost")
    this.corner = corner
  }
}

function grayscale({ data, width, height }: Pixels) {
  const gray = new Uint8Array(width * height)
  for (let i = 0; i < gray.length; i++) {
    gray[i] = (data[4 * i] * 77 + data[4 * i + 1] * 150 + data[4 * i + 2] * 29) >> 8
  }
  return gray
}

function patch(gray: Uint8Array, width: number, x: number, y: number, corner: number) {
  const result = new Float32Array(COUNT)
  let sum = 0
  let squares = 0
  for (let i = 0; i < COUNT; i++) {
    const value = gray[(y - R + Math.floor(i / SIDE)) * width + x - R + i % SIDE]
    sum += value
    squares += value * value
    result[i] = value
  }
  const norm = Math.sqrt(squares - sum * sum / COUNT)
  if (!(norm > 7 * SIDE)) throw new LostCorner(corner)
  for (let i = 0; i < COUNT; i++) result[i] = (result[i] - sum / COUNT) / norm
  return result
}

/** Compare both the initial patch (limits drift) and the last unmodified
 * camera frame (allows modest changes in perspective and lighting). */
function match(gray: Uint8Array, width: number, height: number, prior: Point,
  reference: Float32Array, previous: Float32Array, corner: number) {
  let best = -Infinity
  let candidate = prior
  let reliable = false
  const maxX = Math.min(width - R - 1, prior.x + SEARCH)
  const maxY = Math.min(height - R - 1, prior.y + SEARCH)
  for (let y = Math.max(R, prior.y - SEARCH); y <= maxY; y++) {
    for (let x = Math.max(R, prior.x - SEARCH); x <= maxX; x++) {
      let sum = 0
      let squares = 0
      let original = 0
      let recent = 0
      let i = 0
      for (let row = y - R; row <= y + R; row++) {
        let p = row * width + x - R
        for (let col = 0; col < SIDE; col++, p++, i++) {
          const value = gray[p]
          sum += value
          squares += value * value
          original += value * reference[i]
          recent += value * previous[i]
        }
      }
      const norm = Math.sqrt(squares - sum * sum / COUNT)
      if (!(norm > 7 * SIDE)) continue
      const score = (0.55 * original + 0.45 * recent) / norm -
        0.001 * Math.hypot(x - prior.x, y - prior.y)
      if (score > best) {
        best = score
        candidate = { x, y }
        reliable = recent / norm >= 0.7 && original / norm >= 0.46
      }
    }
  }
  if (!reliable || best < 0.64) throw new LostCorner(corner)
  return candidate
}

/** Tracks the four selected features independently. A failed corner stops
 * the whole operation. Never silently freeze the screen or extrapolate. */
export function startTracking(first: Pixels, quad: Quad) {
  const { width, height } = first
  if (!validQuad(quad) || width < SIDE || height < SIDE) throw new LostCorner(0)
  const gray = grayscale(first)
  const anchors = quad.map(p => ({
    x: clamp(Math.round(p.x * width), R, width - R - 1),
    y: clamp(Math.round(p.y * height), R, height - R - 1),
  }))
  const references = anchors.map(({ x, y }, i) => patch(gray, width, x, y, i + 1))
  let previous = references
  let positions = anchors
  return (image: Pixels): Quad => {
    if (image.width !== width || image.height !== height) throw new LostCorner(0)
    const next = grayscale(image)
    const found = positions.map((p, i) =>
      match(next, width, height, p, references[i], previous[i], i + 1))
    const corners = quad.map((p, i) => ({
      x: p.x + (found[i].x - anchors[i].x) / width,
      y: p.y + (found[i].y - anchors[i].y) / height,
    })) as Quad
    if (!validQuad(corners)) throw new LostCorner(0)
    previous = found.map(({ x, y }, i) => patch(next, width, x, y, i + 1))
    positions = found
    return corners
  }
}
