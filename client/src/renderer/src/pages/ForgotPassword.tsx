import { AnimatePresence, motion } from 'motion/react'
import { useState, ViewTransition, type FormEvent } from 'react'
import { Link } from 'react-router'
import { Field } from '../Field'
import { move } from '../fingerprint/flow'
import { Arriving, DrawnCheck } from '../motion/parts'
import { D, EASE, tween, useReduced } from '../motion/time'
import { useSession } from '../session'
import { errorText } from '../texts'
import { Notice } from '../ui/Notice'
import { Segmented } from '../ui/Segmented'

type Channel = 'sms' | 'email'

// Password recovery while signed out (H32): a link by SMS to the registered mobile phone or by email. The answer is the
// same whether the details belong to an account or not, so the screen cannot tell either. In Light Table 3 (flow 6,
// 2026-12-02) the channel is a segmented control, under which the field changes softly; once sent, the screen moves on to
// say that the link is on its way, from where it can be sent again.
export function ForgotPassword() {
  const { call, t, language } = useSession()
  const reduced = useReduced()
  const [channel, setChannel] = useState<Channel>('sms')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState<Channel | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const destination = channel === 'sms' ? phone : email

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || destination === '') return
    setBusy(true)
    setError('')
    const result = await call('requestReset', { channel, destination, language })
    setBusy(false)
    if (result.ok) move('forward', () => setSent(channel))
    else setError(errorText(result, t))
  }

  return (
    <section className="gate-screen">
      <p className="eyebrow">{t.recovery}</p>
      <ViewTransition key={sent === null ? 'form' : 'sent'} enter="vt-route-in" exit="vt-route-out" default="none">
        {sent === null ? (
          <form className="gate-step" onSubmit={submit} noValidate>
            <h1 className="flow__title">{t.forgotPassword}</h1>
            <p className="lead flow__line">{t.resetLead}</p>
            <div className="gate-form">
              <Segmented className="gate-choice" label={t.sendBy} value={channel}
                options={[{ value: 'sms', label: t.bySms }, { value: 'email', label: t.byEmail }]}
                onChange={(next: Channel) => {
                  setChannel(next)
                  setError('')
                }} />
              <AnimatePresence initial={false} mode="popLayout">
                <motion.div key={channel} initial={reduced ? { opacity: 0 } : { opacity: 0, y: 4, filter: 'blur(4px)' }}
                  animate={{ opacity: 1, y: 0, filter: 'blur(0px)', transition: tween(reduced ? 160 : D.swapIn, EASE.out, reduced ? 0 : 40) }}
                  exit={{ opacity: 0, filter: 'blur(2px)', transition: tween(D.swapOut) }}>
                  {channel === 'sms' ? (
                    <Field label={t.registeredPhone} type="tel" value={phone} onChange={setPhone} autoComplete="tel" dir="ltr"
                      inputMode="tel" autoFocus />
                  ) : (
                    <Field label={t.registeredEmail} type="email" value={email} onChange={setEmail} autoComplete="email" dir="ltr"
                      autoFocus />
                  )}
                </motion.div>
              </AnimatePresence>
              <AnimatePresence initial={false}>
                {error !== '' && (
                  <Arriving key={error}>
                    <Notice tone="alert" role="alert" still>{error}</Notice>
                  </Arriving>
                )}
              </AnimatePresence>
            </div>
            <div className="flow__actions">
              <button type="submit" className="primary" disabled={busy || destination === ''}>{busy ? t.sending : t.sendLink}</button>
              <Link className="button quiet" to="/sign-in">{t.backToSignIn}</Link>
            </div>
          </form>
        ) : (
          <div className="gate-step">
            <span className="gate-done" aria-hidden="true"><DrawnCheck /></span>
            <h1 className="flow__title">{t.sentTitle[sent]}</h1>
            <p className="lead flow__line" role="status">{sent === 'sms' ? t.sentBySms : t.sentByEmail}</p>
            <div className="flow__actions">
              <Link className="button primary" to="/sign-in">{t.backToSignIn}</Link>
              <button type="button" className="quiet" onClick={() => move('back', () => setSent(null))}>{t.sendAgain}</button>
            </div>
          </div>
        )}
      </ViewTransition>
    </section>
  )
}
