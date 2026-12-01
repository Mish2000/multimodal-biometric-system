// The stored face enrolment (H17, H25, H48) in Light Table 3, flow 4 (H22, 2026-12-01): the three kept faces, as SFace
// sees them, fly from the enrolment's tray to their plates here, and each plate's ring is drawn from its own template's
// 128 values, outwards for a positive value and inwards for a negative one. How alike each two are, what was not kept and
// what is stored, sealed, are behind the info control. The page keeps it only while this screen is open.
import { useEffect, useRef, useState, ViewTransition } from 'react'
import type { FaceSaved } from '../../../shared/bridge'
import { ValueRing } from '../embedding/rings'
import { similarityText } from '../embedding/values'
import { viewTransitionDone } from '../fingerprint/flow'
import { InfoRows, InfoTip } from '../motion/parts'
import { useReduced } from '../motion/time'
import { useSession } from '../session'
import { storedPlate } from './FaceEnrol'

export function FaceStored({ saved, onDone }: { saved: FaceSaved; onDone(): void }) {
  const { t } = useSession()
  const f = t.face
  const s = f.storedView
  const reduced = useReduced()
  const [drawing, setDrawing] = useState(false)
  const done = useRef<HTMLButtonElement>(null)
  const length = saved.templates[0]?.embedding_length ?? 0

  // The rings draw once the faces have landed on their plates.
  useEffect(() => {
    let active = true
    void viewTransitionDone().then(() => {
      if (active) setDrawing(!reduced)
    })
    done.current?.focus({ preventScroll: true })
    return () => { active = false }
  }, [reduced])

  const valuesOf = (sampleId: string) => saved.templates.find((template) => template.sample_id === sampleId)?.values ?? []
  return (
    <section className="flow face-stored">
      <div className="flow__column">
        <p className="eyebrow">{s.eyebrow} · {t.modalities.face}</p>
        <h1 className="flow__title">{s.title}</h1>
        <p className="lead flow__line">{s.line(saved.samples.length, length)}</p>
        <div className="flow__actions">
          <button ref={done} type="button" className="primary" onClick={onDone}>{f.done}</button>
          <InfoTip label={s.about}>
            <InfoRows rows={saved.pairs.map((pair) => [
              s.pair(pair.reference, pair.probe),
              <span key="score"><bdi dir="ltr">{similarityText(pair.score)}</bdi> {pair.accepted ? f.above : f.notAbove}</span>,
            ])} />
            {saved.not_kept.length > 0 && <p className="popover__text">{f.notKept(saved.not_kept.join(', '))}</p>}
            {saved.enrolment.replaced_previous && <p className="popover__text">{f.replacedPrevious}</p>}
            <p className="popover__text">{f.stored(saved.samples.length, length)}</p>
            <p className="popover__text">{f.alignedNote}</p>
          </InfoTip>
        </div>
      </div>
      <div className="flow__stage">
        <ol className="stored-plates" aria-label={s.plates}>
          {saved.samples.map((sample, index) => (
            <li key={sample.id} className="stored-plate">
              <ValueRing values={valuesOf(sample.id)} drawing={drawing} delay={index * 60} className={drawing || reduced ? 'is-shown' : undefined} />
              <ViewTransition name={storedPlate(sample.placement)} share="vt-plate" default="none">
                <img className="face-plate stored-plate__face" src={`data:image/png;base64,${sample.aligned}`} alt={f.image(sample.placement)} />
              </ViewTransition>
              <span className="stored-plate__number" aria-hidden="true">{sample.placement}</span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
