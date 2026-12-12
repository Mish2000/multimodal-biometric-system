// Light Table's line icons (H22): drawn at 24 units with a 1.8 stroke, round caps and joins, in the current colour.
// Each one stands beside words that say the same, so it is hidden from assistive technology.
import type { ReactElement } from 'react'

export type IconName =
  | 'check' | 'ring' | 'info' | 'alert' | 'eye' | 'eye-off' | 'chevron' | 'close' | 'search' | 'edit' | 'minus' | 'plus' | 'grip'
  | 'sign-out' | 'back' | 'trash' | 'play' | 'stop' | 'pause' | 'previous' | 'next' | 'replay'

const EYE = 'M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12z'

const SHAPES: Record<IconName, ReactElement> = {
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  chevron: <path d="M6 9.5l6 6 6-6" />, // H61: a filter's choices, a combined test's comparisons
  close: <path d="M7 7l10 10M17 7L7 17" />,
  search: <><circle cx="10.5" cy="10.5" r="6" /><path d="M15 15l5 5" /></>,
  ring: <circle cx="12" cy="12" r="7" />,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5" /><path d="M12 7.5h.01" /></>,
  alert: <><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5" /><path d="M12 16.5h.01" /></>,
  eye: <><path d={EYE} /><circle cx="12" cy="12" r="3" /></>,
  'eye-off': <><path d={EYE} /><circle cx="12" cy="12" r="3" /><path d="M4 4l16 16" /></>,
  // Light Table 3: a threshold's handle (its grip and its edit icon) and the editor's steps.
  edit: <><path d="M5 19h3.2L18.6 8.6a2.2 2.2 0 0 0-3.2-3.2L5 15.8Z" /><path d="m14 7 3 3" /></>,
  minus: <path d="M6.5 12h11" />,
  plus: <><path d="M6.5 12h11" /><path d="M12 6.5v11" /></>,
  grip: <><path d="M10 8v8" /><path d="M14 8v8" /></>,
  // The account's menu: a door and the way out of it, toward the end of the line (mirrored in Hebrew, icon--flip).
  'sign-out': <><path d="M10 4.5H7a2.5 2.5 0 0 0-2.5 2.5v10A2.5 2.5 0 0 0 7 19.5h3" /><path d="M14.5 8l4 4-4 4" /><path d="M18.5 12H9.5" /></>,
  // The fingers' screen (2026-11-30): back toward the start of the line (mirrored in Hebrew), and a finger's deletion.
  back: <><path d="M19 12H5.5" /><path d="M11 6l-6 6 6 6" /></>,
  trash: <><path d="M4.5 7h15" /><path d="M9.5 7V5.5A1.5 1.5 0 0 1 11 4h2a1.5 1.5 0 0 1 1.5 1.5V7" /><path d="M6.5 7l.8 11.2a2 2 0 0 0 2 1.8h5.4a2 2 0 0 0 2-1.8L17.5 7" /><path d="M10 11v5.5M14 11v5.5" /></>,
  play: <path d="M8.5 6.2v11.6a.8.8 0 0 0 1.2.7l9-5.8a.8.8 0 0 0 0-1.4l-9-5.8a.8.8 0 0 0-1.2.7z" />, // flow 4: a recording plays
  stop: <rect x="7" y="7" width="10" height="10" rx="2" />,
  // H78: a story's playback; previous and next point to the start and the end of the line (mirrored in Hebrew, icon--flip)
  pause: <><path d="M9 6.5v11" /><path d="M15 6.5v11" /></>,
  previous: <><path d="M14.5 6.5L9 12l5.5 5.5" /></>,
  next: <><path d="M9.5 6.5L15 12l-5.5 5.5" /></>,
  replay: <><path d="M5.5 12a6.5 6.5 0 1 0 2-4.7" /><path d="M5 4.5v3.5h3.5" /></>,
}

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg className={className === undefined ? 'icon' : `icon ${className}`} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {SHAPES[name]}
    </svg>
  )
}
