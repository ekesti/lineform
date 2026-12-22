/**
 * Obstacle-aware smooth cubic Bézier wire routing (`curve='smooth'`) and
 * unified smooth-curve label pill placement.
 *
 * Evaluates valid `(startSide, endSide)` pairs across standard, tight, and
 * perpendicular-bowed cubic handles (falling back to a smoothed A* cubic
 * spline when direct cubics are blocked), scoring the ACTUAL densely
 * sampled Bézier curve against parts, part borders, chrome/port labels,
 * non-ancestor group borders, peer wire segments, and peer label pills.
 */

import type {
  EndpointRef,
  PlannedPart,
  Point,
  Rect,
  ResolvedWire,
  Side,
} from '#src/ir'

import { routeAStar } from './astar'
import {
  buildSmoothCurve,
  evalCubicPoint,
  sampleSmoothSegments,
  smoothCubicPath,
} from './curves'
import {
  PART_BORDER_CLEARANCE,
  distance,
  inflateRect,
  lerp,
  rectsOverlap,
  segmentIntersectsRect,
  segmentNearRectBorder,
  segmentsCross,
  sidePoint,
  wirePillRect,
} from './geom'
import type { EndpointPosition, ResolvedWireEnds } from './ports'
import { clampAlong } from './ports'

const ALL_SIDES: readonly Side[] = ['n', 'e', 's', 'w']
const GROUP_BORDER_CLEARANCE = 6
const CHROME_SEGMENT_PAD = 4
const WIRE_COMFORT_PAD = 8
const PART_COMFORT_PAD = 6
const SAMPLE_STEPS = 12

const SCORE_OBSTACLE = 100_000
const SCORE_CHROME = 60_000
const SCORE_BORDER = 50_000
const SCORE_CROSSING = 5_000
const SCORE_PILL = 4_000
const SCORE_CONGESTION = 300
const SCORE_NON_DEFAULT = 25

const SMOOTH_LABEL_TS: readonly number[] = [
  0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65, 0.3, 0.7, 0.25, 0.75, 0.2, 0.8,
  0.16, 0.84,
]

interface _CubicShapeVariant {
  readonly handleFactor: number
  readonly bowPx: number
}

const BASE_CUBIC_VARIANTS: readonly _CubicShapeVariant[] = [
  { handleFactor: 0.42, bowPx: 0 },
  { handleFactor: 0.26, bowPx: 0 },
  { handleFactor: 0.36, bowPx: 32 },
  { handleFactor: 0.36, bowPx: -32 },
]

const WIDE_CUBIC_VARIANTS: readonly _CubicShapeVariant[] = [
  { handleFactor: 0.36, bowPx: 64 },
  { handleFactor: 0.36, bowPx: -64 },
  { handleFactor: 0.36, bowPx: 96 },
  { handleFactor: 0.36, bowPx: -96 },
]

/**
 * Full context for obstacle-aware smooth Bézier wire routing.
 */
export interface SmoothCurveRouteContext {
  readonly wire: ResolvedWire
  readonly fromPart: PlannedPart
  readonly toPart: PlannedPart
  readonly defaultEnds: ResolvedWireEnds
  readonly obstacles: readonly Rect[]
  readonly nonEndpointParts: readonly Rect[]
  readonly partRects: readonly Rect[]
  readonly nonAncGroups: readonly Rect[]
  readonly allGroups: readonly Rect[]
  readonly chromeObstacles: readonly Rect[]
  readonly labelObstacles: readonly Rect[]
  readonly placedSegments: readonly (readonly [Point, Point])[]
  readonly placedPills: readonly Rect[]
  readonly sideUsage: ReadonlyMap<string, number>
  readonly usedSegments: ReadonlySet<string>
  readonly parallelSlot: number
  readonly canonicalForward: boolean
}

/**
 * Chosen obstacle-aware smooth curve route and unobstructed label position.
 */
export interface ChosenSmoothRoute {
  readonly points: readonly Point[]
  readonly d: string
  readonly startSide: Side
  readonly endSide: Side
  readonly labelAt?: Point
}

interface _SmoothLabelEnv {
  readonly label: string
  readonly partRects: readonly Rect[]
  readonly labelObstacles: readonly Rect[]
  readonly placedPills: readonly Rect[]
  readonly otherSegments: readonly (readonly [Point, Point])[]
}

interface _LabelChoice {
  readonly point: Point
  readonly tier: number
  readonly distMid: number
}

