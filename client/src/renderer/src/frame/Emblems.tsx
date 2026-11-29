// The home's emblems for the face, the voice and the combined test (Light Table 3, H22, 2026-11-30): a ring of 128 short
// strokes for the face and of 192 for the voice, as many as the values of their templates (SFace, ECAPA-TDNN), and three
// arcs for the combined test, one per modality, inked for those enrolled. They are drawn from a formula, never from
// anyone's template; the fingerprint's tile shows the person's own enrolled fingers instead (fingerprint/Hands.tsx).

// A repeatable value between 0 and 1 for the stroke at an index.
const noise = (index: number, seed: number) => {
  const value = Math.sin(index * 12.9898 + seed * 78.233) * 43758.5453
  return value - Math.floor(value)
}

function ringPath(count: number, kind: 'face' | 'voice'): string {
  const parts: string[] = []
  for (let index = 0; index < count; index += 1) {
    const angle = (index / count) * 2 * Math.PI - Math.PI / 2
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    let from: number
    let to: number
    if (kind === 'face') {
      const length = 0.3 + 0.7 * noise(index, 1) ** 1.6
      from = 52
      to = 58 + 26 * length
    } else {
      const wave = Math.abs(Math.sin(index * 0.19) * 0.65 + (noise(index, 2) - 0.5) * 0.7)
      const length = 0.12 + 0.88 * Math.min(1, wave)
      from = 66 - 15 * length
      to = 66 + 15 * length
    }
    parts.push(`M${(100 + cos * from).toFixed(1)} ${(100 + sin * from).toFixed(1)}L${(100 + cos * to).toFixed(1)} ${(100 + sin * to).toFixed(1)}`)
  }
  return parts.join('')
}

const FACE = ringPath(128, 'face')
const VOICE = ringPath(192, 'voice')

export function Ring({ kind }: { kind: 'face' | 'voice' }) {
  return (
    <svg className={`emblem emblem--${kind}`} viewBox="0 0 200 200" aria-hidden="true" focusable="false">
      <path d={kind === 'face' ? FACE : VOICE} />
    </svg>
  )
}

// One arc per modality, in the combined test's order: the fingerprint, the face, the voice.
function arc(start: number, end: number, radius: number): string {
  const point = (degrees: number) => {
    const angle = ((degrees - 90) * Math.PI) / 180
    return `${(100 + radius * Math.cos(angle)).toFixed(2)} ${(100 + radius * Math.sin(angle)).toFixed(2)}`
  }
  return `M${point(start)}A${radius} ${radius} 0 ${end - start > 180 ? 1 : 0} 1 ${point(end)}`
}

export function Arcs({ enrolled }: { enrolled: { fingerprint: boolean; face: boolean; voice: boolean } }) {
  const parts = [
    { on: enrolled.fingerprint, from: 6, to: 114 },
    { on: enrolled.face, from: 126, to: 234 },
    { on: enrolled.voice, from: 246, to: 354 },
  ]
  return (
    <svg className="emblem emblem--arcs" viewBox="0 0 200 200" aria-hidden="true" focusable="false">
      {parts.map((part, index) => <path key={index} className={part.on ? 'is-on' : undefined} d={arc(part.from, part.to, 62)} />)}
    </svg>
  )
}
