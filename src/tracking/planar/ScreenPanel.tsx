import { useT } from '../../i18n/locale';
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
  const t = useT()
  const [corners, setCorners] = useState<Quad>(initial)
  const [file, setFile] = useState<File>()
  const [still, setStill] = useState<HTMLCanvasElement>()
  const [phase, setPhase] = useState<"edit" | "render" | "ready" | "apply">("edit")
  const [result, setResult] = useState<File>()
  const [error, setError] = useState("")
  const [progress, setProgress] = useState(0)
  const picker = useRef<HTMLInputElement>(null)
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

  return <>
    <div className="screen-panel">
      <p>{t('按左上、右上、右下、左下顺序拖动四角。用方向键微调，选择有明显纹理的屏幕边角。')}</p>
      {still && <div className="screen-frame">
        <canvas ref={canvas} width={still.width} height={still.height} />
        {editing && <>
          <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
            <polygon points={corners.map(p => `${p.x},${p.y}`).join(" ")}
              vectorEffect="non-scaling-stroke" strokeWidth="2" stroke={valid ? "var(--cc-accent)" : "var(--cc-danger)"} fill="none" />
          </svg>
          {corners.map((point, i) => <button type="button" className="screen-point" key={i}
            aria-label={t('角点 {n}', { n: i + 1 })}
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
      <div className="screen-file">
        <span>{t('替换图片或视频（循环播放，静音）')}</span>
        <button type="button" disabled={!editing} onClick={() => picker.current?.click()}>{t('选择文件')}</button>
        {file && <span className="screen-filename" title={file.name}>{file.name}</span>}
        <input hidden ref={picker} type="file" accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime" disabled={!editing}
          onChange={e => { setFile(e.target.files?.[0]); setError("") }} />
      </div>
      <p role="status">{phase === "render" ? t('正在跟踪 {n}%', { n: progress })
        : phase === "apply" ? (t('正在保存…'))
        : phase === "ready" ? (t('跟踪完成，正在显示末帧。应用后可一次撤销。'))
        : !valid ? (t('四角交叉或面积过小'))
        : still ? (t('保留原片段声音。跟踪丢失时停止，不会改动片段。'))
        : (t('正在读取首帧…'))}</p>
      {error && <p role="alert">{error}</p>}
    </div>
    <footer><div className="screen-actions">
      <button type="button" onClick={() => { task.current?.abort(); onClose() }}>{t('取消')}</button>
      {phase === "ready" && <button type="button" onClick={() => { setPhase("edit"); setResult(undefined) }}>{t('重新选点')}</button>}
      <button type="button" className="primary" disabled={!still || !valid || !file || (!editing && phase !== "ready")} onClick={() => void run()}>
        {phase === "ready" || phase === "apply" ? (t('应用替换')) : (t('跟踪并预览'))}
      </button>
    </div></footer>
  </>
}
