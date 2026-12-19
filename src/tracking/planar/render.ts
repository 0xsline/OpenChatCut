import {
  ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output,
  QUALITY_HIGH, UrlSource, VideoSampleSink, type VideoSample,
} from "mediabunny"
import { replaceScreen, type Quad } from "./geometry"
import { LostCorner, startTracking } from "./track"

export interface ScreenSession {
  start: number
  end: number
  keepAudio: boolean
  open: () => Promise<{ source: Blob | string; release?: () => Promise<void> }>
  current: () => boolean
  commit: (file: File, signal: AbortSignal) => Promise<void>
  zh: boolean
}

export function assertCurrent(session: ScreenSession, signal: AbortSignal) {
  signal.throwIfAborted()
  if (!session.current()) throw new Error(session.zh
    ? "项目或片段已变化。请重新打开。" : "The project or clip changed. Reopen the tool.")
}

function surface(width: number, height: number, limit = Infinity) {
  const canvas = document.createElement("canvas")
  const scale = Math.min(1, limit / Math.max(width, height))
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const ctx = canvas.getContext("2d", { willReadFrequently: true })
  if (!ctx) throw new Error("Canvas 2D unavailable")
  return ctx
}

function pixels(ctx: CanvasRenderingContext2D) {
  return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height)
}

function draw(sample: VideoSample, ctx: CanvasRenderingContext2D) {
  sample.draw(ctx, 0, 0, ctx.canvas.width, ctx.canvas.height)
}

async function readSource<T>(session: ScreenSession, signal: AbortSignal, read: (input: Input) => Promise<T>) {
  assertCurrent(session, signal)
  const lease = await session.open()
  try {
    assertCurrent(session, signal)
    const input = new Input({ formats: ALL_FORMATS, source: typeof lease.source === "string"
      ? new UrlSource(lease.source) : new BlobSource(lease.source) })
    try {
      return await read(input)
    } finally {
      input.dispose()
    }
  } finally {
    await lease.release?.()
  }
}

async function videoReader(input: Input, zh: boolean) {
  const track = await input.getPrimaryVideoTrack()
  if (!track || !(await track.canDecode())) throw new Error(zh ? "本机无法解码视频" : "Cannot decode video")
  const sink = new VideoSampleSink(track)
  const first = await track.getFirstTimestamp()
  return {
    track, first,
    async at(time: number, limit: number) {
      const sample = await sink.getSample(Math.max(first, time))
      if (!sample || sample.timestamp + sample.duration < time - 0.05) {
        sample?.close()
        throw new Error(zh ? "无法读取该帧" : "Frame unavailable")
      }
      try {
        const ctx = surface(sample.displayWidth, sample.displayHeight, limit)
        draw(sample, ctx)
        return ctx
      } finally {
        sample.close()
      }
    },
  }
}

export function firstFrame(session: ScreenSession, signal: AbortSignal) {
  return readSource(session, signal, async input => {
    const reader = await videoReader(input, session.zh)
    return (await reader.at(session.start, 960)).canvas
  })
}

async function replacement(file: File, zh: boolean) {
  if (file.type.startsWith("image/")) {
    const bitmap = await createImageBitmap(file)
    try {
      const ctx = surface(bitmap.width, bitmap.height, 3840)
      ctx.drawImage(bitmap, 0, 0, ctx.canvas.width, ctx.canvas.height)
      const still = pixels(ctx)
      return { at: async () => still, close: () => {} }
    } finally {
      bitmap.close()
    }
  }
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) })
  try {
    const reader = await videoReader(input, zh)
    const length = (await reader.track.computeDuration()) - reader.first
    if (!(length > 0)) throw new Error(zh ? "替换视频时长无效" : "Invalid replacement video length")
    return {
      at: async (time: number) => pixels(await reader.at(reader.first + time % length, 3840)),
      close: () => input.dispose(),
    }
  } catch (error) {
    input.dispose()
    throw error
  }
}

export async function renderScreen(
  session: ScreenSession, corners: Quad, file: File, signal: AbortSignal,
  preview: (progress: number, canvas: HTMLCanvasElement) => void,
) {
  const { zh, start, end } = session
  const screen = await replacement(file, zh)
  try {
    return await readSource(session, signal, async input => {
      const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() })
      let camera: CanvasRenderingContext2D | undefined
      let analysis: CanvasRenderingContext2D | undefined
      let follow: ReturnType<typeof startTracking> | undefined
      let frameCount = 0
      let last = 0
      const conversion = await Conversion.init({
        input, output, tracks: "primary", trim: { start, end },
        audio: session.keepAudio ? {} : { discard: true },
        video: {
          codec: "avc", bitrate: QUALITY_HIGH, allowTransformationMetadata: false,
          async process(sample) {
            assertCurrent(session, signal)
            camera ??= surface(sample.displayWidth, sample.displayHeight)
            analysis ??= surface(sample.displayWidth, sample.displayHeight, 640)
            draw(sample, camera)
            analysis.drawImage(camera.canvas, 0, 0, analysis.canvas.width, analysis.canvas.height)
            const raw = pixels(analysis)
            let quad: Quad
            try {
              quad = follow ? follow(raw) : corners
              follow ??= startTracking(raw, corners)
            } catch (error) {
              if (!(error instanceof LostCorner)) throw error
              const at = sample.timestamp.toFixed(2)
              const which = error.corner || "–"
              throw new Error(zh
                ? `第 ${at} 秒跟踪丢失（角点 ${which}）。选择纹理清晰的四角，或分割片段重试。`
                : `Tracking lost at ${at}s (corner ${which}). Pick detailed corners or split the clip.`)
            }
            const frame = pixels(camera)
            const texture = await screen.at(sample.timestamp)
            assertCurrent(session, signal)
            replaceScreen(frame, texture, quad)
            camera.putImageData(frame, 0, 0)
            last = sample.timestamp + sample.duration
            if (frameCount++ % 4 === 0) preview(last / (end - start), camera.canvas)
            return camera.canvas
          },
        },
      })
      assertCurrent(session, signal)
      if (!conversion.isValid || conversion.discardedTracks.some(t => t.reason !== "discarded_by_user")) {
        throw new Error(zh ? "本机不支持该视频或音频编码" : "Video or audio codec unavailable")
      }
      const cancel = () => { void conversion.cancel().catch(() => {}) }
      signal.addEventListener("abort", cancel, { once: true })
      try {
        await conversion.execute()
      } finally {
        signal.removeEventListener("abort", cancel)
      }
      assertCurrent(session, signal)
      const bytes = output.target.buffer
      if (!camera || !bytes || frameCount < 2 || Math.abs(last - (end - start)) > 0.05) {
        throw new Error(zh ? "输出帧不完整，未应用" : "Incomplete output. Nothing applied.")
      }
      preview(1, camera.canvas)
      return new File([bytes], "screen-replacement.mp4", { type: "video/mp4" })
    })
  } finally {
    screen.close()
  }
}
