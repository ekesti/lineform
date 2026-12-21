/**
 * Unified collision-aware directional callout note placement solver.
 *
 * Evaluates an authored `(side, dist)` preference first and, when blocked
 * by any scene obstacle (parts, chrome badges/headers, group borders,
 * wires, pills, dimensions, sequence frames, or sibling notes), searches
 * flipped text direction, outward distance steps, edge `along` nudges, and
 * fallback sides with monotonic collision-first scoring.
 */

import type { NoteSide, Point, Rect, ResolvedNote, Side } from '#src/ir'

import {
  UNIT,
  inflateRect,
  noteContentRect,
  rectsOverlap,
  segmentIntersectsRect,
  segmentsCross,
} from './geom'

const DIAG = Math.SQRT1_2

/**
 * Unit outward direction vectors for each of the 8 compass callout sides.
 */
export const NOTE_VECTORS: Record<NoteSide, Point> = {
  n: [0, -1],
  ne: [DIAG, -DIAG],
  e: [1, 0],
  se: [DIAG, DIAG],
  s: [0, 1],
  sw: [-DIAG, DIAG],
  w: [-1, 0],
  nw: [-DIAG, -DIAG],
}

/**
 * Default compass side priority order when `note.side` is omitted.
 */
export const NOTE_SIDE_ORDER: readonly NoteSide[] = [
  'ne',
  'e',
  'se',
  'n',
  's',
  'nw',
  'w',
  'sw',
]

const FALLBACK_SIDES: Record<NoteSide, readonly NoteSide[]> = {
  n: ['ne', 'nw', 'e', 'w', 's', 'se', 'sw'],
  ne: ['n', 'e', 'nw', 'se', 's', 'w', 'sw'],
  e: ['ne', 'se', 'n', 's', 'w', 'nw', 'sw'],
  se: ['e', 's', 'ne', 'sw', 'n', 'w', 'nw'],
  s: ['se', 'sw', 'e', 'w', 'n', 'ne', 'nw'],
  sw: ['s', 'w', 'se', 'nw', 'n', 'e', 'ne'],
  w: ['nw', 'sw', 'n', 's', 'e', 'ne', 'se'],
  nw: ['n', 'w', 'ne', 'sw', 's', 'e', 'se'],
}

const DIST_STEPS_U: readonly number[] = [0.5, 1, 1.5, 2, 2.5, 3, 4]
const FALLBACK_DIST_STEPS_U: readonly number[] = [0, 1, 2]
const ALONG_NUDGES: readonly number[] = [0.35, 0.65, 0.25, 0.75]

const WEIGHT_BOX = 100_000
const WEIGHT_LEADER = 80_000
const WEIGHT_SEG_BOX = 40_000
const WEIGHT_SEG_LEADER = 15_000

/**
 * Obstacle inputs and target resolver for {@link solveDirectionalNote}.
 */
export interface NoteSearchInput {
  readonly note: ResolvedNote
  readonly distPx: number
  readonly boxObstacles: readonly Rect[]
  readonly leaderObstacles: readonly Rect[]
  readonly segmentObstacles: readonly (readonly [Point, Point])[]
  readonly resolveTarget: (side: NoteSide, along?: number) => Point
}

/**
 * Solved callout placement returned by {@link solveDirectionalNote}.
 */
export interface SolvedNotePlacement {
  readonly target: Point
  readonly anchor: Point
  readonly flip: boolean
  readonly collisions: number
}

interface _CandidateScore {
  readonly target: Point
  readonly anchor: Point
  readonly flip: boolean
  readonly collisions: number
  readonly score: number
}

function is_vertical_side(side: NoteSide): boolean {
  return side === 'n' || side === 's'
}

function is_cardinal(side: NoteSide): side is Side {
  return side === 'n' || side === 's' || side === 'e' || side === 'w'
}

function count_box_hits(box: Rect, obstacles: readonly Rect[]): number {
  let hits = 0
  for (const obs of obstacles) {
    if (rectsOverlap(box, obs, -2)) hits += 1
  }
  return hits
}

function count_seg_box_hits(
  box: Rect,
  segments: readonly (readonly [Point, Point])[],
): number {
  const padded = inflateRect(box, 2)
  let hits = 0
  for (const [a, b] of segments) {
    if (segmentIntersectsRect(a, b, padded, 0.1)) hits += 1
  }
  return hits
}

function count_leader_hits(
  target: Point,
  anchor: Point,
  obstacles: readonly Rect[],
): number {
  let hits = 0
  for (const obs of obstacles) {
    if (segmentIntersectsRect(target, anchor, obs, 0.5)) hits += 1
  }
  return hits
}

function count_leader_crosses(
  target: Point,
  anchor: Point,
  segments: readonly (readonly [Point, Point])[],
): number {
  let hits = 0
  for (const [a, b] of segments) {
    if (segmentsCross(target, anchor, a, b)) hits += 1
  }
  return hits
}

