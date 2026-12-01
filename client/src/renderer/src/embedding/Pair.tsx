// The pair of a face's or a voice's 1:1 result in Light Table 3, flow 4 (H22, 2026-12-01): the new sample and the closest
// enrolled one, each inside the ring of its own values, and between them the products of the two embeddings swept around
// a ring of their own while their running sum is counted. The figure it reaches is the score, the cosine similarity,
// against the threshold on the rail; the verdict follows. The face's and the voice's results give it their own plates.
import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { D, ms } from '../motion/time'
import { useSession } from '../session'
import { Tag } from '../ui/Tag'
import { ProductRing } from './rings'
import { similarityText } from './values'

const SAVED_AFTER = 1200

/** The toast that says a result was saved: it comes once the moment has played, and goes by itself. */
export function useSavedToast(): number | null {
  const [toast, setToast] = useState<number | null>(null)
  useEffect(() => {
    const shown = window.setTimeout(() => setToast(Date.now()), ms(SAVED_AFTER))
    return () => window.clearTimeout(shown)
  }, [])
  useEffect(() => {
    if (toast === null) return
    const timer = window.setTimeout(() => setToast(null), ms(D.toastStay))
    return () => window.clearTimeout(timer)
  }, [toast])
  return toast
}

/** The rail of a similarity, 0 to 1, with the threshold's tick; its fill is written by the moment. */
function SimilarityRail({ threshold, provisional, fill }: { threshold: number; provisional: boolean; fill: Ref<HTMLElement> }) {
  const { t } = useSession()
  return (
    <div className="match-rail similarity-rail" aria-hidden="true">
      <div className="match-track">
        <div className="match-groove"><i ref={fill} /></div>
        <b style={{ insetInlineStart: `${threshold * 100}%` }} />
      </div>
      <div className="match-ends">
        <span>0</span>
        <span style={{ insetInlineStart: `max(${threshold * 100}%, 6rem)` }}>
          {t.matchAbove(threshold)}
          {provisional && <Tag>{t.fingerprint.provisional}</Tag>}
        </span>
      </div>
    </div>
  )
}

/** The pair and its moment: the two rings, the products swept between them, the verdict when they are summed. */
export function PairMoment({ probe, reference, values, score, threshold, provisional, accepted, verdict, explanation, words, compact = false }: {
  /** The new sample's plate, which may arrive from the glass. */
  probe: ReactNode
  /** The closest enrolled sample's plate. */
  reference: ReactNode
  values: { probe: number[]; reference: number[] }
  score: number
  threshold: number
  provisional: boolean
  accepted: boolean
  verdict: ReactNode
  explanation: string
  /** The figure's word, and what the middle ring says it compares. */
  words: { similarity: string; features: string }
  /** In 1:N the page's own headline says the verdict; the pair keeps only its figure. */
  compact?: boolean | undefined
}) {
  const figure = useRef<HTMLElement>(null)
  const fill = useRef<HTMLElement>(null)
  const [done, setDone] = useState(false)
  return (
    <div className={['match-result pair-result', accepted ? '' : 'below', compact ? 'is-compact' : ''].filter(Boolean).join(' ')}>
      <div className="match-headline">
        {!compact && <h2 className={done ? 'shown' : undefined}>{verdict}</h2>}
        <p className="match-count" aria-hidden="true">
          <strong ref={figure} dir="ltr">0.000</strong>
          <span>{words.similarity}</span>
        </p>
      </div>
      <p className="visually-hidden" role="status">{done ? `${typeof verdict === 'string' ? verdict : ''} ${explanation}` : ''}</p>
      <div className="pair-stage" dir="ltr" data-done={done ? 'yes' : undefined}>
        {probe}
        <ProductRing probe={values.probe} reference={values.reference} score={score}
          onSum={(sum) => {
            if (figure.current) figure.current.textContent = similarityText(sum)
            if (fill.current) fill.current.style.transform = `scaleX(${Math.max(0, Math.min(1, sum))})`
          }}
          onDone={() => setDone(true)}>
          <span className="product-ring__label" dir="auto">{words.features}</span>
        </ProductRing>
        {reference}
      </div>
      <SimilarityRail threshold={threshold} provisional={provisional} fill={fill} />
    </div>
  )
}
