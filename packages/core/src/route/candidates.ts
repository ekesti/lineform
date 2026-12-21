/**
 * Joint multi-side `(startSide, endSide)` candidate routing, asymmetric
 * labeled elbows, parallel channel offsets, and multi-objective route
 * scoring (obstacles, non-ancestor group border clearance, wire crossings,
 * existing label pill overlaps, port congestion, bends, and length).
 */

import type {
  EndpointRef,
  PlannedPart,
  Point,
  Rect,
  ResolvedWire,
  Side,
} from '#src/ir/index.ts'

import { routeAStar } from './astar.ts'
import {
  distance,
  inflateRect,
  rectsOverlap,
  segmentIntersectsRect,
  segmentNearRectBorder,
  segmentRidesRectBorder,
  segmentsCross,
  sideNormal,
  sidePoint,
  simplifyPolyline,
  wirePillRect,
} from './geom.ts'
import type { EndpointPosition, ResolvedWireEnds } from './ports.ts'
import { clampAlong, computeStraightOverlapAlong } from './ports.ts'

const ALL_SIDES: readonly Side[] = ['n', 'e', 's', 'w']
const GROUP_BORDER_CLEARANCE = 6
const ALL_GROUP_BORDER_CLEARANCE = 14
const BORDER_PUSH_PX = 16
const PARALLEL_CHANNEL_STEP = 14
const ASYM_STUB_PX = 18

const SCORE_OBSTACLE = 100_000
const SCORE_GROUP_BORDER = 50_000
const SCORE_CROSSING = 5_000
const SCORE_PILL = 4_000
const SCORE_CONGESTION = 300
const SCORE_BEND = 180
const SCORE_NON_DEFAULT = 25
const SCORE_INTERNAL_DETOUR = 60
const SCORE_NON_CANONICAL_ENTRY = 400
const SCORE_FORK_BREAK = 300

/**
 * Full context needed for joint multi-side candidate routing of one wire.
 */
export interface CandidateRouteContext {
  readonly wire: ResolvedWire
  readonly fromPart: PlannedPart
  readonly toPart: PlannedPart
  readonly defaultEnds: ResolvedWireEnds
  readonly obstacles: readonly Rect[]
  readonly nonAncGroups: readonly Rect[]
  readonly allGroups: readonly Rect[]
  readonly placedSegments: readonly (readonly [Point, Point])[]
  readonly placedPills: readonly Rect[]
  readonly sideUsage: ReadonlyMap<string, number>
  readonly usedSegments: ReadonlySet<string>
  readonly parallelSlot: number
  readonly pickLabel: (points: readonly Point[]) => Point | undefined
}

/**
 * Winning routed candidate with chosen endpoints and label position.
 */
export interface ChosenRoute {
  readonly points: readonly Point[]
  readonly startSide: Side
  readonly endSide: Side
  readonly start: Point
  readonly end: Point
  readonly labelAt?: Point
}

function isHorizontal(side: Side): boolean {
  return side === 'e' || side === 'w'
}

function sideAxis(side: Side): 'h' | 'v' {
  return isHorizontal(side) ? 'h' : 'v'
}

function exitAgrees(start: Point, side: Side, next: Point): boolean {
  const [nx, ny] = sideNormal(side)
  const dx = next[0] - start[0]
  const dy = next[1] - start[1]
  return dx * nx + dy * ny > 0.01
}

function startAgrees(points: readonly Point[], side: Side): boolean {
  const [first, second] = points
  return Boolean(first && second && exitAgrees(first, side, second))
}

function endAgrees(points: readonly Point[], side: Side): boolean {
  const beforeLast = points.at(-2)
  const last = points.at(-1)
  return Boolean(beforeLast && last && exitAgrees(last, side, beforeLast))
}

function endsAgree(
  points: readonly Point[],
  startSide: Side,
  endSide: Side,
): boolean {
  return startAgrees(points, startSide) && endAgrees(points, endSide)
}

