// A recording's checks (H54, H57) as the voice screens say them: one line per check, and the first one a recording failed,
// which is the line the column shows (flow 4, H22, 2026-12-01); the whole list is behind the glass's info control. The
// combined test (H60) says them in its own lines too.
import type { VoiceCheck } from '../../../shared/bridge'
import { useSession } from '../session'
import type { Texts } from '../texts'
import { Icon } from '../ui/Icon'

export function checkLine(check: VoiceCheck, t: Texts): string {
  const v = t.voice
  const name = v.checks[check.name] ?? check.name
  if (check.name === 'length') return `${name}: ${v.lengthDetail(check.seconds ?? 0, check.minimum ?? 0, check.maximum ?? 0)}`
  if (check.name === 'speech') return `${name}: ${v.speechDetail(check.seconds ?? 0, check.minimum ?? 0, check.above_noise)}`
  if (check.name === 'clipping') return `${name}: ${v.clippingDetail(check.share ?? 0, check.maximum ?? 0)}`
  // H57: a file's header
  if (check.name === 'file_type') return `${name}: ${check.format ? `${check.format} (${check.encoding})` : v.files.typeDetail}`
  if (check.name === 'sample_rate') return `${name}: ${v.files.rateDetail(check.rate ?? 0, check.minimum ?? 0, check.maximum ?? 0)}`
  if (check.name === 'channels') return `${name}: ${v.files.channelsDetail(check.channels ?? 0)}`
  return name
}

/** What the column says of a refused recording: why, in a few words. */
export function refusalOf(checks: VoiceCheck[], t: Texts): string {
  const failed = checks.find((check) => !check.passed)
  return failed ? (t.voice.refusal[failed.name] ?? checkLine(failed, t)) : t.voice.refusal.other ?? ''
}

export function VoiceChecks({ checks }: { checks: VoiceCheck[] }) {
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
