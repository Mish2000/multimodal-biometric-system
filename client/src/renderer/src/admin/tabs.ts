// The administration area's sections, in the order of their tabs (H61, H62). A change of section moves with the
// reading direction when it goes to a later tab and against it when it goes back (Light Table 3); the direction is
// set on the document just before the navigation, for the view transition's CSS to read.
export const TABS = ['/admin', '/admin/history', '/admin/reports', '/admin/audit'] as const

export function aimTabs(from: string, to: string): void {
  const a = TABS.indexOf(from as (typeof TABS)[number])
  const b = TABS.indexOf(to as (typeof TABS)[number])
  const root = document.documentElement
  if (a < 0 || b < 0 || a === b) delete root.dataset.tabs
  else root.dataset.tabs = b > a ? 'forward' : 'back'
}