function straightLine(
  start: Point,
  startSide: Side,
  end: Point,
  endSide: Side,
): Point[] | undefined {
  const aligned =
    Math.abs(start[0] - end[0]) < 0.01 || Math.abs(start[1] - end[1]) < 0.01
  if (!aligned) return undefined
  const pts: Point[] = [start, end]
  return endsAgree(pts, startSide, endSide) ? pts : undefined
}

const U_CHANNEL_OFFSET = 24

function elbowMidX(
  sx: number,
  ex: number,
  startSide: Side,
  endSide: Side,
  channelOffset: number,
): number {
  if (startSide === 'e' && endSide === 'e') {
    return Math.max(sx, ex) + U_CHANNEL_OFFSET + channelOffset
  }
  if (startSide === 'w' && endSide === 'w') {
    return Math.min(sx, ex) - U_CHANNEL_OFFSET + channelOffset
  }
  return (sx + ex) / 2 + channelOffset
}

function elbowMidY(
  sy: number,
  ey: number,
  startSide: Side,
  endSide: Side,
  channelOffset: number,
): number {
  if (startSide === 'n' && endSide === 'n') {
    return Math.min(sy, ey) - U_CHANNEL_OFFSET + channelOffset
  }
  if (startSide === 's' && endSide === 's') {
    return Math.max(sy, ey) + U_CHANNEL_OFFSET + channelOffset
  }
  return (sy + ey) / 2 + channelOffset
}

function buildStandardElbow(
  start: Point,
  startSide: Side,
  end: Point,
  endSide: Side,
  channelOffset: number,
): Point[] {
  const [sx, sy] = start
  const [ex, ey] = end
  const mx = elbowMidX(sx, ex, startSide, endSide, channelOffset)
  const my = elbowMidY(sy, ey, startSide, endSide, channelOffset)
  const key = `${sideAxis(startSide)}${sideAxis(endSide)}`
  const bends: Record<string, Point[]> = {
    hh: [
      [mx, sy],
      [mx, ey],
    ],
    vv: [
      [sx, my],
      [ex, my],
    ],
    hv: [[ex, sy]],
    vh: [[sx, ey]],
  }
  return simplifyPolyline([start, ...(bends[key] ?? []), end])
}

function buildAsymmetricHhElbows(
  start: Point,
  end: Point,
  label: string,
): Point[][] {
  const [sx, sy] = start
  const [ex, ey] = end
  const spanX = Math.abs(ex - sx)
  const pillW = wirePillRect([0, 0], label).w
  const need = pillW + 16
  if (spanX / 2 >= need || spanX <= ASYM_STUB_PX * 2 + 8) return []
  const dir = ex >= sx ? 1 : -1
  const nearEnd = ex - dir * ASYM_STUB_PX
  const nearStart = sx + dir * ASYM_STUB_PX
  return [
    simplifyPolyline([start, [nearEnd, sy], [nearEnd, ey], end]),
    simplifyPolyline([start, [nearStart, sy], [nearStart, ey], end]),
  ]
}

function buildAsymmetricVvElbows(
  start: Point,
  end: Point,
  label: string,
): Point[][] {
  const [sx, sy] = start
  const [ex, ey] = end
  const spanY = Math.abs(ey - sy)
  if (spanY <= ASYM_STUB_PX * 2 + 8 || !label) return []
  const dir = ey >= sy ? 1 : -1
  const nearEnd = ey - dir * ASYM_STUB_PX
  const nearStart = sy + dir * ASYM_STUB_PX
  return [
    simplifyPolyline([start, [sx, nearEnd], [ex, nearEnd], end]),
    simplifyPolyline([start, [sx, nearStart], [ex, nearStart], end]),
  ]
}

function buildAsymmetricCandidates(
  start: Point,
  end: Point,
  axisKey: string,
  label: string | undefined,
  parallelSlot: number,
): Point[][] {
  if (!label || parallelSlot !== 0) return []
  if (axisKey === 'hh') return buildAsymmetricHhElbows(start, end, label)
  if (axisKey === 'vv') return buildAsymmetricVvElbows(start, end, label)
  return []
}