function pill_hits_any_rect(
  pill: Rect,
  rects: readonly Rect[],
  pad: number,
): boolean {
  for (const r of rects) {
    const target = pad > 0 ? inflateRect(r, pad) : r
    if (rectsOverlap(pill, target, 0)) return true
  }
  return false
}

function pill_hits_any_segment(
  pill: Rect,
  segments: readonly (readonly [Point, Point])[],
  pad = 2,
): boolean {
  const padded = inflateRect(pill, pad)
  for (const [a, b] of segments) {
    if (segmentIntersectsRect(a, b, padded, 0)) return true
  }
  return false
}

function has_comfortable_clearance(
  pill: Rect,
  env: _SmoothLabelEnv,
): boolean {
  return (
    !pill_hits_any_rect(pill, env.partRects, PART_COMFORT_PAD) &&
    !pill_hits_any_segment(pill, env.otherSegments, WIRE_COMFORT_PAD)
  )
}

function score_clear_pill_tier(pill: Rect, env: _SmoothLabelEnv): number {
  if (pill_hits_any_segment(pill, env.otherSegments, 2)) return 3
  return has_comfortable_clearance(pill, env) ? 5 : 4
}

function score_smooth_label_tier(
  point: Point,
  env: _SmoothLabelEnv,
): number {
  const pill = wirePillRect(point, env.label)
  if (pill_hits_any_rect(pill, env.partRects, 2)) return 0
  if (pill_hits_any_rect(pill, env.placedPills, 2)) return 1
  if (pill_hits_any_rect(pill, env.labelObstacles, 0)) return 2
  return score_clear_pill_tier(pill, env)
}

function is_better_label_choice(
  cand: _LabelChoice,
  best: _LabelChoice | undefined,
): boolean {
  if (!best) return true
  if (cand.tier !== best.tier) return cand.tier > best.tier
  return cand.distMid < best.distMid
}

function eval_cubic_label_samples(
  p0: Point,
  c1: Point,
  c2: Point,
  p3: Point,
  segIndex: number,
  segCount: number,
  env: _SmoothLabelEnv,
  initial: _LabelChoice | undefined,
): _LabelChoice | undefined {
  let best = initial
  for (const t of SMOOTH_LABEL_TS) {
    const point = evalCubicPoint(p0, c1, c2, p3, t)
    const tier = score_smooth_label_tier(point, env)
    const globalT = (segIndex + t) / segCount
    const cand: _LabelChoice = {
      point,
      tier,
      distMid: Math.abs(globalT - 0.5),
    }
    if (is_better_label_choice(cand, best)) best = cand
  }
  return best
}

function fallback_smooth_midpoint(
  points: readonly Point[],
): Point | undefined {
  if (points.length < 4) return points[0]
  return evalCubicPoint(points[0]!, points[1]!, points[2]!, points[3]!, 0.5)
}

function is_valid_cubic_chain(points: readonly Point[]): boolean {
  return points.length >= 4 && (points.length - 1) % 3 === 0
}

function scan_cubic_chain_labels(
  points: readonly Point[],
  env: _SmoothLabelEnv,
): Point | undefined {
  const segCount = (points.length - 1) / 3
  let best: _LabelChoice | undefined
  for (let s = 0; s < segCount; s += 1) {
    const i = s * 3
    best = eval_cubic_label_samples(
      points[i]!,
      points[i + 1]!,
      points[i + 2]!,
      points[i + 3]!,
      s,
      segCount,
      env,
      best,
    )
  }
  return best?.point
}

/**
 * Picks the cleanest unobstructed label position along a single- or
 * multi-segment smooth cubic Bézier curve, clearing all parts, port labels,
 * group chrome/borders, peer pills, and peer wire segments.
 */
export function pickSmoothLabelPoint(
  points: readonly Point[],
  label: string | undefined,
  partRects: readonly Rect[],
  labelObstacles: readonly Rect[],
  placedPills: readonly Rect[],
  otherSegments: readonly (readonly [Point, Point])[],
): Point | undefined {
  if (!label || !is_valid_cubic_chain(points)) {
    return fallback_smooth_midpoint(points)
  }
  return scan_cubic_chain_labels(points, {
    label,
    partRects,
    labelObstacles,
    placedPills,
    otherSegments,
  })
}

function count_seg_list_hits(
  segments: readonly (readonly [Point, Point])[],
  rects: readonly Rect[],
  test: (a: Point, b: Point, r: Rect) => boolean,
): number {
  let hits = 0
  for (const [a, b] of segments) {
    for (const r of rects) {
      if (test(a, b, r)) hits += 1
    }
  }
  return hits
}

