// The camera's glass (Light Table 3, flow 4, H22, 2026-12-01): the face screens' stage holds the live view as a glass,
// mirrored as people expect of a camera that faces them, with the face YuNet finds drawn over it (H48). What happens now
// is the column's headline, and the image is taken from the column's pill. The glass is the face page's ring grown into
// the camera (FACE_GLASS), and what the camera cannot do is said on the glass itself, with the way out. The camera's own
// pill lists the cameras when there are several, the chosen one first (H48's order).
import { useEffect, useEffectEvent, useState, ViewTransition, type ReactNode, type Ref } from 'react'
import { PillMenu } from '../embedding/controls'
import { useSession } from '../session'
import type { Camera } from './camera'
import { CameraView, type CameraControl, type CameraProblem, type LiveGuide, type TakenBox } from './CameraView'
import type { Cameras } from './useCameras'

/** The face page's ring, the enrolment's and the capture's glass: one element that grows from one into the other. */
export const FACE_GLASS = 'face-glass'

export function CameraGlass({ choice, busy, minimumWidth, onTaken, onGuide, control, frozen, overlay, state, name = FACE_GLASS }: {
  choice: Cameras
  busy: boolean
  minimumWidth: number
  onTaken(image: string, capturedAt: string, box?: TakenBox): void
  onGuide(guide: LiveGuide | 'problem'): void
  control: Ref<CameraControl>
  /** The image just taken, held on the glass while it is checked. */
  frozen?: string | null | undefined
  /** What lies over the picture: the face just kept, before it flies. */
  overlay?: ReactNode
  state?: 'live' | 'checking' | 'refused' | undefined
  /** The element it grows from and into: the face page's ring, or the combined test's glass (flow 5). */
  name?: string | undefined
}) {
  const { t } = useSession()
  const f = t.face
  const g = f.glass
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState<{ camera: string; text: string } | null>(null)

  function lost(camera: Camera, text: string) {
    setNotice(text)
    setProblem(null)
    choice.markCovered(camera)
  }
  function refused(camera: Camera, kind: CameraProblem) {
    setProblem({ camera: camera.key, text: kind === 'busy' ? f.cameraBusy : kind === 'denied' ? f.cameraDenied : f.cameraFailed })
    onGuide('problem')
  }
  const retry = () => {
    setNotice('')
    setProblem(null)
    choice.retry()
  }

  const current = choice.current
  let content: ReactNode
  let message = ''
  if (choice.cameras === null) message = f.starting
  else if (current === null) {
    message = choice.cameras.some((camera) => camera.builtIn) && !choice.cameras.some((camera) => !camera.builtIn) ? f.lidClosed : f.noCamera
  } else if (problem !== null && problem.camera === current.key) message = problem.text
  else
    content = (
      <CameraView key={current.deviceId} camera={current} busy={busy} minimumWidth={minimumWidth} bare control={control}
        onGuide={onGuide} onTaken={onTaken}
        onCovered={() => lost(current, f.covered(current.name))}
        onEnded={() => lost(current, f.disconnected(current.name))}
        onProblem={(kind) => refused(current, kind)} />
    )
  const stuck = content === undefined && choice.cameras !== null
  // No camera can be used: the column's headline says so, as it does for a camera that refuses.
  const report = useEffectEvent(() => onGuide('problem'))
  useEffect(() => {
    if (stuck) report()
  }, [stuck])

  return (
    <div className="camera-glass" data-state={stuck ? 'problem' : (state ?? 'live')}>
      <ViewTransition name={name} share="vt-plate" enter="vt-fade" exit="vt-fade" default="none">
        <div className="camera-glass__frame">
          {content}
          {frozen && <img className="camera-glass__frozen" src={`data:image/png;base64,${frozen}`} alt="" />}
          {overlay}
          {message !== '' && (
            <div className="camera-glass__message" role={stuck ? 'alert' : 'status'}>
              <p>{message}</p>
              {stuck && <button type="button" className="secondary small" onClick={retry}>{g.retry}</button>}
            </div>
          )}
          {notice !== '' && content !== undefined && <p className="camera-glass__notice" role="status">{notice}</p>}
        </div>
      </ViewTransition>
    </div>
  )
}

/** The camera's pill: shown when more than one camera can be used; the menu marks the one in use. */
export function CameraMenu({ choice }: { choice: Cameras }) {
  const { t } = useSession()
  const f = t.face
  const current = choice.current
  if (choice.usable.length < 2 || current === null) return null
  return (
    <PillMenu className="quiet small camera-pill" label={current.name} ariaLabel={f.glass.cameraOf(current.name)}
      items={choice.usable.map((camera) => ({ key: camera.key, label: camera.name, detail: camera.builtIn ? f.builtIn : undefined,
        current: camera.key === current.key }))}
      onChoose={(key) => {
        const camera = choice.usable.find((each) => each.key === key)
        if (camera && camera.key !== current.key) choice.pick(camera)
      }} />
  )
}
