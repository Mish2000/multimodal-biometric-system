// H78, Pore CNN's memorable scene: one training round, and what thousands of them did. The scene before ends on eight
// pores the research's own alignment paired in the two captures, their windows (0.81 mm) framed on both prints. The prints
// step aside and stack at the stage's left, the new capture above and the stored print below, and the windows fly out:
// the new ones become the grid's columns along its top, the stored ones its rows at its left, and each leaves its frame
// behind on its print, so every header keeps its place on the skin. Each cell asks "how alike do these two windows look
// to the network?" and the diagonal holds the twins. The windows take a round's random changes (the research's
// augment(), replayed), and the grid fills with the model before its training. Then the grid shows a second saved state,
// after one training step (taken on the training's own batch, not on these windows), and runs through the saved states
// of a repeat of the training (computed, round by round) to the model the system uses, where only the twins stay alike.
// A ruler under the grid follows one row, linked to its two windows' places on the prints: its twin and its most alike
// stranger at their computed distances, past the margin the rule asks for. The windows then return to their places and
// the prints to their side by side.
import { beat, clamp, easeInOut, easeOut, lerp } from '../motion'
import type { Scene } from '../scene'
import type { Plate, Stage } from '../stage'
import type { PoreProgress, PoreStory } from '../types'
import { layout } from '../sift/layout'
import { type Ctx, QUIET, shownStates, strokes, swapped, tile } from './shared'

const LINKS = [200, 1000] as const
const MARK = [400, 1400] as const
const NEW_ASIDE = [1300, 2200] as const
const STORED_DOWN = [1500, 2300] as const
const STORED_LEFT = [1700, 2700] as const
const FLY = [1700, 3100] as const
const JITTER = [3100, 4500] as const
const FILL = [4500, 6300] as const
const ONE = [6500, 7900] as const
const MANY = [8100, 12300] as const
const KEPT = [12400, 13400] as const
const HOME = [13600, 14600] as const
const RETURN = [14000, 15400] as const
const SETTLE = [15000, 15700] as const
export const ROUND_DURATION = 16000
/** The row the ruler follows: the first whose label the generator confirms (the rule of the storyboard). */
const RULER_ROW = 1


/** The state shown at `t` and the next one with its share, during the run through many rounds. */
function stateAt(c: Ctx, t: number): { a: PoreProgress; b: PoreProgress; k: number } {
  const list = shownStates(c.data)
  const start = list[0]!
  const one = list[1]!
  const many = list.slice(2, -1)
  const kept = list.at(-1)!
  if (t < ONE[0]) return { a: start, b: start, k: 0 }
  if (t < MANY[0]) {
    const k = easeInOut(beat(t, ONE[0] + 300, ONE[1] - 300))
    return { a: start, b: one, k }
  }
  if (t < KEPT[0]) {
    // the saved rounds, each held a while and crossed into the next; the early ones (most change) are given more time
    const weights = many.map((_, i) => 1.3 - (0.5 * i) / Math.max(1, many.length - 1))
    const total = weights.reduce((x, y) => x + y, 0)
    const u = beat(t, MANY[0], MANY[1]) * total
    let acc = 0
    let index = 0
    while (index < many.length - 1 && acc + weights[index]! <= u) acc += weights[index++]!
    const local = clamp((u - acc) / weights[index]!)
    const from = index === 0 ? one : many[index - 1]!
    const to = many[index]!
    const k = easeInOut(clamp(local / 0.6))
    return { a: from, b: to, k }
  }
  const last = many.at(-1)!
  const k = easeInOut(beat(t, KEPT[0], KEPT[1]))
  return { a: last, b: kept, k }
}

const like = (d: number): number => clamp(1 - d / 2)

/** The grid's geometry on the stage. */
function gridBox(W: number, H: number) {
  const cell = Math.max(22, Math.min(40, Math.floor(H * 0.066)))
  const gap = 4
  const size = 8 * (cell + gap) - gap
  const gx = Math.round(W * 0.47)
  const gy = Math.round(Math.max(cell + 34, (H - size) / 2 - 40))
  return { cell, gap, size, gx, gy }
}
type Grid = ReturnType<typeof gridBox>