function evaluate_candidate(
  input: NoteSearchInput,
  side: NoteSide,
  distPx: number,
  flip: boolean,
  penalty: number,
  along?: number,
): _CandidateScore {
  const target = input.resolveTarget(side, along)
  const [vx, vy] = NOTE_VECTORS[side]
  const anchor: Point = [target[0] + vx * distPx, target[1] + vy * distPx]
  const box = noteContentRect(anchor, input.note.text, flip, input.note.n)
  const boxHits = count_box_hits(box, input.boxObstacles)
  const segBoxHits = count_seg_box_hits(box, input.segmentObstacles)
  const leaderHits = count_leader_hits(
    target,
    anchor,
    input.leaderObstacles,
  )
  const leaderCross = count_leader_crosses(
    target,
    anchor,
    input.segmentObstacles,
  )
  const collisions = boxHits + segBoxHits + leaderHits + leaderCross
  const score =
    boxHits * WEIGHT_BOX +
    leaderHits * WEIGHT_LEADER +
    segBoxHits * WEIGHT_SEG_BOX +
    leaderCross * WEIGHT_SEG_LEADER +
    penalty
  return { target, anchor, flip, collisions, score }
}

function default_flip_for(side: NoteSide): boolean {
  return NOTE_VECTORS[side][0] < 0
}

function flip_options(side: NoteSide): readonly boolean[] {
  const base = default_flip_for(side)
  return is_vertical_side(side) ? [base, !base] : [base]
}

function pick_better(
  current: _CandidateScore,
  next: _CandidateScore,
): _CandidateScore {
  return next.score < current.score ? next : current
}

function try_side_flips(
  input: NoteSearchInput,
  side: NoteSide,
  distPx: number,
  basePenalty: number,
  best: _CandidateScore,
  along?: number,
): _CandidateScore {
  let acc = best
  const baseFlip = default_flip_for(side)
  for (const flip of flip_options(side)) {
    const flipPen = flip === baseFlip ? 0 : 40
    const cand = evaluate_candidate(
      input,
      side,
      distPx,
      flip,
      basePenalty + flipPen,
      along,
    )
    acc = pick_better(acc, cand)
  }
  return acc
}

function try_cardinal_nudges(
  input: NoteSearchInput,
  side: NoteSide,
  distPx: number,
  basePenalty: number,
  best: _CandidateScore,
): _CandidateScore {
  if (!is_cardinal(side) || best.collisions === 0) return best
  let acc = best
  for (const along of ALONG_NUDGES) {
    acc = try_side_flips(input, side, distPx, basePenalty + 60, acc, along)
  }
  return acc
}

function search_explicit_side_distances(
  input: NoteSearchInput,
  side: NoteSide,
  initial: _CandidateScore,
): _CandidateScore {
  let best = try_side_flips(input, side, input.distPx, 0, initial)
  best = try_cardinal_nudges(input, side, input.distPx, 0, best)
  for (const deltaU of DIST_STEPS_U) {
    const d = input.distPx + deltaU * UNIT
    const pen = deltaU * 80
    best = try_side_flips(input, side, d, pen, best)
    best = try_cardinal_nudges(input, side, d, pen, best)
  }
  return best
}

function search_fallback_sides(
  input: NoteSearchInput,
  side: NoteSide,
  initial: _CandidateScore,
): _CandidateScore {
  if (initial.collisions === 0) return initial
  let best = initial
  const others = FALLBACK_SIDES[side]
  for (let i = 0; i < others.length; i += 1) {
    const alt = others[i]!
    for (const deltaU of FALLBACK_DIST_STEPS_U) {
      const pen = 1500 + i * 100 + deltaU * 80
      best = try_side_flips(
        input,
        alt,
        input.distPx + deltaU * UNIT,
        pen,
        best,
      )
    }
  }
  return best
}

function solve_explicit_side(
  input: NoteSearchInput,
  side: NoteSide,
): _CandidateScore {
  const tier0 = evaluate_candidate(
    input,
    side,
    input.distPx,
    default_flip_for(side),
    0,
  )
  if (tier0.collisions === 0) return tier0
  const extended = search_explicit_side_distances(input, side, tier0)
  return search_fallback_sides(input, side, extended)
}

function search_auto_sides_at_dist(
  input: NoteSearchInput,
  distPx: number,
  basePenalty: number,
  initial: _CandidateScore,
): _CandidateScore {
  let best = initial
  for (let i = 0; i < NOTE_SIDE_ORDER.length; i += 1) {
    const side = NOTE_SIDE_ORDER[i]!
    best = try_side_flips(input, side, distPx, basePenalty + i * 20, best)
  }
  return best
}

function solve_auto_side(input: NoteSearchInput): _CandidateScore {
  const seed = evaluate_candidate(
    input,
    'ne',
    input.distPx,
    default_flip_for('ne'),
    0,
  )
  let best = search_auto_sides_at_dist(input, input.distPx, 0, seed)
  if (best.collisions === 0) return best
  for (const deltaU of [1, 2, 3]) {
    best = search_auto_sides_at_dist(
      input,
      input.distPx + deltaU * UNIT,
      deltaU * 100,
      best,
    )
    if (best.collisions === 0) break
  }
  return best
}

/**
 * Finds the lowest-collision directional callout placement for a
 * {@link ResolvedNote}, honoring `note.side` whenever clear and gracefully
 * clearing chrome, borders, dims, wires, and sibling notes otherwise.
 */
export function solveDirectionalNote(
  input: NoteSearchInput,
): SolvedNotePlacement {
  const best = input.note.side
    ? solve_explicit_side(input, input.note.side)
    : solve_auto_side(input)
  return {
    target: best.target,
    anchor: best.anchor,
    flip: best.flip,
    collisions: best.collisions,
  }
}
