// H63: once an administrator set a method's threshold, the user screens name where it comes from as they wrote it, and
// the day it was set, in place of the texts written for the installed thresholds.
import type { Texts } from './texts'

interface Shown {
  threshold: number
  threshold_origin: string
  threshold_changed_at?: string | null
}

// The day a threshold was set, as the screens write dates.
export const setOn = (iso: string, t: Texts) =>
  new Date(iso).toLocaleDateString(t.dateLocale, { day: 'numeric', month: 'long', year: 'numeric' })

// A face or voice method's card: its threshold and where it comes from.
export function cardThreshold(method: Shown, texts: Texts['face'] | Texts['voice'], t: Texts): string {
  const changed = method.threshold_changed_at
  return changed ? texts.methodThresholdSet(method.threshold, setOn(changed, t), method.threshold_origin) : texts.methodThreshold(method.threshold)
}

// Why a fingerprint result's threshold is provisional.
export function provisionalText(result: Shown, t: Texts): string {
  const changed = result.threshold_changed_at
  return changed ? t.fingerprint.provisionalSet(setOn(changed, t), result.threshold_origin) : t.fingerprint.provisionalExplanation
}