/** Where a header window sits: the stored ones (0 to 7) are the rows at the grid's left, the new ones (8 to 15) its
 * columns along its top. */
function headerAt(G: Grid, i: number): [number, number] {
  const n = i % 8
  return i < 8 ? [G.gx - G.cell - 14, G.gy + n * (G.cell + G.gap)] : [G.gx + n * (G.cell + G.gap), G.gy - G.cell - 14]
}

/** Where the prints wait while the grid leads: stacked at the stage's left, the new capture above (its windows become the
 * columns, along the top) and the stored print below (its windows become the rows), with room for the flight between. */
function aside(c: Ctx, G: Grid): { s: number; x: number; top: number; bottom: number } {
  const gap = 16
  const room = G.gx - G.cell - 14 - 96 - 18
  const s = Math.round(Math.max(120, Math.min((c.H - gap - 16) / 2, room)))
  const top = Math.max(6, Math.round((c.H - 2 * s - gap) / 2))
  return { s, x: 18, top, bottom: top + s + gap }
}

/** The eight pairs' windows on their prints: [centre x, centre y, size] for window i (0 to 7 stored, 8 to 15 new). */
function homes(d: PoreStory, P: Plate, R: Plate): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = []
  for (let i = 0; i < 16; i += 1) {
    const index = d.round.chosen[i % 8]!
    if (i < 8) {
      const [rx, ry] = d.labels.reference[index]!
      out.push([R.x + rx * R.k, R.y + ry * R.k, 32 * R.k])
    } else {
      const [px, py] = d.labels.probe[index]!
      out.push([P.x + px * P.k, P.y + py * P.k, 32 * P.k])
    }
  }
  return out
}

function frame(stage: Stage, x: number, y: number, size: number, colour: string, a: number, width = 1.5): void {
  const g = stage.g
  if (g === null || a <= 0) return
  g.save()
  g.globalAlpha = stage.alpha * a
  g.strokeStyle = colour
  g.lineWidth = width
  g.strokeRect(x - 1, y - 1, size + 2, size + 2)
  g.restore()
}

/** The eight pairs' windows at home on the two prints, each framed in the mark (the labels scene ends on them, this one
 * starts from them). */
export function homeWindows(stage: Stage, c: Ctx, P: Plate, R: Plate, a: number): void {
  if (a <= 0) return
  homes(c.data, P, R).forEach(([x, y, s], i) => {
    tile(stage, `round-raw-${i}`, x - s / 2, y - s / 2, s, a)
    frame(stage, x - s / 2, y - s / 2, s, stage.c.mark, a)
  })
}

/** The eight pairs' links, from each stored window to its twin in the new capture. */
export function chosenLinks(stage: Stage, c: Ctx, P: Plate, R: Plate, a: number): void {
  if (a <= 0) return
  const h = homes(c.data, P, R)
  strokes(stage, h.slice(0, 8).map(([x, y], n) => [x, y, h[n + 8]![0], h[n + 8]![1], 0.9 * a] as [number, number, number, number, number]),
    stage.c.mark, 1.5)
}