function count_smooth_crossings(
  segments: readonly (readonly [Point, Point])[],
  placedSegments: readonly (readonly [Point, Point])[],
): number {
  let count = 0
  for (const [a, b] of segments) {
    for (const [p1, p2] of placedSegments) {
      if (segmentsCross(a, b, p1, p2)) count += 1
    }
  }
  return count
}

function segments_length(
  segments: readonly (readonly [Point, Point])[],
): number {
  let total = 0
  for (const [a, b] of segments) total += distance(a, b)
  return total
}

function bool_hit(flag: boolean): number {
  return flag ? 1 : 0
}

function count_own_smooth_pill_hits(
  labelAt: Point | undefined,
  ctx: SmoothCurveRouteContext,
): number {
  if (!ctx.wire.label || !labelAt) return 0
  const pill = wirePillRect(labelAt, ctx.wire.label)
  return (
    bool_hit(pill_hits_any_rect(pill, ctx.partRects, 2)) +
    bool_hit(pill_hits_any_rect(pill, ctx.placedPills, 2)) +
    bool_hit(pill_hits_any_rect(pill, ctx.labelObstacles, 0)) +
    bool_hit(pill_hits_any_segment(pill, ctx.placedSegments, 2))
  )
}

interface _ScoredSmooth {
  readonly route: ChosenSmoothRoute
  readonly score: number
  readonly clean: boolean
  readonly ideal: boolean
}

interface _SmoothHitCounts {
  readonly obsHits: number
  readonly chromeHits: number
  readonly borderHits: number
  readonly segPillHits: number
  readonly crossings: number
}

function end_side_usage(
  usage: ReadonlyMap<string, number>,
  partId: string,
  side: Side,
  defaultPos: EndpointPosition,
): number {
  if (side === defaultPos.side && Math.abs(defaultPos.along - 0.5) > 0.01) {
    return 0
  }
  return usage.get(`${partId}:${side}`) ?? 0
}

function measure_smooth_hits(
  segs: readonly (readonly [Point, Point])[],
  ctx: SmoothCurveRouteContext,
): _SmoothHitCounts {
  const partHits = count_seg_list_hits(segs, ctx.obstacles, (a, b, r) =>
    segmentIntersectsRect(a, b, r, 0.5),
  )
  const partNear = count_seg_list_hits(
    segs,
    ctx.nonEndpointParts,
    (a, b, r) =>
      segmentIntersectsRect(
        a,
        b,
        inflateRect(r, PART_BORDER_CLEARANCE - 1),
        0.5,
      ),
  )
  const chromeHits = count_seg_list_hits(
    segs,
    ctx.chromeObstacles,
    (a, b, r) =>
      segmentIntersectsRect(a, b, inflateRect(r, CHROME_SEGMENT_PAD), 0.5),
  )
  const borderHits = count_seg_list_hits(
    segs,
    ctx.nonAncGroups,
    (a, b, r) => segmentNearRectBorder(a, b, r, GROUP_BORDER_CLEARANCE),
  )
  const segPillHits = count_seg_list_hits(
    segs,
    ctx.placedPills,
    (a, b, r) => segmentIntersectsRect(a, b, inflateRect(r, 2), 0),
  )
  return {
    obsHits: partHits + partNear,
    chromeHits,
    borderHits,
    segPillHits,
    crossings: count_smooth_crossings(segs, ctx.placedSegments),
  }
}

function pick_candidate_label(
  points: readonly Point[],
  clean: boolean,
  ctx: SmoothCurveRouteContext,
): Point | undefined {
  if (!ctx.wire.label) return undefined
  if (!clean) return fallback_smooth_midpoint(points)
  return pickSmoothLabelPoint(
    points,
    ctx.wire.label,
    ctx.partRects,
    ctx.labelObstacles,
    ctx.placedPills,
    ctx.placedSegments,
  )
}

function total_side_congestion(
  startSide: Side,
  endSide: Side,
  ctx: SmoothCurveRouteContext,
): number {
  return (
    end_side_usage(
      ctx.sideUsage,
      ctx.fromPart.scopedId,
      startSide,
      ctx.defaultEnds.from,
    ) +
    end_side_usage(
      ctx.sideUsage,
      ctx.toPart.scopedId,
      endSide,
      ctx.defaultEnds.to,
    )
  )
}

function default_side_penalty(
  startSide: Side,
  endSide: Side,
  ctx: SmoothCurveRouteContext,
): number {
  const matches =
    startSide === ctx.defaultEnds.from.side &&
    endSide === ctx.defaultEnds.to.side
  return matches ? 0 : SCORE_NON_DEFAULT
}

