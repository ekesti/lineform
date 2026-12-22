/**
 * Smart pass-under orthogonal wire evaluator.
 *
 * When obstacle-avoiding A* routing requires a convoluted multi-bend or
 * backtracking detour around intervening bars, evaluates crisp 1-bend or
 * 2-bend pass-under candidates (`passUnder: true`) that cross cleanly
 * perpendicular behind intervening bars with every bend and arrowhead in
 * open space.
 */

import type { Point, Rect, Side } from '#src/ir'

import {
  PART_BORDER_CLEARANCE,
  distance,
  inflateRect,
  pointInRect,
  rectsOverlap,
  segmentIntersectsRect,
  segmentRidesPartBorder,
  segmentRidesRectBorder,
  segmentsCross,
  sideNormal,
  sidePoint,
  simplifyPolyline,
  wirePillRect,
} from './geom'

/**
 * Context passed from the multi-side router to evaluate pass-under routes.
 */
export interface PassUnderContext {
  readonly fromRect: Rect
  readonly toRect: Rect
  readonly fromFixed: boolean
  readonly toFixed: boolean
  readonly fromFixedAt: Point
  readonly toFixedAt: Point
  readonly label?: string
  readonly nonEndpointParts: readonly Rect[]
  readonly partRects: readonly Rect[]
  readonly allGroups: readonly Rect[]
  readonly chromeObstacles: readonly Rect[]
  readonly placedSegments: readonly (readonly [Point, Point])[]
  readonly placedPills: readonly Rect[]
  readonly pickLabel: (points: readonly Point[]) => Point | undefined
}

/**
 * Validated pass-under candidate route.
 */
export interface PassUnderRoute {
  readonly points: readonly Point[]
  readonly startSide: Side
  readonly endSide: Side
  readonly start: Point
  readonly end: Point
  readonly labelAt?: Point
  readonly passUnder: true
}

const UNDER_EDGE_CLEARANCE = 8
const BEND_CLEARANCE = 6
const MIN_ARROW_RUNWAY = 12
const BACKTRACK_PAD = 20
const GROUP_BORDER_CLEAR = 14
const ALONG_SAMPLES: readonly number[] = [0.5, 0.68, 0.32, 0.78, 0.22]

function is_horiz_seg(a: Point, b: Point): boolean {
  return Math.abs(a[1] - b[1]) <= 0.5
}

function is_vert_seg(a: Point, b: Point): boolean {
  return Math.abs(a[0] - b[0]) <= 0.5
}

function polyline_len(points: readonly Point[]): number {
  let total = 0
  for (let i = 0; i < points.length - 1; i += 1) {
    total += distance(points[i]!, points[i + 1]!)
  }
  return total
}

function exit_agrees(start: Point, side: Side, next: Point): boolean {
  const [nx, ny] = sideNormal(side)
  return (next[0] - start[0]) * nx + (next[1] - start[1]) * ny > 0.01
}

function route_ends_agree(
  pts: readonly Point[],
  sSide: Side,
  eSide: Side,
): boolean {
  if (pts.length < 2) return false
  return (
    exit_agrees(pts[0]!, sSide, pts[1]!) &&
    exit_agrees(pts.at(-1)!, eSide, pts.at(-2)!)
  )
}

function build_direct_candidates(
  start: Point,
  sSide: Side,
  end: Point,
  eSide: Side,
): Point[][] {
  const [sx, sy] = start
  const [ex, ey] = end
  const mx = (sx + ex) / 2
  const my = (sy + ey) / 2
  const raw: Point[][] = [
    simplifyPolyline([start, end]),
    simplifyPolyline([start, [sx, ey], end]),
    simplifyPolyline([start, [ex, sy], end]),
    simplifyPolyline([start, [mx, sy], [mx, ey], end]),
    simplifyPolyline([start, [sx, my], [ex, my], end]),
  ]
  return raw.filter(
    (pts) =>
      pts.length >= 2 &&
      pts.length <= 4 &&
      route_ends_agree(pts, sSide, eSide),
  )
}

function seg_crosses_perpendicular(
  a: Point,
  b: Point,
  rect: Rect,
): boolean {
  if (rect.w > rect.h * 1.4) return is_vert_seg(a, b)
  if (rect.h > rect.w * 1.4) return is_horiz_seg(a, b)
  return is_vert_seg(a, b) || is_horiz_seg(a, b)
}

