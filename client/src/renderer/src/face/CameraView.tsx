// H48: one camera's live view. The picture is mirrored, as people expect of a camera that faces them; a small
// copy of a frame goes to the server about five times a second, and the face it finds is drawn over the view.
// The image the user takes is the camera's own frame, unmirrored, as a PNG. Nothing is stored here.
import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type Ref } from 'react'
import type { FaceBox, FaceDetection } from '../../../shared/bridge'
import { useSession } from '../session'
import { Notice } from '../ui/Notice'
import { FLAT_SAMPLES, guidance, looksCovered, lumaSpread, type Camera, type Guidance } from './camera'

/** Where the face lay in the view when the image was taken, as fractions of the view as it is shown (mirrored). */
export interface TakenBox { x: number; y: number; width: number; height: number }
/** The glass's own take (Light Table 3, flow 4): its button is in the column, not under the view. */
export interface CameraControl { take(): void }
export type LiveGuide = Guidance | 'unavailable' | null

// The face's box in the view as shown: the picture covers its box and is mirrored (flow 4, 2026-12-01).
function shownBox(face: FaceBox, element: HTMLVideoElement): TakenBox | undefined {
  const { videoWidth, videoHeight, clientWidth, clientHeight } = element
  if (videoWidth === 0 || clientWidth === 0 || clientHeight === 0) return undefined
  const scale = Math.max(clientWidth / videoWidth, clientHeight / videoHeight)
  const [x, y, w, h] = face.box
  const left = (clientWidth - videoWidth * scale) / 2 + x * scale
  const top = (clientHeight - videoHeight * scale) / 2 + y * scale
  return { x: (clientWidth - left - w * scale) / clientWidth, y: top / clientHeight, width: (w * scale) / clientWidth, height: (h * scale) / clientHeight }
}

const LIVE_WIDTH = 320 // the small copy sent to find the face; YuNet finds faces of a few pixels
const LIVE_PAUSE_MS = 150
const VIDEO = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }

export type CameraProblem = 'busy' | 'denied' | 'failed'

