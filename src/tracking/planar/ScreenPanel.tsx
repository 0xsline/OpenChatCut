import { useEffect, useRef, useState, type PointerEvent } from "react"
import { validQuad, type Quad } from "./geometry"
import { assertCurrent, firstFrame, renderScreen, type ScreenSession } from "./render"
import "./screen-panel.css"

const initial: Quad = [
  { x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 },
  { x: 0.8, y: 0.8 }, { x: 0.2, y: 0.8 },
]
const unit = (n: number) => Math.max(0, Math.min(1, n))

export function ScreenPanel({ session, onClose }: { session: ScreenSession; onClose: () => void }) {
  const { zh } = session
  const [corners, setCorners] = useState<Quad>(initial)
  const [file, setFile] = useState<File>()
  const [still, setStill] = useState<HTMLCanvasElement>()
  const [phase, setPhase] = useState<"edit" | "render" | "ready" | "apply">("edit")
  const [result, setResult] = useState<File>()
  const [error, setError] = useState("")
  const [progress, setProgress] = useState(0)
  const canvas = useRef<HTMLCanvasElement>(null)
  const task = useRef<AbortController | null>(null)
  const editing = phase === "edit"
  const valid = validQuad(corners)

  useEffect(() => {
    const controller = new AbortController()
    firstFrame(session, controller.signal).then(image => {
      if (!controller.signal.aborted) setStill(image)
    }).catch(reason => {
      if (!controller.signal.aborted) setError(String(reason))
    })
    return () => {
      controller.abort()
      task.current?.abort()
    }
  }, [session])

  useEffect(() => {
    if (still && editing) canvas.current?.getContext("2d")?.drawImage(still, 0, 0)
  }, [still, editing])

  function move(index: number, dx: number, dy: number) {
    setError("")
    setCorners(points => points.map((p, i) =>
      index === i ? { x: unit(p.x + dx), y: unit(p.y + dy) } : p) as Quad)
  }

  function drag(i: number, event: PointerEvent<HTMLButtonElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    const bounds = canvas.current?.getBoundingClientRect()
    if (!bounds) return
    const x = unit((event.clientX - bounds.left) / bounds.width)
    const y = unit((event.clientY - bounds.top) / bounds.height)
    setCorners(points => points.map((p, j) => i === j ? { x, y } : p) as Quad)
    setError("")
  }

  async function run() {
    if (!file || task.current) return
    const controller = new AbortController()
    task.current = controller
    setError("")
    try {
      if (phase === "ready" && result) {
        setPhase("apply")
        assertCurrent(session, controller.signal)
        await session.commit(result, controller.signal)
        if (!controller.signal.aborted) onClose()
      } else {
        setPhase("render")
        setProgress(0)
        const rendered = await renderScreen(session, corners, file, controller.signal, (fraction, frame) => {
          const target = canvas.current
          if (target && !controller.signal.aborted) {
            target.getContext("2d")?.drawImage(frame, 0, 0, target.width, target.height)
            setProgress(Math.round(unit(fraction) * 100))
          }
        })
        assertCurrent(session, controller.signal)
        setResult(rendered)
        setPhase("ready")
      }
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : String(reason))
        setPhase("edit")
        setResult(undefined)
      }
    } finally {
      task.current = null
    }
  }

  return <div className="screen-panel">
    <p>{zh
      ? "按左上、右上、右下、左下顺序拖动四角。用方向键微调，选择有明显纹理的屏幕边角。"
      : "Drag the four corners clockwise from top left. Pick detailed edges. Use arrow keys to fine-tune."}</p>
    {still && <div className="screen-frame">
      <canvas ref={canvas} width={still.width} height={still.height} />
      {editing && <>
        <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
          <polygon points={corners.map(p => `${p.x},${p.y}`).join(" ")}
            vectorEffect="non-scaling-stroke" strokeWidth="2" stroke={valid ? "#42d6f8" : "#f36d63"} fill="none" />
        </svg>
        {corners.map((point, i) => <button type="button" className="screen-point" key={i}
          aria-label={zh ? `角点 ${i + 1}` : `Corner ${i + 1}`}
          style={{ left: `${100 * point.x}%`, top: `${100 * point.y}%` }}
          onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={e => drag(i, e)}
          onKeyDown={e => {
            const dx = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft")
            const dy = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp")
            if (dx || dy) {
              e.preventDefault()
              e.stopPropagation()
              move(i, dx / still.width, dy / still.height)
            }
          }}>{i + 1}</button>)}
      </>}
    </div>}
    <label>{zh ? "替换图片或视频（循环播放，静音）" : "Replacement image or video (looped, muted)"}
      <input type="file" accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime" disabled={!editing}
        onChange={e => { setFile(e.target.files?.[0]); setError("") }} />
    </label>
    <p role="status">{phase === "render" ? (zh ? "正在跟踪 " : "Tracking ") + progress + "%"
      : phase === "apply" ? (zh ? "正在保存…" : "Saving…")
      : phase === "ready" ? (zh ? "跟踪完成，正在显示末帧。应用后可一次撤销。" : "Last frame shown. Apply in one undoable step.")
      : !valid ? (zh ? "四角交叉或面积过小" : "Corners crossed or too close")
      : still ? (zh ? "保留原片段声音。跟踪丢失时停止，不会改动片段。" : "Keeps source audio. Tracking loss stops the operation without editing the clip.")
      : (zh ? "正在读取首帧…" : "Reading first frame…")}</p>
    {error && <p role="alert">{error}</p>}
    <div className="screen-actions">
      <button type="button" onClick={() => { task.current?.abort(); onClose() }}>{zh ? "取消" : "Cancel"}</button>
      {phase === "ready" && <button type="button" onClick={() => { setPhase("edit"); setResult(undefined) }}>{zh ? "重新选点" : "Adjust"}</button>}
      <button type="button" disabled={!still || !valid || !file || (!editing && phase !== "ready")} onClick={() => void run()}>
        {phase === "ready" || phase === "apply" ? (zh ? "应用替换" : "Apply replacement") : (zh ? "跟踪并预览" : "Track and preview")}
      </button>
    </div>
  </div>
}
