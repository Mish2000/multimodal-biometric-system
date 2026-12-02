// What the screens last heard of the account's modalities (Light Table 3, 2026-11-30), so the home draws its tiles at
// once when it returns, and the hands it shares with the fingers' screen land on them; each screen still asks the
// server as it is placed (frame/route.ts). Kept for one account at a time.
export type Modalities = Record<string, { enrolled: boolean; fingers?: number[] }>

let known: { account: string; modalities: Modalities } | null = null

export function knownModalities(account: string | undefined): Modalities | null {
  return known !== null && known.account === account ? known.modalities : null
}

export function rememberModalities(account: string | undefined, modalities: Modalities): void {
  if (account !== undefined) known = { account, modalities }
}

// The combined test's shares of its 100 points (H60), as the policy last said them; the home's tile draws its arcs by
// them, so the same drawing flies into the combined test's page. Policy 1's until the page has asked.
export type Weights = { fingerprint: number; face: number; voice: number }
let weights: Weights = { fingerprint: 55, face: 25, voice: 20 }

export const knownWeights = (): Weights => weights

export function rememberWeights(next: Weights): void {
  weights = next
}
