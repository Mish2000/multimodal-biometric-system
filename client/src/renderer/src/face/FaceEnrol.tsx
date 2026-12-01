// The face's enrolment (H17, H48) in Light Table 3, flow 4 (H22, 2026-12-01), as the fingerprint's is (flow 3): the
// column says what happens now, and the stage is the camera's glass over a tray of the kept images. The glass is the
// face page's ring grown into the camera. Each taken image is held on the glass while the server checks it; a kept one's
// face, as SFace sees it, lifts from where it lay in the picture and flies to its place in the tray. Once three have
// passed, they are sent together: how alike each two are is an arc between their places, in the mark's colour above the
// threshold and in ink below it, and the three that match light together before the stored enrolment takes over. When
// no three match, the tray makes room for one more image, up to six kept or twelve taken (H33's rule, H48).
import { motion } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ApiResult, FaceCheckResult, FaceEnrolmentAnswer, FaceMethod, FacePair, FaceSaved } from '../../../shared/bridge'
import { PairTray } from '../embedding/Tray'
import { similarityText } from '../embedding/values'
import { move } from '../fingerprint/flow'
import { ScanHead, ScanLayout } from '../fingerprint/Scan'
import { InfoTip } from '../motion/parts'
import { EASE, instant, ms, tween, useReduced } from '../motion/time'
import { errorText } from '../texts'
import { useSession } from '../session'
import { Notice } from '../ui/Notice'
import { CameraGlass, CameraMenu } from './CameraGlass'
import type { CameraControl, LiveGuide, TakenBox } from './CameraView'
import { FaceChecks, refusalOf } from './checks'
import { useCameras } from './useCameras'

export const MOST_TAKEN = 12 // images taken in one enrolment, kept or not (as H33's captures)
/** Where a kept face flies from the tray to the stored enrolment. */
export const storedPlate = (placement: number): string => `face-plate-${placement}`

export interface KeptImage {
  number: number // in the order kept, from 1, as the server numbers them
  image: string
  capturedAt: string
  aligned: string
}

const LAND_AFTER = 640 // a kept face rests on the glass, then flies to its place
const LIT_FOR = 900 // the three that match stay lit this long before the stored enrolment takes over

type Phase = 'live' | 'checking' | 'saving' | 'lit' | 'failed'