interface Props {
  camera: Camera
  busy: boolean // the page is waiting for the server, so no image is taken
  minimumWidth: number
  onTaken(image: string, capturedAt: string, box?: TakenBox): void
  onCovered(): void
  onEnded(): void
  onProblem(problem: CameraProblem): void
  /** Flow 4: only the picture and the found face, for the glass; the guidance goes to the column's headline. */
  bare?: boolean | undefined
  onGuide?: ((guide: LiveGuide) => void) | undefined
  control?: Ref<CameraControl> | undefined
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function problemOf(error: unknown): CameraProblem {
  const name = (error as { name?: string } | null)?.name
  if (name === 'NotReadableError' || name === 'AbortError') return 'busy'
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied'
  return 'failed'
}

export function CameraView({ camera, busy, minimumWidth, onTaken, onCovered, onEnded, onProblem, bare = false, onGuide, control }: Props) {
  const { call, t } = useSession()
  const f = t.face
  const video = useRef<HTMLVideoElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const [started, setStarted] = useState(false)
  const [faces, setFaces] = useState<FaceBox[]>([])
  const [live, setLive] = useState<Guidance | 'unavailable' | null>(null)
  // The latest handlers, for what the camera and the live loop report after the camera was opened.
  const reportCovered = useEffectEvent(() => onCovered())
  const reportEnded = useEffectEvent(() => onEnded())
  const reportProblem = useEffectEvent((problem: CameraProblem) => onProblem(problem))

  // The camera: opened for this view, stopped when the view goes. Another camera is another view (its key), which
  // starts afresh.
  useEffect(() => {
    let active = true
    let stream: MediaStream | null = null
    const shown = video.current // the element the stream is shown in, released again in the cleanup
    navigator.mediaDevices
      .getUserMedia({ video: { deviceId: { exact: camera.deviceId }, ...VIDEO }, audio: false })
      .then(async (opened) => {
        if (!active) {
          opened.getTracks().forEach((track) => track.stop())
          return
        }
        stream = opened
        const track = opened.getVideoTracks()[0]
        track?.addEventListener('ended', () => {
          if (active) reportEnded()
        })
        const element = video.current
        if (element === null) return
        element.srcObject = opened
        await element.play().catch(() => undefined)
        if (active) setStarted(true)
      })
      .catch((error: unknown) => {
        if (active) reportProblem(problemOf(error))
      })
    return () => {
      active = false
      stream?.getTracks().forEach((track) => track.stop())
      if (shown) shown.srcObject = null
    }
  }, [camera.deviceId])

  // The live loop: a small frame to the server, one at a time; its first frames also show a covered lens.
  useEffect(() => {
    if (!started) return
    let active = true
    const small = document.createElement('canvas')
    const context = small.getContext('2d', { willReadFrequently: true })
    const spreads: number[] = []
    void (async () => {
      while (active) {
        const element = video.current
        if (context === null || element === null || element.videoWidth === 0) {
          await pause(LIVE_PAUSE_MS)
          continue
        }
        small.width = LIVE_WIDTH
        small.height = Math.round((LIVE_WIDTH * element.videoHeight) / element.videoWidth)
        context.drawImage(element, 0, 0, small.width, small.height)
        if (spreads.length < FLAT_SAMPLES) {
          spreads.push(lumaSpread(context.getImageData(0, 0, small.width, small.height).data))
          if (looksCovered(spreads)) {
            reportCovered()
            return
          }
        }
        const image = small.toDataURL('image/jpeg', 0.8).split(',')[1] ?? ''
        const answer = await call<FaceDetection>('detectFace', { image })
        if (!active) return
        if (answer.ok) {
          const scale = element.videoWidth / answer.data.width
          const found = answer.data.faces.map((face) => ({
            ...face,
            box: face.box.map((value) => value * scale) as FaceBox['box'],
            landmarks: face.landmarks.map(([x, y]) => [x * scale, y * scale] as [number, number]),
          }))
          setFaces(found)
          setLive(guidance(found, element.videoWidth, element.videoHeight, minimumWidth))
        } else {
          setFaces([])
          setLive('unavailable')
        }
        await pause(LIVE_PAUSE_MS)
      }
    })()
    return () => {
      active = false
    }
  }, [started, call, minimumWidth])

  // The found face, drawn in the frame's own pixels; the overlay is mirrored with the picture.
  useEffect(() => {
    const canvas = overlay.current
    const element = video.current
    const context = canvas?.getContext('2d')
    if (!canvas || !element || !context || element.videoWidth === 0) return
    canvas.width = element.videoWidth
    canvas.height = element.videoHeight
    context.clearRect(0, 0, canvas.width, canvas.height)
    const style = getComputedStyle(canvas)
    context.lineWidth = Math.max(2, canvas.width / 320)
    for (const face of faces) {
      // The found face in the mark's colour once it can be taken, in second ink while it cannot yet (H22).
      context.strokeStyle =
        live === 'ready' ? style.getPropertyValue('--mark').trim() || '#0c97a6' : style.getPropertyValue('--ink-2').trim() || '#555a86'
      context.fillStyle = context.strokeStyle
      const [x, y, w, h] = face.box
      context.strokeRect(x, y, w, h)
      for (const [px, py] of face.landmarks) {
        context.beginPath()
        context.arc(px, py, context.lineWidth * 1.5, 0, 2 * Math.PI)
        context.fill()
      }
    }
  }, [faces, live])

  function take() {
    const element = video.current
    if (element === null || element.videoWidth === 0) return
    const frame = document.createElement('canvas')
    frame.width = element.videoWidth
    frame.height = element.videoHeight
    frame.getContext('2d')?.drawImage(element, 0, 0)
    const face = faces.length === 1 ? faces[0] : undefined
    onTaken(frame.toDataURL('image/png').split(',')[1] ?? '', new Date().toISOString(), face ? shownBox(face, element) : undefined)
  }

  const ready = live === 'ready' && !busy
  const reportGuide = useEffectEvent((guide: LiveGuide) => onGuide?.(guide))
  useEffect(() => {
    reportGuide(live)
  }, [live])
  useImperativeHandle(control, () => ({
    take: () => {
      if (live === 'ready' && !busy) take()
    },
  }))
  if (bare)
    return (
      <>
        <video ref={video} muted playsInline aria-label={f.camera} />
        <canvas ref={overlay} aria-hidden="true" />
      </>
    )
  return (
    <div className="camera">
      <div className="camera-view">
        <video ref={video} muted playsInline aria-label={f.camera} />
        <canvas ref={overlay} aria-hidden="true" />
        {!started && <p className="camera-status">{f.starting}</p>}
      </div>
      <div className="guidance" role="status" aria-live="polite">
        <Notice tone={live === null ? 'busy' : 'live'}>{live === null ? f.starting : f.guide[live] ?? ''}</Notice>
      </div>
      <div className="actions">
        <button type="button" className="primary" disabled={!ready} onClick={take}>
          {f.take}
        </button>
      </div>
    </div>
  )
}
