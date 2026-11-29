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