function build_chosen_smooth(
  points: readonly Point[],
  d: string,
  startSide: Side,
  endSide: Side,
  labelAt: Point | undefined,
): ChosenSmoothRoute {
  return labelAt
    ? { points, d, startSide, endSide, labelAt }
    : { points, d, startSide, endSide }
}

function is_clean_smooth(hits: _SmoothHitCounts): boolean {
  return (
    hits.obsHits === 0 && hits.chromeHits === 0 && hits.borderHits === 0
  )
}

function is_ideal_smooth(
  clean: boolean,
  crossings: number,
  pillHits: number,
  bowPx: number,
): boolean {
  return clean && crossings === 0 && pillHits === 0 && bowPx === 0
}

function score_smooth_candidate(
  points: readonly Point[],
  d: string,
  startSide: Side,
  endSide: Side,
  bowPx: number,
  ctx: SmoothCurveRouteContext,
): _ScoredSmooth {
  const segs = sampleSmoothSegments(points, SAMPLE_STEPS)
  const hits = measure_smooth_hits(segs, ctx)
  const clean = is_clean_smooth(hits)
  const labelAt = pick_candidate_label(points, clean, ctx)
  const pillHits =
    hits.segPillHits + count_own_smooth_pill_hits(labelAt, ctx)
  const score =
    hits.obsHits * SCORE_OBSTACLE +
    hits.chromeHits * SCORE_CHROME +
    hits.borderHits * SCORE_BORDER +
    hits.crossings * SCORE_CROSSING +
    pillHits * SCORE_PILL +
    total_side_congestion(startSide, endSide, ctx) * SCORE_CONGESTION +
    Math.abs(bowPx) * 1.5 +
    segments_length(segs) * 0.5 +
    default_side_penalty(startSide, endSide, ctx)
  return {
    route: build_chosen_smooth(points, d, startSide, endSide, labelAt),
    score,
    clean,
    ideal: is_ideal_smooth(clean, hits.crossings, pillHits, bowPx),
  }
}

function candidate_sides_for(
  ref: EndpointRef,
  defaultSide: Side,
): readonly Side[] {
  if (ref.side || ref.portId) return [defaultSide]
  return [defaultSide, ...ALL_SIDES.filter((s) => s !== defaultSide)]
}

