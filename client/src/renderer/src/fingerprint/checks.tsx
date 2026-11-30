// A capture's checks (H7, H33): what passed in ink, what did not in alert, each with its detail. The scan, the results
// and the stored template show them behind their info controls.
import type { Check } from '../../../shared/bridge'
import { useSession } from '../session'
import { Icon } from '../ui/Icon'

export interface Captured {
  image: string // PNG, base64
  checks: Check[]
}

export function Checks({ checks }: { checks: Check[] }) {
  const { t } = useSession()
  return (
    <ul className="checks">
      {checks.map((check) => (
        <li key={check.name} className={check.passed ? 'met' : 'missing'}>
          <Icon name={check.passed ? 'check' : 'alert'} />
          <span>
            <strong>{t.fingerprint.checks[check.name] ?? check.name}</strong> <span className="aside">{check.detail}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}