function is_clean_pass_under_crossing(
  a: Point,
  b: Point,
  rect: Rect,
): boolean {
  if (pointInRect(a, rect, 0) || pointInRect(b, rect, 0)) return false
  if (segmentRidesPartBorder(a, b, rect, UNDER_EDGE_CLEARANCE)) return false
  return seg_crosses_perpendicular(a, b, rect)
}

function segment_hits_endpoint_rect(
  a: Point,
  b: Point,
  fromRect: Rect,
  toRect: Rect,
): boolean {
  return (
    segmentIntersectsRect(a, b, fromRect, 0.5) ||
    segmentIntersectsRect(a, b, toRect, 0.5)
  )
}

function bends_clear_all_parts(
  pts: readonly Point[],
  partRects: readonly Rect[],
): boolean {
  for (let i = 1; i < pts.length - 1; i += 1) {
    const pt = pts[i]!
    for (const r of partRects) {
      if (pointInRect(pt, r, BEND_CLEARANCE)) return false
    }
  }
  return true
}

function seg_clear_of_rects(
  a: Point,
  b: Point,
  rects: readonly Rect[],
): boolean {
  for (const r of rects) {
    if (segmentIntersectsRect(a, b, r, 0.5)) return false
  }
  return true
}

function end_has_clear_runway(
  pts: readonly Point[],
  nonEndpointParts: readonly Rect[],
): boolean {
  const prev = pts.at(-2)
  const end = pts.at(-1)
  if (!prev || !end) return false
  const len = distance(prev, end)
  if (len < MIN_ARROW_RUNWAY) return false
  const t = Math.max(0, 1 - MIN_ARROW_RUNWAY / len)
  const runwayStart: Point = [
    prev[0] + (end[0] - prev[0]) * t,
    prev[1] + (end[1] - prev[1]) * t,
  ]
  return seg_clear_of_rects(runwayStart, end, nonEndpointParts)
}

function seg_hits_chrome_or_group_border(
  a: Point,
  b: Point,
  ctx: PassUnderContext,
): boolean {
  for (const r of ctx.chromeObstacles) {
    if (segmentIntersectsRect(a, b, inflateRect(r, 4), 0.5)) return true
  }
  for (const g of ctx.allGroups) {
    if (segmentRidesRectBorder(a, b, g, GROUP_BORDER_CLEAR)) return true
  }
  return false
}

function inspect_seg_against_parts(
  a: Point,
  b: Point,
  nonEndpointParts: readonly Rect[],
): number {
  let crossed = 0
  for (const r of nonEndpointParts) {
    if (segmentIntersectsRect(a, b, r, 0.5)) {
      if (!is_clean_pass_under_crossing(a, b, r)) return -1
      crossed += 1
    } else if (segmentRidesPartBorder(a, b, r, PART_BORDER_CLEARANCE)) {
      return -1
    }
  }
  return crossed
}

function intervals_overlap_gt(
  a0: number,
  a1: number,
  b0: number,
  b1: number,
): boolean {
  const lo = Math.max(Math.min(a0, a1), Math.min(b0, b1))
  const hi = Math.min(Math.max(a0, a1), Math.max(b0, b1))
  return hi - lo > 2
}

function horiz_collinear(
  a0: Point,
  a1: Point,
  b0: Point,
  b1: Point,
): boolean {
  if (!is_horiz_seg(a0, a1) || !is_horiz_seg(b0, b1)) return false
  if (Math.abs(a0[1] - b0[1]) > 2) return false
  return intervals_overlap_gt(a0[0], a1[0], b0[0], b1[0])
}

function vert_collinear(
  a0: Point,
  a1: Point,
  b0: Point,
  b1: Point,
): boolean {
  if (!is_vert_seg(a0, a1) || !is_vert_seg(b0, b1)) return false
  if (Math.abs(a0[0] - b0[0]) > 2) return false
  return intervals_overlap_gt(a0[1], a1[1], b0[1], b1[1])
}

function seg_collinear_overlap(
  a0: Point,
  a1: Point,
  b0: Point,
  b1: Point,
): boolean {
  return horiz_collinear(a0, a1, b0, b1) || vert_collinear(a0, a1, b0, b1)
}

function seg_hits_placed_peers(
  a: Point,
  b: Point,
  ctx: PassUnderContext,
): boolean {
  for (const pill of ctx.placedPills) {
    if (segmentIntersectsRect(a, b, pill, 1)) return true
  }
  for (const [p0, p1] of ctx.placedSegments) {
    if (seg_collinear_overlap(a, b, p0, p1)) return true
  }
  return false
}

