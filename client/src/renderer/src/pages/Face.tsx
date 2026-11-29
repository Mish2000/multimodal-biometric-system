// The face screen (H15, H48): its enrolment state, SFace's card, and the enrolment from the camera; a new
// enrolment replaces the current one, and the enrolment can be deleted, as H34 does for a finger. Verification
// (H49) and identification (H50) start from here.
import { useCallback, useLayoutEffect, useState } from 'react'
import type { FaceMethod, FaceSaved } from '../../../shared/bridge'
import { FaceEnrolment } from '../face/FaceEnrolment'
import { FaceIdentification } from '../face/FaceIdentification'
import { FaceResult } from '../face/FaceResult'
import { FaceVerification } from '../face/FaceVerification'
import { errorText } from '../texts'
import { cardThreshold } from '../thresholdOrigin'
import { useSession } from '../session'
import { Notice } from '../ui/Notice'

type FaceState = { enrolled: boolean; enrolled_at?: string }

export function Face() {
  const { call, t } = useSession()
  const f = t.face
  const [state, setState] = useState<FaceState | null>(null)
  const [method, setMethod] = useState<FaceMethod | null>(null)
  const [enrolling, setEnrolling] = useState(false)
  const [verifying, setVerifying] = useState(false) // H49
  const [identifying, setIdentifying] = useState(false) // H50
  const [saved, setSaved] = useState<FaceSaved | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const load = useCallback(() => {
    void call<{ modalities: Record<string, FaceState> | null }>('me').then((answer) => {
      if (answer.ok) setState(answer.data.modalities?.face ?? { enrolled: false })
      else setMessage({ kind: 'error', text: errorText(answer, t) })
    })
    void call<FaceMethod>('faceMethod').then((answer) => {
      if (answer.ok) setMethod(answer.data)
      else setMessage({ kind: 'error', text: errorText(answer, t) })
    })
  }, [call, t])
  // Asked for as the screen is placed, not after its change of screen ends (frame/route.ts).
  useLayoutEffect(load, [load])

  async function remove() {
    setDeleting(true)
    const answer = await call('deleteFace')
    setDeleting(false)
    setConfirming(false)
    if (answer.ok) setMessage({ kind: 'ok', text: f.deleted })
    else setMessage({ kind: 'error', text: f.errors[answer.error] ?? errorText(answer, t) })
    load()
  }

  if (saved !== null)
    return <FaceResult saved={saved} onDone={() => { setSaved(null); load() }} />
  if (verifying && method !== null && state !== null)
    return (
      <FaceVerification
        method={method}
        enrolled={state.enrolled}
        onEnrol={() => {
          setVerifying(false)
          setEnrolling(true)
        }}
        onLeave={() => {
          setVerifying(false)
          load()
        }}
      />
    )
  if (identifying && method !== null && state !== null)
    return (
      <FaceIdentification
        method={method}
        enrolled={state.enrolled}
        onEnrol={() => {
          setIdentifying(false)
          setEnrolling(true)
        }}
        onLeave={() => {
          setIdentifying(false)
          load()
        }}
      />
    )
  if (enrolling && method !== null)
    return (
      <FaceEnrolment
        method={method}
        onSaved={(result) => {
          setEnrolling(false)
          setSaved(result)
        }}
        onLeave={() => {
          setEnrolling(false)
          load()
        }}
      />
    )

  const when = state?.enrolled_at
    ? new Date(state.enrolled_at).toLocaleString(t.dateLocale, { dateStyle: 'long', timeStyle: 'short' })
    : ''
  return (
    <section>
      <h1>{t.modalities.face}</h1>
      <p className="lead">{f.lead}</p>
      {state === null || method === null ? (
        message?.kind === 'error' ? (
          <>
            <Notice tone="alert" role="alert">{message.text}</Notice>
            <button type="button" className="primary" onClick={load}>{f.tryAgain}</button>
          </>
        ) : (
          <p className="aside">{t.loading}</p>
        )
      ) : (
        <>
          <div className="setting">
            <p><strong>{state.enrolled ? f.enrolledOn(when) : f.notEnrolled}</strong></p>
            {!method.available && <Notice tone="alert" role="alert" still>{f.unavailable}</Notice>}
            {state.enrolled && <p className="aside">{f.replaces}</p>}
            {confirming ? (
              <Notice tone="alert" role="alertdialog" label={f.deleteEnrolment} className="confirm" actions={<>
                <button type="button" className="danger" disabled={deleting} onClick={() => void remove()}>
                  {deleting ? f.deleting : f.deleteConfirm}
                </button>
                <button type="button" className="quiet" disabled={deleting} onClick={() => setConfirming(false)}>
                  {t.cancel}
                </button>
              </>}>
                <p>{f.deleteAsk}</p>
              </Notice>
            ) : (
              <div className="actions">
                {state.enrolled && (
                  <>
                    <button type="button" className="primary" disabled={!method.available} onClick={() => {
                      setMessage(null)
                      setVerifying(true)
                    }}>{f.verify.open}</button>
                    <button type="button" className="secondary" disabled={!method.available} onClick={() => {
                      setMessage(null)
                      setIdentifying(true)
                    }}>{f.identify.open}</button>
                  </>
                )}
                <button type="button" className={state.enrolled ? 'secondary' : 'primary'} disabled={!method.available} onClick={() => {
                  setMessage(null)
                  setEnrolling(true)
                }}>
                  {state.enrolled ? f.enrolAgain : f.enrol}
                </button>
                {!state.enrolled && (
                  <>
                    <button type="button" className="secondary" disabled={!method.available} onClick={() => {
                      setMessage(null)
                      setVerifying(true)
                    }}>{f.verify.open}</button>
                    <button type="button" className="secondary" disabled={!method.available} onClick={() => {
                      setMessage(null)
                      setIdentifying(true)
                    }}>{f.identify.open}</button>
                  </>
                )}
                {state.enrolled && (
                  <button type="button" className="danger" onClick={() => setConfirming(true)}>{f.deleteEnrolment}</button>
                )}
              </div>
            )}
            {message !== null && (
              <Notice tone={message.kind === 'error' ? 'alert' : 'done'} role={message.kind === 'error' ? 'alert' : 'status'}>{message.text}</Notice>
            )}
          </div>
          <div className="setting method-card">
            <h2>SFace</h2>
            <p>{f.methodText}</p>
            <p className="aside">{cardThreshold(method, f, t)}</p>
            <p className="aside">{f.methodAccuracy}</p>
          </div>
          <p className="aside">{f.nextSteps}</p>
        </>
      )}
    </section>
  )
}
