import assert from "node:assert/strict"
import { replaceScreen, validQuad, type Pixels, type Quad } from "./geometry"
import { LostCorner, startTracking } from "./track"
import { screenActions } from "./apply"
import type { TimelineItem, TimelineState, MediaAsset } from "../../editor/types"
import { historyReduce, type History } from "../../editor/reduce"
import { docFromTimeline } from "../../persist/projectStore"

function frame(width: number, height: number, value = 0): Pixels {
  const data = new Uint8ClampedArray(width * height * 4).fill(value)
  for (let i = 3; i < data.length; i += 4) data[i] = 255
  return { width, height, data }
}

function markers(n: number, hidden = -1) {
  const image = frame(320, 180, 35)
  const positions = [[64 + n, 36 + n], [256 + 2 * n, 36], [256 + n, 144 - n], [64 + 2 * n, 144]]
  positions.forEach(([x, y], i) => {
    if (hidden === i) return
    for (let dx = -8; dx <= 8; dx++) {
      for (let dy = -8; dy <= 8; dy++) {
        const offset = ((y + dy) * 320 + x + dx) * 4
        const value = ((dx * 13 ^ dy * 17 ^ dx * dy * 3 ^ i * 75) & 255)
        image.data.fill(value, offset, offset + 3)
      }
    }
  })
  const quad = positions.map(([x, y]) => ({ x: x / 320, y: y / 180 })) as Quad
  return { image, quad }
}

function trackingChecks() {
  const initial = markers(0)
  const follow = startTracking(initial.image, initial.quad)
  for (let n = 1; n <= 20; n++) {
    const { image, quad } = markers(n)
    const result = follow(image)
    for (let i = 0; i < 4; i++) {
      assert.ok(Math.abs(result[i].x - quad[i].x) < 1e-6)
      assert.ok(Math.abs(result[i].y - quad[i].y) < 1e-6)
    }
  }
  assert.throws(() => follow(markers(21, 2).image), (error: unknown) =>
    error instanceof LostCorner && error.corner === 3)
  assert.throws(() => startTracking(frame(320, 180, 90), initial.quad), LostCorner)
  assert.throws(() => follow(frame(160, 90)), LostCorner)
}

function pixelChecks() {
  const quad: Quad = [{ x: 0.25, y: 0.25 }, { x: 0.75, y: 0.25 }, { x: 1, y: 0.75 }, { x: 0, y: 0.75 }]
  const image = frame(101, 101, 11)
  const ramp = frame(101, 101)
  for (let y = 0; y < 101; y++) {
    for (let x = 0; x < 101; x++) {
      const i = (y * 101 + x) * 4
      ramp.data[i] = y * 2
      ramp.data[i + 1] = x * 2
    }
  }
  replaceScreen(image, ramp, quad)
  const center = 4 * (50 * 101 + 50)
  // The trapezoid is twice as wide at the bottom. Its vertical midpoint
  // samples v = 2/3, not the 1/2 from affine interpolation.
  assert.deepEqual([...image.data.slice(center, center + 4)], [134, 100, 0, 255])
  assert.deepEqual([...image.data.slice(0, 4)], [11, 11, 11, 255])
  const translucent = frame(1, 1, 200)
  translucent.data[3] = 128
  replaceScreen(image, translucent, quad)
  assert.equal(image.data[center + 2], 100)
  assert.equal(validQuad([quad[0], quad[2], quad[1], quad[3]]), false)
  assert.throws(() => replaceScreen(image, ramp, [quad[0], quad[1], quad[1], quad[3]]), RangeError)
}
trackingChecks()
pixelChecks()
const item: TimelineItem = { id: "v", kind: "video", track: "V1", src: "/original.mp4", name: "Video",
  volume: 0.4, playbackRate: 2, srcInFrame: 17, startFrame: 10, durationInFrames: 30 }
const state = { fps: 30, width: 1280, height: 720, items: [item], selectedId: item.id, tracks: { V1: {kind:"video"} } } as TimelineState
const asset: MediaAsset = {kind:"video", id:"new", name:"New", src:"/media/uploads/new.mp4", durationInFrames:60}
const actions = screenActions(state,item,asset)
assert.equal(actions.length,2)
assert.equal(screenActions(state,item,{...asset,durationInFrames:30}).length,0)
assert.equal(screenActions(state,{...item},asset).length,0)
assert.equal(screenActions({...state,tracks:{V1:{...state.tracks?.V1,locked:true}}},item,asset).length,0)
let history: History = {past:[], present:docFromTimeline(state), future:[]}
history = historyReduce(history, {type:"batch", actions})
const result=history.present.timelines[0].items[0]
assert.equal(result.src,asset.src)
assert.equal(result.srcInFrame,0)
assert.equal(result.playbackRate,2)
assert.equal(result.volume,0.4)
assert.equal(result.startFrame,10)
assert.equal(history.present.assets.length,1)
history=historyReduce(history,{type:"undo"})
assert.equal(history.present.timelines[0].items[0].src,item.src)
assert.equal(history.present.assets.length,0)
history=historyReduce(history,{type:"redo"})
assert.equal(history.present.timelines[0].items[0].src,asset.src)
console.log("Planar tracking, occlusion, perspective pixels and atomic undo/redo passed")