function eval_pass_under_seg(
  a: Point,
  b: Point,
  ctx: PassUnderContext,
): number {
  if (segment_hits_endpoint_rect(a, b, ctx.fromRect, ctx.toRect)) return -1
  if (seg_hits_chrome_or_group_border(a, b, ctx)) return -1
  if (seg_hits_placed_peers(a, b, ctx)) return -1
  return inspect_seg_against_parts(a, b, ctx.nonEndpointParts)
}

function count_valid_crossings(
  pts: readonly Point[],
  ctx: PassUnderContext,
): number {
  if (!bends_clear_all_parts(pts, ctx.partRects)) return -1
  if (!end_has_clear_runway(pts, ctx.nonEndpointParts)) return -1
  let total = 0
  for (let i = 0; i < pts.length - 1; i += 1) {
    const c = eval_pass_under_seg(pts[i]!, pts[i + 1]!, ctx)
    if (c < 0) return -1
    total += c
  }
  return total
}

function pill_hits_any_rect(
  pill: Rect,
  rects: readonly Rect[],
  pad: number,
): boolean {
  for (const r of rects) {
    if (rectsOverlap(pill, pad > 0 ? inflateRect(r, pad) : r, 0)) {
      return true
    }
  }
  return false
}

function label_clears_obstacles(
  labelAt: Point | undefined,
  ctx: PassUnderContext,
): boolean {
  if (!ctx.label) return true
  if (!labelAt) return false
  const pill = wirePillRect(labelAt, ctx.label)
  if (pill_hits_any_rect(pill, ctx.partRects, 1)) return false
  return !pill_hits_any_rect(pill, ctx.placedPills, 0)
}

function count_wire_hits(
  pts: readonly Point[],
  placed: readonly (readonly [Point, Point])[],
): number {
  let hits = 0
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i]!
    const b = pts[i + 1]!
    for (const [p1, p2] of placed) {
      if (segmentsCross(a, b, p1, p2)) hits += 1
    }
  }
  return hits
}

interface _ScoredUnder {
  readonly route: PassUnderRoute
  readonly score: number
}

function score_pass_under_candidate(
  pts: readonly Point[],
  sSide: Side,
  eSide: Side,
  ctx: PassUnderContext,
): _ScoredUnder | undefined {
  const crossed = count_valid_crossings(pts, ctx)
  if (crossed <= 0) return undefined
  const labelAt = ctx.label ? ctx.pickLabel(pts) : undefined
  if (!label_clears_obstacles(labelAt, ctx)) return undefined
  const bends = Math.max(0, pts.length - 2)
  const score =
    crossed * 1200 +
    bends * 300 +
    count_wire_hits(pts, ctx.placedSegments) * 2000 +
    polyline_len(pts)
  const base: PassUnderRoute = {
    points: pts,
    startSide: sSide,
    endSide: eSide,
    start: pts[0]!,
    end: pts.at(-1)!,
    passUnder: true,
    ...(labelAt ? { labelAt } : {}),
  }
  return { route: base, score }
}

function endpoint_samples(
  rect: Rect,
  side: Side,
  fixed: boolean,
  fixedAt: Point,
): Point[] {
  if (fixed) return [fixedAt]
  return ALONG_SAMPLES.map((along) => sidePoint(rect, side, along))
}

function pick_better_under(
  curr: _ScoredUnder | undefined,
  next: _ScoredUnder | undefined,
): _ScoredUnder | undefined {
  if (!next) return curr
  if (!curr) return next
  return next.score < curr.score ? next : curr
}

function best_under_for_endpoints(
  start: Point,
  end: Point,
  sSide: Side,
  eSide: Side,
  ctx: PassUnderContext,
  initial: _ScoredUnder | undefined,
): _ScoredUnder | undefined {
  let best = initial
  for (const pts of build_direct_candidates(start, sSide, end, eSide)) {
    best = pick_better_under(
      best,
      score_pass_under_candidate(pts, sSide, eSide, ctx),
    )
  }
  return best
}