function spansOverlap1D(
  a0: number,
  a1: number,
  b0: number,
  b1: number,
): boolean {
  return Math.max(a0, a1) > b0 && Math.min(a0, a1) < b1
}

function strictlyBetween(val: number, a: number, b: number): boolean {
  const lo = Math.min(a, b) + 6
  const hi = Math.max(a, b) - 6
  return val >= lo && val <= hi
}

function borderEscapeCoords(
  startC: number,
  endC: number,
  borderC: number,
): number[] {
  const dir = endC >= startC ? 1 : -1
  const outMid = (borderC + endC) / 2
  const inMid = (startC + borderC) / 2
  const raw = [
    outMid,
    borderC + dir * BORDER_PUSH_PX,
    borderC - dir * BORDER_PUSH_PX,
    inMid,
  ]
  return raw.filter((c) => strictlyBetween(c, startC, endC))
}

function collectBorderClearedHh(
  start: Point,
  end: Point,
  allGroups: readonly Rect[],
): Point[][] {
  const out: Point[][] = []
  const [sx, sy] = start
  const [ex, ey] = end
  for (const g of allGroups) {
    if (
      !spansOverlap1D(
        sy,
        ey,
        g.y - ALL_GROUP_BORDER_CLEARANCE,
        g.y + g.h + ALL_GROUP_BORDER_CLEARANCE,
      )
    ) {
      continue
    }
    for (const bx of [g.x, g.x + g.w]) {
      for (const mx of borderEscapeCoords(sx, ex, bx)) {
        out.push(simplifyPolyline([start, [mx, sy], [mx, ey], end]))
      }
    }
  }
  return out
}

function collectBorderClearedVv(
  start: Point,
  end: Point,
  allGroups: readonly Rect[],
): Point[][] {
  const out: Point[][] = []
  const [sx, sy] = start
  const [ex, ey] = end
  for (const g of allGroups) {
    if (
      !spansOverlap1D(
        sx,
        ex,
        g.x - ALL_GROUP_BORDER_CLEARANCE,
        g.x + g.w + ALL_GROUP_BORDER_CLEARANCE,
      )
    ) {
      continue
    }
    for (const by of [g.y, g.y + g.h]) {
      for (const my of borderEscapeCoords(sy, ey, by)) {
        out.push(simplifyPolyline([start, [sx, my], [ex, my], end]))
      }
    }
  }
  return out
}

function buildBorderClearedCandidates(
  start: Point,
  end: Point,
  axisKey: string,
  allGroups: readonly Rect[],
): Point[][] {
  if (allGroups.length === 0) return []
  if (axisKey === 'hh') return collectBorderClearedHh(start, end, allGroups)
  if (axisKey === 'vv') return collectBorderClearedVv(start, end, allGroups)
  return []
}

/**
 * Generates candidate fast orthogonal polylines (straight, asymmetric
 * labeled elbows, group-border-clearing elbows, and
 * standard/parallel-offset elbow) for a side pair.
 */
export function buildFastPolylines(
  start: Point,
  startSide: Side,
  end: Point,
  endSide: Side,
  label: string | undefined,
  parallelSlot: number,
  allGroups: readonly Rect[] = [],
): Point[][] {
  const straight = straightLine(start, startSide, end, endSide)
  if (straight) return [straight]
  const axisKey = `${sideAxis(startSide)}${sideAxis(endSide)}`
  const out = [
    ...buildAsymmetricCandidates(start, end, axisKey, label, parallelSlot),
    ...buildBorderClearedCandidates(start, end, axisKey, allGroups),
  ]
  const offset = parallelSlot * PARALLEL_CHANNEL_STEP
  out.push(buildStandardElbow(start, startSide, end, endSide, offset))
  return out.filter(
    (pts) => pts.length >= 2 && endsAgree(pts, startSide, endSide),
  )
}

function countSingleSegmentHits(
  a: Point,
  b: Point,
  rects: readonly Rect[],
  checker: (a: Point, b: Point, rect: Rect) => boolean,
): number {
  let hits = 0
  for (const r of rects) {
    if (checker(a, b, r)) hits += 1
  }
  return hits
}

