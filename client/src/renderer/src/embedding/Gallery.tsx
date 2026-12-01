// Identification's gallery for the face and the voice (H50, H56) in Light Table 3, flow 4 (H22, 2026-12-01): a small
// anonymous plate per enrolment, never anyone's sample (H18). While the search is answered the plates are passed over in
// turn (600 ms); on a result that shows none of the caller's own samples, the gallery rests with its leader marked.
import { motion } from 'motion/react'
import { D, tween } from '../motion/time'

/** The pass over the gallery (H50). */
export const PASS = 600
const PLATES = 30

export function Passing({ enrolments }: { enrolments: number }) {
  const shown = Math.min(enrolments, PLATES)
  return (
    <motion.div className="sample-gallery" aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: tween(D.enter) }}>
      <div className="gallery">
        {Array.from({ length: shown }, (_, index) => (
          <span key={index} className="gallery__plate is-passing" style={{ ['--at' as string]: `${(index / shown) * PASS}ms` }} />
        ))}
        {enrolments > PLATES && <span className="gallery__more">+{enrolments - PLATES}</span>}
      </div>
    </motion.div>
  )
}

/** The gallery at rest: the leader's plate marked. */
export function GalleryAtRest({ enrolments }: { enrolments: number }) {
  return (
    <div className="sample-gallery is-done" aria-hidden="true">
      <div className="gallery">
        {Array.from({ length: Math.min(enrolments, PLATES) }, (_, index) => (
          <span key={index} className={index === 0 ? 'gallery__plate is-done is-leader' : 'gallery__plate is-done'} />
        ))}
      </div>
    </div>
  )
}