function best_under_for_pair(
  sSide: Side,
  eSide: Side,
  ctx: PassUnderContext,
  initial: _ScoredUnder | undefined,
): _ScoredUnder | undefined {
  let best = initial
  const starts = endpoint_samples(
    ctx.fromRect,
    sSide,
    ctx.fromFixed,
    ctx.fromFixedAt,
  )
  const ends = endpoint_samples(
    ctx.toRect,
    eSide,
    ctx.toFixed,
    ctx.toFixedAt,
  )
  for (const start of starts) {
    for (const end of ends) {
      best = best_under_for_endpoints(start, end, sSide, eSide, ctx, best)
    }
  }
  return best
}

function point_outside_bounds(
  pt: Point,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
): boolean {
  return pt[0] < minX || pt[0] > maxX || pt[1] < minY || pt[1] > maxY
}

function polyline_backtracks(
  points: readonly Point[],
  fromRect: Rect,
  toRect: Rect,
): boolean {
  const minX = Math.min(fromRect.x, toRect.x) - BACKTRACK_PAD
  const maxX =
    Math.max(fromRect.x + fromRect.w, toRect.x + toRect.w) + BACKTRACK_PAD
  const minY = Math.min(fromRect.y, toRect.y) - BACKTRACK_PAD
  const maxY =
    Math.max(fromRect.y + fromRect.h, toRect.y + toRect.h) + BACKTRACK_PAD
  return points.some((pt) =>
    point_outside_bounds(pt, minX, maxX, minY, maxY),
  )
}

function beats_clean_avoid_route(
  underPoints: readonly Point[],
  avoidPoints: readonly Point[],
  fromRect: Rect,
  toRect: Rect,
): boolean {
  const avoidBends = Math.max(0, avoidPoints.length - 2)
  const underBends = Math.max(0, underPoints.length - 2)
  if (avoidBends - underBends < 2) return false
  const avoidLen = polyline_len(avoidPoints)
  const underLen = Math.max(1, polyline_len(underPoints))
  if (avoidBends >= 4 && avoidLen > 1.55 * underLen) return true
  return (
    polyline_backtracks(avoidPoints, fromRect, toRect) &&
    avoidLen > 1.35 * underLen
  )
}

/**
 * Returns `true` when `under` is a dramatically cleaner pass-under route
 * than the obstacle-avoiding `avoidPoints` route (either cutting a
 * convoluted >= 4-bend detour by >= 2 bends & > 1.55x length, or replacing
 * a backtracking detour with >= 2 fewer bends & > 1.35x shorter length).
 */
export function isBetterPassUnder(
  underPoints: readonly Point[],
  avoidPoints: readonly Point[] | undefined,
  avoidClean: boolean,
  fromRect: Rect,
  toRect: Rect,
): boolean {
  if (!avoidPoints || !avoidClean) return true
  return beats_clean_avoid_route(underPoints, avoidPoints, fromRect, toRect)
}

function is_valid_under_segment(
  a: Point,
  b: Point,
  fromRect: Rect,
  toRect: Rect,
  nonEndpointParts: readonly Rect[],
): boolean {
  if (segment_hits_endpoint_rect(a, b, fromRect, toRect)) return false
  return inspect_seg_against_parts(a, b, nonEndpointParts) >= 0
}

/**
 * Validates whether a routed `passUnder` wire obeys strict pass-under
 * safety invariants (no bend inside any part, every crossed non-endpoint
 * part crossed cleanly perpendicular away from its borders, and no
 * endpoint-rect interior hits).
 */
export function isValidPassUnderGeometry(
  points: readonly Point[],
  fromRect: Rect,
  toRect: Rect,
  nonEndpointParts: readonly Rect[],
  allPartRects: readonly Rect[],
): boolean {
  if (points.length < 2 || !bends_clear_all_parts(points, allPartRects)) {
    return false
  }
  for (let i = 0; i < points.length - 1; i += 1) {
    if (
      !is_valid_under_segment(
        points[i]!,
        points[i + 1]!,
        fromRect,
        toRect,
        nonEndpointParts,
      )
    ) {
      return false
    }
  }
  return true
}

/**
 * Searches valid `(startSide, endSide)` pairs for the cleanest 1-bend or
 * 2-bend perpendicular pass-under route.
 */
export function findBestPassUnderRoute(
  sSides: readonly Side[],
  eSides: readonly Side[],
  ctx: PassUnderContext,
): PassUnderRoute | undefined {
  let best: _ScoredUnder | undefined
  for (const sSide of sSides) {
    for (const eSide of eSides) {
      best = best_under_for_pair(sSide, eSide, ctx, best)
    }
  }
  return best?.route
}