function countSegmentRectHits(
  points: readonly Point[],
  rects: readonly Rect[],
  checker: (a: Point, b: Point, rect: Rect) => boolean,
): number {
  let hits = 0
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (a && b) hits += countSingleSegmentHits(a, b, rects, checker)
  }
  return hits
}

function countSegmentCrossings(
  a: Point,
  b: Point,
  placed: readonly (readonly [Point, Point])[],
): number {
  let count = 0
  for (const [p1, p2] of placed) {
    if (segmentsCross(a, b, p1, p2)) count += 1
  }
  return count
}

function countWireCrossings(
  points: readonly Point[],
  placed: readonly (readonly [Point, Point])[],
): number {
  let count = 0
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (a && b) count += countSegmentCrossings(a, b, placed)
  }
  return count
}

function countLabelBoxOverlaps(
  labelAt: Point | undefined,
  label: string | undefined,
  placedPills: readonly Rect[],
): number {
  if (!label || !labelAt) return 0
  const myPill = wirePillRect(labelAt, label)
  let hits = 0
  for (const other of placedPills) {
    if (rectsOverlap(myPill, other, 0)) hits += 1
  }
  return hits
}

function countPillOverlaps(
  points: readonly Point[],
  labelAt: Point | undefined,
  label: string | undefined,
  placedPills: readonly Rect[],
): number {
  if (placedPills.length === 0) return 0
  const segHits = countSegmentRectHits(points, placedPills, (a, b, r) =>
    segmentIntersectsRect(a, b, r, 0),
  )
  return segHits + countLabelBoxOverlaps(labelAt, label, placedPills)
}

function polylineLength(points: readonly Point[]): number {
  let total = 0
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (a && b) total += distance(a, b)
  }
  return total
}

function segmentFitsLabel(a: Point, b: Point, need: number): boolean {
  return Math.abs(a[1] - b[1]) < 0.5 && Math.abs(b[0] - a[0]) >= need
}

function hasWideHorizontalArm(
  points: readonly Point[],
  need: number,
): boolean {
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (a && b && segmentFitsLabel(a, b, need)) return true
  }
  return false
}

function labelArmPenalty(
  points: readonly Point[],
  labelAt: Point | undefined,
  label: string | undefined,
): number {
  if (!label || !labelAt) return 0
  const need = wirePillRect(labelAt, label).w + 8
  return hasWideHorizontalArm(points, need) ? 0 : 120
}

interface ScoredCandidate {
  readonly route: ChosenRoute
  readonly score: number
  readonly clean: boolean
  readonly ideal: boolean
}

function isFannedSide(pos: EndpointPosition, side: Side): boolean {
  return side === pos.side && Math.abs(pos.along - 0.5) > 0.01
}

function endCongestion(
  usage: ReadonlyMap<string, number>,
  partId: string,
  side: Side,
  defaultPos: EndpointPosition,
): number {
  if (isFannedSide(defaultPos, side)) return 0
  return usage.get(`${partId}:${side}`) ?? 0
}

function sideCongestion(
  ctx: CandidateRouteContext,
  startSide: Side,
  endSide: Side,
): number {
  return (
    endCongestion(
      ctx.sideUsage,
      ctx.fromPart.scopedId,
      startSide,
      ctx.defaultEnds.from,
    ) +
    endCongestion(
      ctx.sideUsage,
      ctx.toPart.scopedId,
      endSide,
      ctx.defaultEnds.to,
    )
  )
}

function isVerticalSide(side: Side): boolean {
  return side === 'n' || side === 's'
}

function isStrictlyRightward(fromRect: Rect, toRect: Rect): boolean {
  return fromRect.x + fromRect.w < toRect.x
}

function rightwardVerticalEntryPenalty(
  ctx: CandidateRouteContext,
  startSide: Side,
  endSide: Side,
): number {
  if (ctx.wire.curve === 'smooth') return 0
  return startSide === 'e' &&
    isStrictlyRightward(ctx.fromPart.rect, ctx.toPart.rect) &&
    isVerticalSide(endSide)
    ? SCORE_NON_CANONICAL_ENTRY
    : 0
}