function drawGrid(stage: Stage, c: Ctx, t: number, G: Grid, fill: number): void {
  const g = stage.g
  if (g === null || fill <= 0) return
  // each cell's likeness moves from one state's to the next's (flat squares: no blur is needed to bridge them, and a
  // canvas filter would cost frames)
  const { a, b, k } = stateAt(c, t)
  g.save()
  for (let i = 0; i < 8; i += 1) {
    for (let j = 0; j < 8; j += 1) {
      const wave = easeOut(clamp(fill * 1.7 - ((i + j) / 14) * 0.7))
      if (wave <= 0) continue
      const value = lerp(like(a.cross[i]![j]!), like(b.cross[i]![j]!), k)
      g.globalAlpha = wave * stage.alpha * (0.07 + 0.9 * Math.pow(value, 2.2))
      g.fillStyle = stage.c.ink
      g.beginPath()
      g.roundRect(G.gx + j * (G.cell + G.gap), G.gy + i * (G.cell + G.gap), G.cell, G.cell, 5)
      g.fill()
    }
  }
  g.restore()
  // the twins' cells: outlined in the mark when the twin is the row's most alike, otherwise in the second ink (crossing
  // from one state's colour to the next's)
  const nearest = (s: PoreProgress, i: number) => s.cross[i]!.every((v, j) => j === i || s.cross[i]![i]! <= v)
  for (let i = 0; i < 8; i += 1) {
    const wave = easeOut(clamp(fill * 1.7 - ((2 * i) / 14) * 0.7))
    if (wave <= 0) continue
    const x = G.gx + i * (G.cell + G.gap) - 2.5
    const y = G.gy + i * (G.cell + G.gap) - 2.5
    swapped(nearest(a, i), nearest(b, i), k, (near, share) => {
      g.save()
      g.globalAlpha = wave * share * stage.alpha
      g.strokeStyle = near ? stage.c.mark : stage.c.ink2
      g.lineWidth = 2
      g.beginPath()
      g.roundRect(x, y, G.cell + 5, G.cell + 5, 6.5)
      g.stroke()
      g.restore()
    })
  }
}

/** A short arrow along the ruler, from `x1` to `x2` at height `y` (the rule's illustration). */
function arrow(stage: Stage, x1: number, x2: number, y: number, a: number): void {
  const dir = Math.sign(x2 - x1) || 1
  stage.line(x1, y, x2, y, stage.c.ink2, 1.4, a)
  stage.line(x2, y, x2 - 5 * dir, y - 4, stage.c.ink2, 1.4, a)
  stage.line(x2, y, x2 - 5 * dir, y + 4, stage.c.ink2, 1.4, a)
}

