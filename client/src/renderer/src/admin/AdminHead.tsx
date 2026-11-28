import type { ReactNode } from 'react'
import { InfoTip } from '../motion/parts'
import { useSession } from '../session'

// A section's head, as every screen of Light Table 3 says what it is: where you are, one light headline and at most
// one line; what only explains is behind its info control.
export function AdminHead({ title, line, about }: { title: ReactNode; line?: ReactNode; about?: { label: string; text: ReactNode } }) {
  const { t } = useSession()
  return (
    <div className="admin-head">
      <p className="eyebrow">{t.administration}</p>
      <div className="admin-head__title">
        <h1>{title}</h1>
        {about !== undefined && (
          <InfoTip label={about.label}>
            <p className="popover__text">{about.text}</p>
          </InfoTip>
        )}
      </div>
      {line !== undefined && <p className="lead">{line}</p>}
    </div>
  )
}