function fannedForkBreakPenalty(
  ctx: CandidateRouteContext,
  startSide: Side,
): number {
  if (ctx.wire.curve === 'smooth') return 0
  const defaultFrom = ctx.defaultEnds.from
  return isFannedSide(defaultFrom, defaultFrom.side) &&
    startSide !== defaultFrom.side
    ? SCORE_FORK_BREAK
    : 0
}

function countBendsInsideGroup(
  points: readonly Point[],
  group: Rect,
): number {
  let count = 0
  for (let i = 1; i < points.length - 1; i += 1) {
    const pt = points[i]
    if (pt && pointInsideRect(pt, group)) count += 1
  }
  return count
}

function internalGroupDetourPenalty(
  points: readonly Point[],
  start: Point,
  end: Point,
  allGroups: readonly Rect[],
): number {
  let hits = 0
  for (const g of allGroups) {
    if (pointInsideRect(start, g) !== pointInsideRect(end, g)) {
      hits += countBendsInsideGroup(points, g)
    }
  }
  return hits * SCORE_INTERNAL_DETOUR
}

function isDefaultSidePair(
  ctx: CandidateRouteContext,
  startSide: Side,
  endSide: Side,
): boolean {
  return (
    startSide === ctx.defaultEnds.from.side &&
    endSide === ctx.defaultEnds.to.side
  )
}

function isIdealStraight(
  clean: boolean,
  crossings: number,
  pillHits: number,
  pointCount: number,
): boolean {
  return clean && crossings === 0 && pillHits === 0 && pointCount === 2
}

function scorePolyline(
  points: readonly Point[],
  startSide: Side,
  endSide: Side,
  start: Point,
  end: Point,
  ctx: CandidateRouteContext,
): ScoredCandidate {
  const obsHits = countSegmentRectHits(points, ctx.obstacles, (a, b, r) =>
    segmentIntersectsRect(a, b, r, 0.5),
  )
  const nonAncHits = countSegmentRectHits(
    points,
    ctx.nonAncGroups,
    (a, b, r) => segmentNearRectBorder(a, b, r, GROUP_BORDER_CLEARANCE),
  )
  const allBorderHits = countSegmentRectHits(
    points,
    ctx.allGroups,
    (a, b, r) =>
      segmentRidesRectBorder(a, b, r, ALL_GROUP_BORDER_CLEARANCE),
  )
  const grpHits = nonAncHits + allBorderHits
  const labelAt = ctx.wire.label ? ctx.pickLabel(points) : undefined
  const crossings = countWireCrossings(points, ctx.placedSegments)
  const pillHits = countPillOverlaps(
    points,
    labelAt,
    ctx.wire.label,
    ctx.placedPills,
  )
  const score =
    obsHits * SCORE_OBSTACLE +
    grpHits * SCORE_GROUP_BORDER +
    crossings * SCORE_CROSSING +
    pillHits * SCORE_PILL +
    sideCongestion(ctx, startSide, endSide) * SCORE_CONGESTION +
    Math.max(0, points.length - 2) * SCORE_BEND +
    polylineLength(points) * 0.5 +
    labelArmPenalty(points, labelAt, ctx.wire.label) +
    internalGroupDetourPenalty(points, start, end, ctx.allGroups) +
    rightwardVerticalEntryPenalty(ctx, startSide, endSide) +
    fannedForkBreakPenalty(ctx, startSide) +
    (isDefaultSidePair(ctx, startSide, endSide) ? 0 : SCORE_NON_DEFAULT)
  const route: ChosenRoute = labelAt
    ? { points, startSide, endSide, start, end, labelAt }
    : { points, startSide, endSide, start, end }
  const clean = obsHits === 0 && grpHits === 0
  return {
    route,
    score,
    clean,
    ideal: isIdealStraight(clean, crossings, pillHits, points.length),
  }
}

