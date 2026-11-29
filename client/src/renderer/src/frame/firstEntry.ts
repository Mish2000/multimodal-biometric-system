// The home's moment plays once after each sign-in (Light Table 3, 2026-11-30): the session counts its entries (a
// sign-in, or a session the main process still held at a reload), and the home plays its moment while an entry is new.
// Reading is pure, so React's development checks may read it twice; the home records that it played once it has.
let entries = 0
let played = 0

export function markEntry(): void {
  entries += 1
}

export function entryIsNew(): boolean {
  return entries > played
}

export function entryPlayed(): void {
  played = entries
}