function resolve_end_point(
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

function pick_better_smooth(
  a: _ScoredSmooth | undefined,
  b: _ScoredSmooth | undefined,
): _ScoredSmooth | undefined {
  if (!a) return b
  if (!b) return a
  return b.score < a.score ? b : a
}

function eval_variant_list(
  variants: readonly _CubicShapeVariant[],
  start: Point,
  sSide: Side,
  end: Point,
  eSide: Side,
  ctx: SmoothCurveRouteContext,
  initial: _ScoredSmooth | undefined,
): _ScoredSmooth | undefined {
  let best = initial
  for (const variant of variants) {
    const built = buildSmoothCurve(
      start,
      sSide,
      end,
      eSide,
      ctx.parallelSlot,
      ctx.canonicalForward,
      variant.handleFactor,
      variant.bowPx,
    )
    const scored = score_smooth_candidate(
      built.points,
      built.d,
      sSide,
      eSide,
      variant.bowPx,
      ctx,
    )
    best = pick_better_smooth(best, scored)
    if (scored.ideal) return scored
  }
  return best
}

function eval_pair_cubic_variants(
  sSide: Side,
  eSide: Side,
  ctx: SmoothCurveRouteContext,
  initial: _ScoredSmooth | undefined,
): _ScoredSmooth | undefined {
  const start = resolve_end_point(
    ctx.wire.from,
    sSide,
    ctx.defaultEnds.from,
    ctx.fromPart.rect,
    ctx.parallelSlot,
  )
  const end = resolve_end_point(
    ctx.wire.to,
    eSide,
    ctx.defaultEnds.to,
    ctx.toPart.rect,
    ctx.parallelSlot,
  )
  const base = eval_variant_list(
    BASE_CUBIC_VARIANTS,
    start,
    sSide,
    end,
    eSide,
    ctx,
    initial,
  )
  if (base?.clean) return base
  return eval_variant_list(
    WIDE_CUBIC_VARIANTS,
    start,
    sSide,
    end,
    eSide,
    ctx,
    base,
  )
}

function move_from_corner(
  corner: Point,
  target: Point,
  dist: number,
): Point {
  const total = distance(corner, target)
  const t = total === 0 ? 0 : Math.min(0.45, dist / total)
  return lerp(corner, target, t)
}

function push_straight_cubic(chain: Point[], a: Point, b: Point): void {
  if (distance(a, b) > 1) {
    chain.push(lerp(a, b, 0.33), lerp(a, b, 0.67), b)
  }
}

function append_smoothed_corner(
  chain: Point[],
  prevAnchor: Point,
  corner: Point,
  next: Point,
): Point {
  const entry = move_from_corner(corner, prevAnchor, 18)
  const exit = move_from_corner(corner, next, 18)
  push_straight_cubic(chain, prevAnchor, entry)
  chain.push(lerp(entry, corner, 0.72), lerp(exit, corner, 0.72), exit)
  return exit
}

function polyline_to_smooth_cubics(points: readonly Point[]): Point[] {
  const [first] = points
  if (!first || points.length < 2) return [...points]
  const chain: Point[] = [first]
  let prevAnchor = first
  for (let i = 1; i < points.length - 1; i += 1) {
    prevAnchor = append_smoothed_corner(
      chain,
      prevAnchor,
      points[i]!,
      points[i + 1]!,
    )
  }
  const last = points.at(-1)!
  chain.push(
    lerp(prevAnchor, last, 0.33),
    lerp(prevAnchor, last, 0.67),
    last,
  )
  return chain
}

function try_astar_smooth_fallback(
  sSide: Side,
  eSide: Side,
  ctx: SmoothCurveRouteContext,
): _ScoredSmooth | undefined {
  const start = resolve_end_point(
    ctx.wire.from,
    sSide,
    ctx.defaultEnds.from,
    ctx.fromPart.rect,
    ctx.parallelSlot,
  )
  const end = resolve_end_point(
    ctx.wire.to,
    eSide,
    ctx.defaultEnds.to,
    ctx.toPart.rect,
    ctx.parallelSlot,
  )
  const astar = routeAStar({
    start,
    startSide: sSide,
    end,
    endSide: eSide,
    obstacles: ctx.obstacles,
    groupBorders: ctx.allGroups,
    usedSegments: ctx.usedSegments,
  })
  if (!astar) return undefined
  const pts = polyline_to_smooth_cubics(astar)
  const d = smoothCubicPath(pts)
  return d
    ? score_smooth_candidate(pts, d, sSide, eSide, 40, ctx)
    : undefined
}

function scan_smooth_sides(
  sSides: readonly Side[],
  eSides: readonly Side[],
  ctx: SmoothCurveRouteContext,
): _ScoredSmooth | undefined {
  let best: _ScoredSmooth | undefined
  for (const sSide of sSides) {
    for (const eSide of eSides) {
      best = eval_pair_cubic_variants(sSide, eSide, ctx, best)
      if (best?.ideal) return best
    }
  }
  return best
}

function scan_astar_smooth_fallbacks(
  sSides: readonly Side[],
  eSides: readonly Side[],
  ctx: SmoothCurveRouteContext,
  initial: _ScoredSmooth | undefined,
): _ScoredSmooth | undefined {
  let best = initial
  for (const sSide of sSides.slice(0, 2)) {
    for (const eSide of eSides.slice(0, 2)) {
      best = pick_better_smooth(
        best,
        try_astar_smooth_fallback(sSide, eSide, ctx),
      )
    }
  }
  return best
}

function fallback_smooth_route(
  ctx: SmoothCurveRouteContext,
): ChosenSmoothRoute {
  const { from, to } = ctx.defaultEnds
  const built = buildSmoothCurve(
    from.at,
    from.side,
    to.at,
    to.side,
    ctx.parallelSlot,
    ctx.canonicalForward,
  )
  return {
    points: built.points,
    d: built.d,
    startSide: from.side,
    endSide: to.side,
    labelAt: built.labelAt,
  }
}

/**
 * Selects the highest-scoring obstacle-free smooth cubic Bézier route and
 * unobstructed pill placement across all valid `(startSide, endSide)`
 * pairs.
 */
export function selectBestSmoothCurve(
  ctx: SmoothCurveRouteContext,
): ChosenSmoothRoute {
  const sSides = candidate_sides_for(
    ctx.wire.from,
    ctx.defaultEnds.from.side,
  )
  const eSides = candidate_sides_for(ctx.wire.to, ctx.defaultEnds.to.side)
  const direct = scan_smooth_sides(sSides, eSides, ctx)
  if (direct?.clean) return direct.route
  const winner = scan_astar_smooth_fallbacks(sSides, eSides, ctx, direct)
  return winner ? winner.route : fallback_smooth_route(ctx)
}