function candidateSidesFor(
  ref: EndpointRef,
  defaultSide: Side,
): readonly Side[] {
  if (ref.side || ref.portId) return [defaultSide]
  return [defaultSide, ...ALL_SIDES.filter((s) => s !== defaultSide)]
}

function resolveCandidateEnd(
  ref: EndpointRef,
  side: Side,
  defaultPos: EndpointPosition,
  rect: Rect,
  parallelSlot: number,
): Point {
  if (side === defaultPos.side) return defaultPos.at
  const along = ref.along ?? clampAlong(0.5 + parallelSlot * 0.26)
  return sidePoint(rect, side, along)
}

function isFreeEnd(ref: EndpointRef): boolean {
  return ref.along === undefined && ref.portId === undefined
}

function tryStraightCandidatePoints(
  sSide: Side,
  eSide: Side,
  ctx: CandidateRouteContext,
): { start: Point; end: Point } | undefined {
  if (ctx.parallelSlot !== 0) return undefined
  if (!isFreeEnd(ctx.wire.from) || !isFreeEnd(ctx.wire.to)) return undefined
  const snap = computeStraightOverlapAlong(
    ctx.fromPart.rect,
    sSide,
    ctx.toPart.rect,
    eSide,
  )
  if (!snap) return undefined
  return {
    start: sidePoint(ctx.fromPart.rect, sSide, snap.alongA),
    end: sidePoint(ctx.toPart.rect, eSide, snap.alongB),
  }
}

function resolveCandidatePairPoints(
  sSide: Side,
  eSide: Side,
  ctx: CandidateRouteContext,
): { start: Point; end: Point } {
  if (isDefaultSidePair(ctx, sSide, eSide)) {
    return { start: ctx.defaultEnds.from.at, end: ctx.defaultEnds.to.at }
  }
  const snapped = tryStraightCandidatePoints(sSide, eSide, ctx)
  if (snapped) return snapped
  return {
    start: resolveCandidateEnd(
      ctx.wire.from,
      sSide,
      ctx.defaultEnds.from,
      ctx.fromPart.rect,
      ctx.parallelSlot,
    ),
    end: resolveCandidateEnd(
      ctx.wire.to,
      eSide,
      ctx.defaultEnds.to,
      ctx.toPart.rect,
      ctx.parallelSlot,
    ),
  }
}

function pointInsideRect(pt: Point, r: Rect): boolean {
  return (
    pt[0] > r.x && pt[0] < r.x + r.w && pt[1] > r.y && pt[1] < r.y + r.h
  )
}

function buildAStarObstacles(
  start: Point,
  end: Point,
  obstacles: readonly Rect[],
  nonAncGroups: readonly Rect[],
): Rect[] {
  const out = [...obstacles]
  for (const grp of nonAncGroups) {
    const padded = inflateRect(grp, GROUP_BORDER_CLEARANCE)
    if (!pointInsideRect(start, padded) && !pointInsideRect(end, padded)) {
      out.push(padded)
    }
  }
  return out
}

function pickBetter(
  a: ScoredCandidate | undefined,
  b: ScoredCandidate | undefined,
): ScoredCandidate | undefined {
  if (!a) return b
  if (!b) return a
  return b.score < a.score ? b : a
}

function evaluatePairFast(
  sSide: Side,
  eSide: Side,
  ctx: CandidateRouteContext,
): ScoredCandidate | undefined {
  const { start, end } = resolveCandidatePairPoints(sSide, eSide, ctx)
  const polylines = buildFastPolylines(
    start,
    sSide,
    end,
    eSide,
    ctx.wire.label,
    ctx.parallelSlot,
    ctx.allGroups,
  )
  let best: ScoredCandidate | undefined
  for (const pts of polylines) {
    const scored = scorePolyline(pts, sSide, eSide, start, end, ctx)
    best = pickBetter(best, scored)
  }
  return best
}

function topAStarPairs(
  sSides: readonly Side[],
  eSides: readonly Side[],
): (readonly [Side, Side])[] {
  const pairs: (readonly [Side, Side])[] = []
  for (const s of sSides.slice(0, 2)) {
    for (const e of eSides.slice(0, 2)) {
      pairs.push([s, e])
    }
  }
  return pairs.slice(0, 4)
}