export function FaceEnrol({ method, onSaved, onLeave }: {
  method: FaceMethod
  onSaved(saved: FaceSaved, kept: KeptImage[]): void
  onLeave(): void
}) {
  const { call, t, language } = useSession()
  const f = t.face
  const e = f.enrolment
  const reduced = useReduced()
  const choice = useCameras()
  const [attempt, setAttempt] = useState(0)
  const [kept, setKept] = useState<KeptImage[]>([])
  const [landing, setLanding] = useState<{ image: KeptImage; box: TakenBox | null } | null>(null)
  const [taken, setTaken] = useState(0)
  const [phase, setPhase] = useState<Phase>('live')
  const [guide, setGuide] = useState<LiveGuide | 'problem'>(null)
  const [frozen, setFrozen] = useState<string | null>(null)
  const [refusal, setRefusal] = useState<FaceCheckResult | null>(null)
  const [pairs, setPairs] = useState<FacePair[]>([])
  const [slots, setSlots] = useState(method.images)
  const [another, setAnother] = useState(false)
  const [saved, setSaved] = useState<FaceSaved | null>(null)
  const [failure, setFailure] = useState('')
  const control = useRef<CameraControl>(null)
  const takeButton = useRef<HTMLButtonElement>(null)
  const litAt = useRef<number | null>(null)

  useEffect(() => {
    takeButton.current?.focus({ preventScroll: true })
  }, [attempt])

  function fail(code: string, result?: ApiResult) {
    setPhase('failed')
    setFailure(f.errors[code] ?? (result ? errorText(result, t) : t.unexpected))
  }

  async function sendAll(all: KeptImage[]) {
    setPhase('saving')
    const enrolled = await call<FaceEnrolmentAnswer>('enrolFace', {
      images: all.map((item) => ({ image: item.image, captured_at: item.capturedAt })),
    })
    if (!enrolled.ok) return fail(enrolled.error, enrolled)
    if (enrolled.data.status === 'saved') {
      setPairs((before) => merged(before, enrolled.data.pairs))
      setSaved(enrolled.data)
      setPhase('lit')
      return
    }
    setPairs((before) => merged(before, enrolled.data.pairs))
    if (enrolled.data.status === 'failed') return fail(enrolled.data.error)
    setAnother(true)
    setSlots(Math.min(method.most_kept, all.length + 1))
    setPhase('live')
  }

  async function check(image: string, capturedAt: string, box: TakenBox | null) {
    const count = taken + 1
    setTaken(count)
    setFrozen(image)
    setRefusal(null)
    setPhase('checking')
    const answer = await call<FaceCheckResult>('checkFace', { image })
    if (!answer.ok) return fail(answer.error, answer)
    if (!answer.data.passed || answer.data.aligned === null) {
      setRefusal(answer.data)
      if (count >= MOST_TAKEN) return fail('too_many_images')
      setPhase('live')
      return
    }
    setLanding({ image: { number: kept.length + (landing ? 1 : 0) + 1, image, capturedAt, aligned: answer.data.aligned }, box })
    setPhase('live')
  }

  // A kept face flies to its place once it has rested on the glass; with three or more, the images are sent.
  useEffect(() => {
    if (landing === null) return
    const timer = window.setTimeout(() => {
      const all = [...kept, landing.image]
      setKept(all)
      setLanding(null)
      setFrozen(null)
      if (all.length >= method.images) void sendAll(all)
      else if (taken >= MOST_TAKEN) fail('too_many_images')
    }, ms(reduced ? 240 : LAND_AFTER))
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landing])

  useLayoutEffect(() => {
    if (phase === 'lit' && litAt.current === null) litAt.current = performance.now()
  }, [phase])
  // The stored enrolment takes over once the three that match have been seen lit.
  useEffect(() => {
    if (saved === null || phase !== 'lit') return
    const wait = Math.max(0, (litAt.current ?? 0) + ms(LIT_FOR) - performance.now())
    const timer = window.setTimeout(() => onSaved(saved, kept), wait)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saved, phase])

  const restart = () => move('side', () => {
    setAttempt((value) => value + 1)
    setKept([])
    setLanding(null)
    setTaken(0)
    setPairs([])
    setSlots(method.images)
    setAnother(false)
    setSaved(null)
    setFailure('')
    setRefusal(null)
    setFrozen(null)
    setPhase('live')
    litAt.current = null
  })

  const count = kept.length + (landing ? 1 : 0)
  const total = Math.max(method.images, Math.min(count + 1, method.most_kept))
  const busy = phase !== 'live' || landing !== null
  const title = phase === 'failed' ? e.stopped
    : phase === 'saving' ? e.comparing
    : phase === 'lit' ? e.enrolled
    : phase === 'checking' ? e.checking
    : guide === 'problem' ? f.capture.noCamera
    : guide === null ? f.capture.opening
    : f.guideTitle[guide] ?? ''
  const line = phase === 'failed' ? undefined
    : phase === 'lit' ? e.matched
    : phase === 'saving' ? undefined
    : refusal !== null && phase === 'live' ? refusalOf(refusal.checks, t)
    : landing !== null ? e.kept(landing.image.number)
    : another ? e.another
    : e.imageOf(Math.min(count + 1, total), total)
  const step = phase === 'lit' ? 2 : phase === 'saving' ? 1 : 0
  const trio = saved?.samples.map((sample) => sample.placement) ?? null

  return (
    <ScanLayout className="enrol face-enrol" column={<>
      <ScanHead eyebrow={`${e.eyebrow} · ${t.modalities.face}`} steps={e.steps} label={e.eyebrow} current={phase === 'failed' ? -1 : step}
        reached={(index) => index < step} title={title} line={line} />
      {phase === 'failed' && <Notice tone="alert" role="alert">{failure}</Notice>}
      <div className="flow__actions">
        {phase === 'failed' ? (
          <>
            <button type="button" className="primary" onClick={restart}>{f.tryAgain}</button>
            <button type="button" className="quiet" onClick={onLeave}>{f.back}</button>
          </>
        ) : (
          <>
            <button ref={takeButton} type="button" className="primary" disabled={busy || guide !== 'ready'}
              onClick={() => control.current?.take()}>{f.capture.take}</button>
            <button type="button" className="quiet" disabled={phase === 'saving' || phase === 'lit'} onClick={onLeave}>{f.cancel}</button>
            <CameraMenu choice={choice} />
          </>
        )}
        <InfoTip label={e.about}>
          <p className="popover__text">{e.rule(method.threshold)}</p>
          <p className="popover__text">{e.between}</p>
        </InfoTip>
      </div>
    </>} stage={
      <div className="enrol-stage face-enrol__stage" data-lit={phase === 'lit' ? 'yes' : undefined}>
        <div className="face-stage__glass">
          <CameraGlass key={attempt} choice={choice} busy={busy} minimumWidth={method.width_minimum} control={control} onGuide={setGuide}
            state={phase === 'checking' ? 'checking' : refusal !== null && phase === 'live' && landing === null ? 'refused' : 'live'}
            frozen={phase === 'checking' || landing !== null ? frozen : null}
            overlay={landing !== null ? <Kept image={landing.image} box={landing.box} reduced={reduced} /> : null}
            onTaken={(image, at, box) => void check(image, at, box ?? null)} />
          {refusal !== null && phase === 'live' && landing === null && (
            <InfoTip label={f.capture.checks} align="end" className="scan-plate__info"><FaceChecks checks={refusal.checks} /></InfoTip>
          )}
        </div>
        <PairTray slots={slots} rtl={language === 'he'} reduced={reduced} lit={phase === 'lit'} trio={trio} pairs={pairs}
          kept={kept.map((item) => ({ placement: item.number, plate: <img className="face-plate" src={`data:image/png;base64,${item.aligned}`} alt="" /> }))}
          flight={(placement) => `face-kept-${placement}`} shared={storedPlate}
          label={e.tray} slotLabel={(placement, isKept) => (isKept ? e.slotKept(placement) : e.slot(placement))}
          pairLabel={(pair) => e.pair(pair.reference, pair.probe, similarityText(pair.score), pair.accepted)} />
      </div>
    } />
  )
}

// The pairs an answer reports, with those of earlier answers that it does not repeat.
function merged(before: FacePair[], now: FacePair[]): FacePair[] {
  const key = (pair: FacePair) => `${pair.reference}-${pair.probe}`
  const fresh = new Map(now.map((pair) => [key(pair), pair]))
  return [...before.filter((pair) => !fresh.has(key(pair))), ...now]
}

// A kept face on the glass, where it lay in the picture; it shares its layout with its place in the tray, so it flies.
function Kept({ image, box, reduced }: { image: KeptImage; box: TakenBox | null; reduced: boolean }) {
  const side = box ? Math.max(box.width, box.height * 9 / 16) : 0.3
  const style = box
    ? { left: `${(box.x + box.width / 2) * 100}%`, top: `${(box.y + box.height / 2) * 100}%`, width: `${side * 100}%` }
    : { left: '50%', top: '50%', width: '30%' }
  return (
    <motion.div className="glass-landing glass-landing--kept" layoutId={`face-kept-${image.number}`} style={style}
      transition={reduced ? instant : tween(420, EASE.inOut)}
      initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }}>
      <img className="face-plate" src={`data:image/png;base64,${image.aligned}`} alt="" />
    </motion.div>
  )
}