export const round: Scene<PoreStory> = {
  id: 'round',
  duration: ROUND_DURATION,
  beats: [MARK[1], FLY[1], JITTER[1], FILL[1], ONE[1], MANY[1], KEPT[1], RETURN[1], ROUND_DURATION],
  keys: [[0, MARK[1]], [FLY[1], JITTER[1] + 100], [FILL[1], FILL[1] + 100], [ONE[1], ONE[1]], [MANY[0] + 2000, MANY[0] + 2000],
    [KEPT[1], KEPT[1] + 200], [SETTLE[1], ROUND_DURATION]],
  draw: (stage, t, c) => {
    const d = c.data
    const L = layout(c.W, c.H)
    const G = gridBox(c.W, c.H)
    const A = aside(c, G)
    // the prints step aside and stack, smaller and quieter, while the grid leads: the new capture first, then the stored
    // print down and under it (so the two never cross); on the way back the stored one leaves first
    const up = easeInOut(beat(t, NEW_ASIDE[0], NEW_ASIDE[1])) * (1 - easeInOut(beat(t, RETURN[0] + 300, RETURN[1])))
    const down = easeInOut(beat(t, STORED_DOWN[0], STORED_DOWN[1])) * (1 - easeInOut(beat(t, RETURN[0] + 400, RETURN[1])))
    const left = easeInOut(beat(t, STORED_LEFT[0], STORED_LEFT[1])) * (1 - easeInOut(beat(t, RETURN[0], RETURN[1] - 400)))
    const ps = lerp(L.s, A.s, up)
    const P: Plate = { x: lerp(L.x1, A.x, up), y: lerp(L.y, A.top, up), s: ps, k: ps / 1000 }
    const rs = lerp(L.s, A.s, down)
    const R: Plate = { x: lerp(L.x2, A.x, left), y: lerp(L.y, A.bottom, down), s: rs, k: rs / 1000 }
    const quiet = easeOut(beat(t, MARK[0], MARK[1])) * (1 - easeOut(beat(t, SETTLE[0], SETTLE[1])))
    const away = Math.max(up, down)
    const strength = lerp(1 - (1 - QUIET) * quiet, 0.55, away)
    stage.printOn('probe', P, 1, strength)
    stage.printOn('reference', R, 1, strength)
    const words = 1 - easeOut(beat(t, MARK[0], MARK[1]))
    stage.text(c.labels.newCapture, L.x1, L.y + L.s + 34, 13, 600, stage.c.ink2, words)
    stage.text(c.labels.stored, L.x2, L.y + L.s + 34, 13, 600, stage.c.ink2, words)
    const side = easeOut(beat(t, NEW_ASIDE[1] + 300, NEW_ASIDE[1] + 900)) * (1 - easeOut(beat(t, HOME[0], HOME[0] + 400)))
    stage.text(c.labels.newCapture, P.x + P.s + 12, P.y + P.s - 4, 12, 600, stage.c.ink2, side)
    stage.text(c.labels.stored, R.x + R.s + 12, R.y + R.s - 4, 12, 600, stage.c.ink2, side)
    // the scene before's links between the eight pairs fade; their windows stay framed
    chosenLinks(stage, c, P, R, 1 - easeOut(beat(t, LINKS[0], LINKS[1])))
    const home = homes(d, P, R)
    const settle = easeOut(beat(t, SETTLE[0], SETTLE[1]))
    // where each window sits: home on its print, flying, or as a header of the grid; its frame stays behind on the print
    const back = easeInOut(beat(t, HOME[0], HOME[1]))
    const fly = (i: number) => {
      const delay = 0.45 * easeOut((i % 8) / 7) + (i < 8 ? 0.08 : 0)
      return easeInOut(clamp((beat(t, FLY[0], FLY[1]) - delay) / (1 - delay * 0.9))) * (1 - back)
    }
    const jitter = beat(t, JITTER[0], JITTER[1])
    for (let i = 0; i < 16; i += 1) {
      const n = i % 8
      const [hx, hy, hs] = home[i]!
      const [tx, ty] = headerAt(G, i)
      const f = fly(i)
      const size = lerp(hs, G.cell, f)
      const x = lerp(hx - hs / 2, tx, f)
      const y = lerp(hy - hs / 2, ty, f)
      // the window's place on its print, once it has left
      frame(stage, hx - hs / 2, hy - hs / 2, hs, stage.c.mark, 0.55 * clamp(f * 3) * (1 - settle), 1.2)
      const name = `round-raw-${i}`
      // a round's random change: the window turns and shifts by its computed amount, then settles on the computed copy
      const p = d.round.augmentation[i]!
      const own = clamp((jitter - 0.3 * easeOut(n / 7)) / 0.7)
      const m = easeInOut(clamp(own / 0.75)) * (1 - back)
      const turned = easeOut(clamp((own - 0.6) / 0.4)) * (1 - back)
      const g = stage.g
      if (g && f > 0.02 && m > 0) {
        g.save()
        g.beginPath()
        g.rect(x, y, size, size)
        g.clip()
        g.globalAlpha = stage.alpha * (1 - turned)
        g.fillStyle = stage.dark ? stage.c.surface : '#000000'
        g.fillRect(x, y, size, size)
        const z = size / 32
        g.translate(x + size / 2, y + size / 2)
        g.rotate((-p.theta * Math.PI * m) / 180)
        g.translate(-size / 2 + p.dx * z * m, -size / 2 + p.dy * z * m)
        const image = stage.tint(name, stage.c.ink, stage.c.surface)
        g.imageSmoothingEnabled = false
        if (image) g.drawImage(image, 0, 0, size, size)
        g.restore()
        if (turned > 0) tile(stage, `round-aug-${i}`, x, y, size, turned)
      } else tile(stage, name, x, y, size, 1 - settle)
      // the window's own frame: in the mark on the print and in flight, quiet as a header
      frame(stage, x, y, size, stage.c.mark, lerp(1, 0.45, f) * (1 - settle))
    }
    // the grid and its words
    const gone = 1 - easeInOut(beat(t, HOME[0], HOME[0] + 600))
    const fill = beat(t, FILL[0], FILL[1]) * gone
    drawGrid(stage, c, t, G, fill)
    const words2 = easeOut(beat(t, FLY[1] - 300, FLY[1] + 300)) * gone
    stage.text(c.labels.newWindows, G.gx, G.gy - G.cell - 24, 12, 600, stage.c.ink2, words2)
    stage.text(c.labels.storedWindows, G.gx - G.cell - 14, G.gy + G.size + 22, 12, 600, stage.c.ink2, words2)
    // the state, its round and the loss of these eight windows under it, to the right of the grid
    const { a, b, k } = stateAt(c, t)
    const fa = easeOut(beat(t, FILL[0] + 300, FILL[0] + 900)) * gone
    const fx = G.gx + G.size + 34
    const names: Array<[number, string]> = [[0, c.labels.start], [ONE[0] + 600, c.labels.oneRound], [MANY[0], c.labels.manyRounds],
      [KEPT[0] + 500, c.labels.kept]]
    names.forEach(([from, name], n) => {
      const next = names[n + 1]?.[0] ?? Infinity
      const shown = (n === 0 ? 1 : easeInOut(beat(t, from - 150, from + 150))) * (1 - easeInOut(beat(t, next - 150, next + 150)))
      if (shown > 0) stage.text(name, fx, G.gy + 14, 14, 400, stage.c.ink, fa * shown)
    })
    // the round of each saved state; the model the system uses is named, not numbered
    const roundOf = (s: PoreProgress) => (s.state === 'trained' ? '' : c.labels.round(Number(s.state).toLocaleString(stage.words.locale)))
    swapped(roundOf(a), roundOf(b), k, (value, share) => {
      if (value) stage.text(value, fx, G.gy + 52, 28, 300, stage.c.ink, fa * share)
    })
    swapped(a, b, k, (s, share) => {
      stage.figure(Math.round(s.loss * 100) / 100, fx, G.gy + 120, 34, s.state === 'trained' ? stage.c.markText : stage.c.ink, fa * share)
    })
    stage.text(c.labels.lossRound, fx, G.gy + 142, 12, 400, stage.c.ink2, fa)
    const wins = (s: PoreProgress) => s.cross.filter((row, i) => row.every((v, j) => j === i || row[i]! <= v)).length
    swapped(wins(a), wins(b), k, (n, share) => stage.text(c.labels.twinsNearest(n), fx, G.gy + 168, 12, 400, stage.c.ink2, fa * share))
    // the grid's key (dataviz: a sequential encoding is never left unexplained)
    stage.text(c.labels.likeness, fx, G.gy + G.size - 4, 11, 400, stage.c.ink2, fa)
    // the ruler of one row: its twin and its most alike stranger at their computed squared distances (0 alike, 2 and
    // beyond unlike), with the margin of 1 the rule asks for beyond the twin; the row's two windows link to their places
    const ra = easeOut(beat(t, FILL[1] - 200, FILL[1] + 400)) * gone
    if (ra > 0) {
      const rx = G.gx
      const ry = G.gy + G.size + 56
      const rw = G.size
      const X = (v: number) => rx + (rw * Math.min(v, 2.2)) / 2.2
      const row = (s: PoreProgress) => {
        const r = s.cross[RULER_ROW]!
        let stranger = (RULER_ROW + 1) % 8
        r.forEach((v, j) => {
          if (j !== RULER_ROW && v < r[stranger]!) stranger = j
        })
        return { twin: r[RULER_ROW]!, stranger: r[stranger]! }
      }
      const ka = row(a)
      const kb = row(b)
      const twin = lerp(ka.twin, kb.twin, k)
      const stranger = lerp(ka.stranger, kb.stranger, k)
      stage.line(rx, ry, rx + rw, ry, stage.c.mist, 1, ra)
      for (const v of [0, 0.5, 1, 1.5, 2]) stage.line(X(v), ry - 4, X(v), ry + 4, stage.c.mist, 1, ra)
      stage.text(c.labels.identical, rx - 10, ry + 4, 11, 400, stage.c.ink2, ra, 'right')
      stage.text(c.labels.different, rx + rw + 10, ry + 4, 11, 400, stage.c.ink2, ra)
      const g = stage.g
      if (g) {
        g.save()
        g.globalAlpha = 0.1 * ra * stage.alpha
        g.fillStyle = stage.c.mark
        g.fillRect(X(twin), ry - 9, Math.max(0, X(twin + 1) - X(twin)), 18)
        g.restore()
      }
      // the stranger above the line, the twin below it, so the two never cover each other
      stage.dot(X(stranger), ry, 5, stage.c.ink2, ra)
      stage.text(c.labels.stranger, X(stranger), ry - 12, 11, 600, stage.c.ink2, ra, 'center')
      stage.dot(X(twin), ry, 5, stage.c.mark, ra)
      stage.text(c.labels.twin, X(twin), ry + 22, 11, 600, stage.c.markText, ra, 'center')
      // the rule, drawn once in the start: pull the twin in, push the stranger out past the margin (an illustration)
      const rule = beat(t, FILL[1], ONE[0] + 200)
      const ar = Math.sin(Math.PI * rule) * ra
      if (ar > 0.01) {
        const lt = 26 * easeOut(rule)
        arrow(stage, X(twin) + 4, X(twin) - lt, ry + 38, ar)
        stage.text(c.labels.pull, X(twin) + 10, ry + 42, 11, 400, stage.c.ink2, ar)
        arrow(stage, X(stranger) - 4, X(stranger) + lt * 1.6, ry - 30, ar)
        stage.text(c.labels.push, X(stranger) + lt * 1.6 + 8, ry - 26, 11, 400, stage.c.ink2, ar)
      }
      if (g) {
        // the ruler's row, outlined on the grid
        g.save()
        g.globalAlpha = 0.6 * ra * stage.alpha
        g.strokeStyle = stage.c.ink2
        g.lineWidth = 1
        g.setLineDash([3, 3])
        g.strokeRect(G.gx - 5, G.gy + RULER_ROW * (G.cell + G.gap) - 3, G.size + 10, G.cell + 6)
        g.restore()
      }
      // its stored window (the row's header) and its twin (the column's header), each linked to its place on its print:
      // the row's link runs straight to the row, the column's along the gutter between the headers and the grid
      for (const i of [RULER_ROW, RULER_ROW + 8]) {
        const [hx, hy, hs] = home[i]!
        const [tx, ty] = headerAt(G, i)
        frame(stage, hx - hs / 2, hy - hs / 2, hs, stage.c.mark, ra, 1.8)
        frame(stage, tx, ty, G.cell, stage.c.mark, ra, 1.8)
        const route: Array<[number, number]> = i < 8 ? [[hx + hs / 2 + 2, hy], [tx - 4, ty + G.cell / 2]]
          : [[hx + hs / 2 + 2, hy], [G.gx - G.cell - 30, G.gy - 7], [tx + G.cell / 2, G.gy - 7], [tx + G.cell / 2, ty + G.cell + 4]]
        if (g) {
          g.save()
          // a link that says "this header is that window" is an illustration: the second ink
          g.globalAlpha = 0.8 * ra * stage.alpha
          g.strokeStyle = stage.c.ink2
          g.lineWidth = 1
          g.lineJoin = 'round'
          g.beginPath()
          route.forEach(([x, y], n) => (n === 0 ? g.moveTo(x, y) : g.lineTo(x, y)))
          g.stroke()
          g.restore()
        }
      }
    }
    return {}
  },
}
