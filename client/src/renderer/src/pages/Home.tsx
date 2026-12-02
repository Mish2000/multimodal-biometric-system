import { useEffect, useLayoutEffect, useState, ViewTransition, type ReactNode } from 'react'
import { Link } from 'react-router'
import { FACE_GLASS } from '../face/CameraGlass'
import { SmallHands } from '../fingerprint/Hands'
import { Arcs, Ring } from '../frame/Emblems'
import { entryIsNew, entryPlayed } from '../frame/firstEntry'
import { knownModalities, knownWeights, rememberModalities, type Modalities } from '../frame/known'
import { FUSION_GLASS } from '../fusion/shared'
import { InfoTip, Waiting } from '../motion/parts'
import { useReduced } from '../motion/time'
import { useSession } from '../session'
import { VOICE_GLASS } from '../voice/MicrophoneGlass'

// The home (H15): a tile per modality opens its screen: the fingerprint (H33), the face (H48), the voice (H54) and the
// combined test of every enrolled modality (H60). In Light Table 3 (H22, 2026-11-30) the home says who is here and one
// line, the rest behind its info control; each tile is one control, its plate showing the modality's state: the
// person's own enrolled fingers on two small hands, which fly into the fingers' screen as it opens, a ring of the
// face's or the voice's values, the combined test's three parts. After each sign-in, once, the fingertips light and the
// rings draw themselves.
export function Home() {
  const { account, call, t } = useSession()
  const reduced = useReduced()
  // What the screens last heard draws the tiles at once; the answer to this screen's own request follows.
  const [modalities, setModalities] = useState<Modalities | null>(() => knownModalities(account?.id))
  const [first] = useState(entryIsNew)

  // Asked for as the screen is placed, not after its change of screen ends (frame/route.ts).
  useLayoutEffect(() => {
    void call<{ modalities: Modalities | null }>('me').then((result) => {
      if (!result.ok) return
      rememberModalities(account?.id, result.data.modalities ?? {})
      setModalities(result.data.modalities ?? {})
    })
  }, [call, account?.id])
  useEffect(() => {
    if (modalities !== null) entryPlayed()
  }, [modalities])

  const fingers = modalities?.fingerprint?.fingers ?? []
  const enrolled = {
    fingerprint: fingers.length > 0,
    face: modalities?.face?.enrolled ?? false,
    voice: modalities?.voice?.enrolled ?? false,
  }
  const ready = enrolled.fingerprint && (enrolled.face || enrolled.voice)

  return (
    <section className="home">
      <div className="home__head">
        <p className="eyebrow">{t.home}</p>
        <h1>
          {t.hello}
          <bdi>{account?.username}</bdi>
        </h1>
        <div className="home__line">
          <p className="lead">{t.homeLine}</p>
          <InfoTip label={t.homeAbout.label}>
            <p className="popover__text">
              {t.homeAbout.before}
              <bdi dir="ltr">1:1</bdi>
              {t.homeAbout.middle}
              <bdi dir="ltr">1:N</bdi>
              {t.homeAbout.after}
            </p>
          </InfoTip>
        </div>
      </div>
      {modalities === null ? (
        <Waiting text={t.loading} />
      ) : (
        <ul className={first && !reduced ? 'tiles is-first' : 'tiles'}>
          <Tile to="/fingerprint" name={t.modalities.fingerprint ?? ''} status={t.fingersOf(fingers.length)}
            plate={<SmallHands enrolled={fingers} />} />
          <Tile to="/face" name={t.modalities.face ?? ''} status={enrolled.face ? t.enrolled : t.notEnrolled}
            plate={enrolled.face ? <Ring kind="face" /> : null} shared={FACE_GLASS} />
          <Tile to="/voice" name={t.modalities.voice ?? ''} status={enrolled.voice ? t.enrolled : t.notEnrolled}
            plate={enrolled.voice ? <Ring kind="voice" /> : null} shared={VOICE_GLASS} />
          <Tile to="/fusion" name={t.fusion.name} status={ready ? t.fusionReady : t.fusionNeeds} plate={<Arcs enrolled={enrolled} weights={knownWeights()} />}
            shared={FUSION_GLASS} />
        </ul>
      )}
    </section>
  )
}

// A tile: one link with its plate, the modality's name and its state. A modality not enrolled shows an empty plate. The
// face's and the voice's plates fly to their pages' stages (flow 4, 2026-12-01), as the fingerprint's hands do, and so
// do the combined test's arcs (flow 5).
function Tile({ to, name, status, plate, shared }: { to: string; name: string; status: string; plate: ReactNode; shared?: string | undefined }) {
  const box = <span className={plate === null ? 'tile__plate tile__plate--empty' : 'tile__plate'} aria-hidden="true">{plate}</span>
  return (
    <li>
      <Link className="tile" to={to} data-tile={to.slice(1)}>
        {shared ? <ViewTransition name={shared} share="vt-plate" enter="vt-fade" exit="vt-fade" default="none">{box}</ViewTransition> : box}
        <span className="tile__name">{name}</span>
        <span className="tile__state">{status}</span>
      </Link>
    </li>
  )
}