function evaluateSingleAStarPair(
  sSide: Side,
  eSide: Side,
  ctx: CandidateRouteContext,
): ScoredCandidate | undefined {
  const { start, end } = resolveCandidatePairPoints(sSide, eSide, ctx)
  const astarObs = buildAStarObstacles(
    start,
    end,
    ctx.obstacles,
    ctx.nonAncGroups,
  )
  const pts = routeAStar({
    start,
    startSide: sSide,
    end,
    endSide: eSide,
    obstacles: astarObs,
    groupBorders: ctx.allGroups,
    usedSegments: ctx.usedSegments,
  })
  return pts ? scorePolyline(pts, sSide, eSide, start, end, ctx) : undefined
}

function evaluateAStarFallback(
  sSides: readonly Side[],
  eSides: readonly Side[],
  ctx: CandidateRouteContext,
): ScoredCandidate | undefined {
  let best: ScoredCandidate | undefined
  for (const [sSide, eSide] of topAStarPairs(sSides, eSides)) {
    best = pickBetter(best, evaluateSingleAStarPair(sSide, eSide, ctx))
  }
  return best
}

function isIdealShortCircuit(cand: ScoredCandidate | undefined): boolean {
  return Boolean(cand?.ideal)
}

interface GridScanAcc {
  bestClean?: ScoredCandidate
  bestAny?: ScoredCandidate
}

function updateScanAcc(
  acc: GridScanAcc,
  cand: ScoredCandidate | undefined,
): void {
  acc.bestAny = pickBetter(acc.bestAny, cand)
  if (cand?.clean) acc.bestClean = pickBetter(acc.bestClean, cand)
}

function scanRowForStartSide(
  sSide: Side,
  eSides: readonly Side[],
  skipDefault: boolean,
  ctx: CandidateRouteContext,
  acc: GridScanAcc,
): void {
  for (let j = 0; j < eSides.length; j += 1) {
    if (skipDefault && j === 0) continue
    updateScanAcc(acc, evaluatePairFast(sSide, eSides[j]!, ctx))
  }
}

function scanFastSideGrid(
  sSides: readonly Side[],
  eSides: readonly Side[],
  firstFast: ScoredCandidate | undefined,
  ctx: CandidateRouteContext,
): GridScanAcc {
  const acc: GridScanAcc = {}
  updateScanAcc(acc, firstFast)
  for (let i = 0; i < sSides.length; i += 1) {
    scanRowForStartSide(sSides[i]!, eSides, i === 0, ctx, acc)
  }
  return acc
}

function defaultFallbackRoute(ctx: CandidateRouteContext): ChosenRoute {
  const { from, to } = ctx.defaultEnds
  const points = buildStandardElbow(from.at, from.side, to.at, to.side, 0)
  return {
    points,
    startSide: from.side,
    endSide: to.side,
    start: from.at,
    end: to.at,
  }
}

/**
 * Evaluates valid `(startSide, endSide)` candidate pairs and selects the
 * highest-scoring obstacle-free, group-border-safe orthogonal route.
 */
export function selectBestMultiSideRoute(
  ctx: CandidateRouteContext,
): ChosenRoute {
  const sSides = candidateSidesFor(ctx.wire.from, ctx.defaultEnds.from.side)
  const eSides = candidateSidesFor(ctx.wire.to, ctx.defaultEnds.to.side)
  const firstFast = evaluatePairFast(sSides[0]!, eSides[0]!, ctx)
  if (isIdealShortCircuit(firstFast)) return firstFast!.route
  const { bestClean, bestAny } = scanFastSideGrid(
    sSides,
    eSides,
    firstFast,
    ctx,
  )
  if (bestClean) return bestClean.route
  const winner = pickBetter(
    bestAny,
    evaluateAStarFallback(sSides, eSides, ctx),
  )
  return winner ? winner.route : defaultFallbackRoute(ctx)
}
