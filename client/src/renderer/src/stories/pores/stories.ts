// H78 stage 2: the stories of Pore SIFT and Pore CNN as lists of scenes (shared scenes first, then each method's own), and
// the numbers their details quote, each from the data file.
import type { Scene } from '../scene'
import type { PoreStory } from '../types'
import { compare } from './compare'
import { countCnn, countSift, otherSift } from './count'
import { detector, levels } from './levels'
import { before, learning } from './learning'
import { labels } from './labels'
import { network } from './network'
import { record } from './record'
import { rival } from './rival'
import { round } from './round'
import { siftPore } from './dive'

export const PORE_STORIES: Record<'pore-sift' | 'learned-pore', Array<Scene<PoreStory>>> = {
  'pore-sift': [levels, detector, siftPore, rival, countSift, otherSift, compare],
  'learned-pore': [levels, detector, network, before, labels, round, learning, record, countCnn, compare],
}

const pct = (value: number): string => (Math.round(value * 1000) / 10).toFixed(value < 0.1 ? 2 : 1)

export function poreFacts(d: PoreStory) {
  const ref = d.detector[d.example.stems.reference]!
  const prb = d.detector[d.example.stems.probe]!
  const states = d.progression
  const start = states.find((p) => p.state === '0')!
  const one = states.find((p) => p.state === '1')!
  const kept = states.find((p) => p.state === 'trained')!
  const untrained = states.find((p) => p.state === 'untrained')!
  const sample = d.example.sample
  const count = (method: 'pore-sift' | 'learned-pore') => {
    const c = d.counted[`${method}/same`]
    const same = c.same.filter(Boolean).length
    const pores = c.pore.filter(Boolean).length
    return { score: c.score, same, pores, chance: c.score - same, other: d.counted[`${method}/other`].score,
      percentile: sample ? Math.round(sample.scores[method].example_percentile) : null,
      otherPercentile: sample ? Math.round(sample.scores[method].other_percentile) : null,
      differentAccepted: sample ? sample.accepted[method].different : null, threshold: d.thresholds[method].value }
  }
  const firstEer = d.record.validation[0]
  return {
    spots: ref.spots, spotsProbe: prb.spots, onPore: ref.on_pore, onPoreChance: ref.chance_on_pore,
    visible: ref.visible_pores, visibleFound: ref.visible_found,
    ratio: d.rival.ratio.toFixed(3), backRatio: d.rival.back_ratio.toFixed(3),
    centre: pct(d.dive.centre_share.median), weightAlone: pct(d.dive.centre_share.weight_alone),
    ridge: String(Math.round(100 - 100 * d.dive.centre_share.median)), centrePores: d.dive.centre_share.pores,
    question: d.question.cnn.rows.length, siftRight: d.question.sift.right, siftAsked: d.question.sift.rows.length,
    startRight: start.right, untrainedRight: untrained.right, keptRight: kept.right,
    startScore: start.score, keptScore: kept.score, startSame: start.same_spot, keptSame: kept.same_spot,
    keptPores: kept.pore_pairs, lossStart: start.loss.toFixed(2), lossOne: one.loss.toFixed(2), lossKept: kept.loss.toFixed(2),
    labels: d.labels.right.length, labelsRight: d.labels.right.filter(Boolean).length,
    training: d.published.training, rxj: d.published.rxj, rxjPairs: d.published.rxj_pairs[0],
    best: pct(d.record.best), keptRound: d.record.kept, firstRound: firstEer?.[0] ?? 1000, firstEer: pct(firstEer?.[1] ?? 0),
    repeatBest: pct(d.rerun.best), repeatKept: d.rerun.kept ?? 0,
    repeatFirst: pct(d.rerun.eer[0]?.[1] ?? 0), loss100: d.rerun.probe ? [d.rerun.probe.loss_100.run1, d.rerun.probe.loss_100.run2].map((v) => v.toFixed(3)) : [],
    loss100Original: (d.rerun.probe?.loss_100.original ?? d.rerun.loss_100[0]).toFixed(3),
    samplePairs: sample ? sample.pairs.across : 0, differentPairs: sample ? sample.pairs.different : 0,
    sift: count('pore-sift'), cnn: count('learned-pore'),
  }
}
export type PoreFacts = ReturnType<typeof poreFacts>
