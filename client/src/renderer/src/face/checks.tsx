// A face image's checks (H48, H51) as the face screens say them: one line per check, and the first one an image failed,
// which is the line the column shows (flow 4, H22, 2026-12-01); the whole list is behind the glass's info control.
import type { FaceCheck } from '../../../shared/bridge'
import { useSession } from '../session'
import type { Texts } from '../texts'
import { Icon } from '../ui/Icon'

export function checkLine(check: FaceCheck, t: Texts): string {
  const f = t.face
  const name = f.checks[check.name] ?? check.name
  if (check.name === 'one_face') return `${name}: ${f.found(check.count ?? 0)}`
  if (check.name === 'detector_score') return `${name}: ${f.scoreDetail(check.score ?? 0, check.minimum ?? 0)}`
  if (check.name === 'face_size') return `${name}: ${f.widthDetail(check.width ?? 0, check.minimum ?? 0)}`
  // H51: a file's own checks, read from its header before the engine decodes it.
  if (check.name === 'file_type') return check.passed ? `${name}: ${check.kind ?? ''}` : `${name}: ${f.files.typeDetail}`
  if (check.name === 'image_size')
    return `${name}: ${f.files.sizeDetail(check.width ?? 0, check.height ?? 0, check.minimum ?? 0, check.maximum ?? 0)}`
  return check.passed ? name : `${name}: ${f.outsideDetail}`
}

/** What the column says of a refused image: why, in a few words. */
export function refusalOf(checks: FaceCheck[], t: Texts): string {
  const failed = checks.find((check) => !check.passed)
  return failed ? (t.face.refusal[failed.name] ?? checkLine(failed, t)) : t.face.refusal.other ?? ''
}

export function FaceChecks({ checks }: { checks: FaceCheck[] }) {
  const { t } = useSession()
  return (
    <ul className="checks">
      {checks.map((item) => (
        <li key={item.name} className={item.passed ? 'met' : 'missing'}>
          <Icon name={item.passed ? 'check' : 'alert'} /><span>{checkLine(item, t)}</span>
        </li>
      ))}
    </ul>
  )
}
