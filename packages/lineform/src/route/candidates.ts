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
} from '#src/ir'

import { routeAStar } from './astar'
import {
  PART_BORDER_CLEARANCE,
  distance,
  inflateRect,
  rectsOverlap,
  segmentIntersectsRect,
  segmentNearRectBorder,
  segmentRidesPartBorder,
  segmentRidesRectBorder,
  segmentsCross,
  sideNormal,
  sidePoint,
  simplifyPolyline,
  wirePillRect,
} from './geom'
import { findBestPassUnderRoute, isBetterPassUnder } from './pass-under'
import type { PassUnderContext } from './pass-under'
import type { EndpointPosition, ResolvedWireEnds } from './ports'
import { clampAlong, computeStraightOverlapAlong } from './ports'

const ALL_SIDES: readonly Side[] = ['n', 'e', 's', 'w']
const GROUP_BORDER_CLEARANCE = 6
const ALL_GROUP_BORDER_CLEARANCE = 14
const BORDER_TRUNK_OFFSETS: readonly number[] = [16, 24, 32]
const PARALLEL_CHANNEL_STEP = 14
const ASYM_STUB_PX = 18

const SCORE_OBSTACLE = 100_000
const SCORE_PART_BORDER = 80_000
const SCORE_CHROME = 60_000
const SCORE_GROUP_BORDER = 50_000
const SCORE_CROSSING = 5_000
const SCORE_PILL = 4_000
const SCORE_LABEL_OBSTRUCTED = 800
const SCORE_CONGESTION = 300
const SCORE_BEND = 180
const SCORE_NON_DEFAULT = 25
const SCORE_INTERNAL_DETOUR = 60
const SCORE_NON_CANONICAL_ENTRY = 400
const SCORE_FORK_BREAK = 300
const SCORE_WRONG_TRUNK_SIDE = 40
const CHROME_CLEARANCE_PX = 8
const PORT_MIN_ALONG = 0.22
const PORT_MAX_ALONG = 0.78

/**
 * Full context needed for joint multi-side candidate routing of one wire.
 */
export interface CandidateRouteContext {
  readonly wire: ResolvedWire
  readonly fromPart: PlannedPart
  readonly toPart: PlannedPart
  readonly defaultEnds: ResolvedWireEnds
  readonly obstacles: readonly Rect[]
  readonly nonEndpointParts?: readonly Rect[]
  readonly partRects?: readonly Rect[]
  readonly nonAncGroups: readonly Rect[]
  readonly allGroups: readonly Rect[]
  readonly chromeObstacles?: readonly Rect[]
  readonly groupLabelObstacles?: readonly Rect[]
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
  readonly passUnder?: boolean
}

function is_horizontal(side: Side): boolean {
  return side === 'e' || side === 'w'
}

function side_axis(side: Side): 'h' | 'v' {
  return is_horizontal(side) ? 'h' : 'v'
}

function exit_agrees(start: Point, side: Side, next: Point): boolean {
  const [nx, ny] = sideNormal(side)
  const dx = next[0] - start[0]
  const dy = next[1] - start[1]
  return dx * nx + dy * ny > 0.01
}

function start_agrees(points: readonly Point[], side: Side): boolean {
  const [first, second] = points
  return Boolean(first && second && exit_agrees(first, side, second))
}

function end_agrees(points: readonly Point[], side: Side): boolean {
  const beforeLast = points.at(-2)
  const last = points.at(-1)
  return Boolean(beforeLast && last && exit_agrees(last, side, beforeLast))
}

function ends_agree(
  points: readonly Point[],
  startSide: Side,
  endSide: Side,
): boolean {
  return start_agrees(points, startSide) && end_agrees(points, endSide)
}

function straight_line(
  start: Point,
  startSide: Side,
  end: Point,
  endSide: Side,
): Point[] | undefined {
  const aligned =
    Math.abs(start[0] - end[0]) < 0.01 || Math.abs(start[1] - end[1]) < 0.01
  if (!aligned) return undefined
  const pts: Point[] = [start, end]
  return ends_agree(pts, startSide, endSide) ? pts : undefined
}

const U_CHANNEL_OFFSET = 24

function elbow_mid_x(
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

function elbow_mid_y(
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

function build_standard_elbow(
  start: Point,
  startSide: Side,
  end: Point,
  endSide: Side,
  channelOffset: number,
): Point[] {
  const [sx, sy] = start
  const [ex, ey] = end
  const mx = elbow_mid_x(sx, ex, startSide, endSide, channelOffset)
  const my = elbow_mid_y(sy, ey, startSide, endSide, channelOffset)
  const key = `${side_axis(startSide)}${side_axis(endSide)}`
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

function build_asymmetric_hh_elbows(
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

function build_asymmetric_vv_elbows(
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

function build_asymmetric_candidates(
  start: Point,
  end: Point,
  axisKey: string,
  label: string | undefined,
  parallelSlot: number,
): Point[][] {
  if (!label || parallelSlot !== 0) return []
  if (axisKey === 'hh') return build_asymmetric_hh_elbows(start, end, label)
  if (axisKey === 'vv') return build_asymmetric_vv_elbows(start, end, label)
  return []
}

function spans_overlap_1_d(
  a0: number,
  a1: number,
  b0: number,
  b1: number,
): boolean {
  return Math.max(a0, a1) > b0 && Math.min(a0, a1) < b1
}

function strictly_between(val: number, a: number, b: number): boolean {
  const lo = Math.min(a, b) + 6
  const hi = Math.max(a, b) - 6
  return val >= lo && val <= hi
}

function dedupe_coords(coords: readonly number[]): number[] {
  const out: number[] = []
  for (const c of coords) {
    if (!out.some((prev) => Math.abs(prev - c) < 1)) out.push(c)
  }
  return out
}

function border_escape_coords(
  startC: number,
  endC: number,
  borderC: number,
): number[] {
  const dir = endC >= startC ? 1 : -1
  const raw = [
    ...BORDER_TRUNK_OFFSETS.map((off) => borderC - dir * off),
    ...BORDER_TRUNK_OFFSETS.map((off) => borderC + dir * off),
    (borderC + endC) / 2,
    (startC + borderC) / 2,
  ]
  return dedupe_coords(raw.filter((c) => strictly_between(c, startC, endC)))
}

function collect_border_cleared_hh(
  start: Point,
  end: Point,
  allGroups: readonly Rect[],
): Point[][] {
  const out: Point[][] = []
  const [sx, sy] = start
  const [ex, ey] = end
  for (const g of allGroups) {
    if (
      !spans_overlap_1_d(
        sy,
        ey,
        g.y - ALL_GROUP_BORDER_CLEARANCE,
        g.y + g.h + ALL_GROUP_BORDER_CLEARANCE,
      )
    ) {
      continue
    }
    for (const bx of [g.x, g.x + g.w]) {
      for (const mx of border_escape_coords(sx, ex, bx)) {
        out.push(simplifyPolyline([start, [mx, sy], [mx, ey], end]))
      }
    }
  }
  return out
}

function collect_border_cleared_vv(
  start: Point,
  end: Point,
  allGroups: readonly Rect[],
): Point[][] {
  const out: Point[][] = []
  const [sx, sy] = start
  const [ex, ey] = end
  for (const g of allGroups) {
    if (
      !spans_overlap_1_d(
        sx,
        ex,
        g.x - ALL_GROUP_BORDER_CLEARANCE,
        g.x + g.w + ALL_GROUP_BORDER_CLEARANCE,
      )
    ) {
      continue
    }
    for (const by of [g.y, g.y + g.h]) {
      for (const my of border_escape_coords(sy, ey, by)) {
        out.push(simplifyPolyline([start, [sx, my], [ex, my], end]))
      }
    }
  }
  return out
}

function build_border_cleared_candidates(
  start: Point,
  end: Point,
  axisKey: string,
  allGroups: readonly Rect[],
): Point[][] {
  if (allGroups.length === 0) return []
  if (axisKey === 'hh') {
    return collect_border_cleared_hh(start, end, allGroups)
  }
  if (axisKey === 'vv') {
    return collect_border_cleared_vv(start, end, allGroups)
  }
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
  const straight = straight_line(start, startSide, end, endSide)
  if (straight) return [straight]
  const axisKey = `${side_axis(startSide)}${side_axis(endSide)}`
  const out = [
    ...build_asymmetric_candidates(
      start,
      end,
      axisKey,
      label,
      parallelSlot,
    ),
    ...build_border_cleared_candidates(start, end, axisKey, allGroups),
  ]
  const offset = parallelSlot * PARALLEL_CHANNEL_STEP
  out.push(build_standard_elbow(start, startSide, end, endSide, offset))
  return out.filter(
    (pts) => pts.length >= 2 && ends_agree(pts, startSide, endSide),
  )
}

function count_single_segment_hits(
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

function count_segment_rect_hits(
  points: readonly Point[],
  rects: readonly Rect[],
  checker: (a: Point, b: Point, rect: Rect) => boolean,
): number {
  let hits = 0
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (a && b) hits += count_single_segment_hits(a, b, rects, checker)
  }
  return hits
}

function count_segment_crossings(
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

function count_wire_crossings(
  points: readonly Point[],
  placed: readonly (readonly [Point, Point])[],
): number {
  let count = 0
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (a && b) count += count_segment_crossings(a, b, placed)
  }
  return count
}

function count_label_box_overlaps(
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

function count_pill_overlaps(
  points: readonly Point[],
  labelAt: Point | undefined,
  label: string | undefined,
  placedPills: readonly Rect[],
): number {
  if (placedPills.length === 0) return 0
  const segHits = count_segment_rect_hits(points, placedPills, (a, b, r) =>
    segmentIntersectsRect(a, b, inflateRect(r, 2), 0),
  )
  return segHits + count_label_box_overlaps(labelAt, label, placedPills)
}

function polyline_length(points: readonly Point[]): number {
  let total = 0
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (a && b) total += distance(a, b)
  }
  return total
}

function segment_fits_label(a: Point, b: Point, need: number): boolean {
  return Math.abs(a[1] - b[1]) < 0.5 && Math.abs(b[0] - a[0]) >= need
}

function has_wide_horizontal_arm(
  points: readonly Point[],
  need: number,
): boolean {
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (a && b && segment_fits_label(a, b, need)) return true
  }
  return false
}

function label_arm_penalty(
  points: readonly Point[],
  labelAt: Point | undefined,
  label: string | undefined,
): number {
  if (!label || !labelAt) return 0
  const need = wirePillRect(labelAt, label).w + 8
  return has_wide_horizontal_arm(points, need) ? 0 : 120
}

interface _ScoredCandidate {
  readonly route: ChosenRoute
  readonly score: number
  readonly clean: boolean
  readonly ideal: boolean
}

function is_fanned_side(pos: EndpointPosition, side: Side): boolean {
  return side === pos.side && Math.abs(pos.along - 0.5) > 0.01
}

function end_congestion(
  usage: ReadonlyMap<string, number>,
  partId: string,
  side: Side,
  defaultPos: EndpointPosition,
): number {
  if (is_fanned_side(defaultPos, side)) return 0
  return usage.get(`${partId}:${side}`) ?? 0
}

function side_congestion(
  ctx: CandidateRouteContext,
  startSide: Side,
  endSide: Side,
): number {
  return (
    end_congestion(
      ctx.sideUsage,
      ctx.fromPart.scopedId,
      startSide,
      ctx.defaultEnds.from,
    ) +
    end_congestion(
      ctx.sideUsage,
      ctx.toPart.scopedId,
      endSide,
      ctx.defaultEnds.to,
    )
  )
}

function is_vertical_side(side: Side): boolean {
  return side === 'n' || side === 's'
}

function is_strictly_rightward(fromRect: Rect, toRect: Rect): boolean {
  return fromRect.x + fromRect.w < toRect.x
}

function rightward_vertical_entry_penalty(
  ctx: CandidateRouteContext,
  startSide: Side,
  endSide: Side,
): number {
  if (ctx.wire.curve === 'smooth') return 0
  return startSide === 'e' &&
    is_strictly_rightward(ctx.fromPart.rect, ctx.toPart.rect) &&
    is_vertical_side(endSide)
    ? SCORE_NON_CANONICAL_ENTRY
    : 0
}

function fanned_fork_break_penalty(
  ctx: CandidateRouteContext,
  startSide: Side,
): number {
  if (ctx.wire.curve === 'smooth') return 0
  const defaultFrom = ctx.defaultEnds.from
  return is_fanned_side(defaultFrom, defaultFrom.side) &&
    startSide !== defaultFrom.side
    ? SCORE_FORK_BREAK
    : 0
}

function count_bends_inside_group(
  points: readonly Point[],
  group: Rect,
): number {
  let count = 0
  for (let i = 1; i < points.length - 1; i += 1) {
    const pt = points[i]
    if (pt && point_inside_rect(pt, group)) count += 1
  }
  return count
}

function internal_group_detour_penalty(
  points: readonly Point[],
  start: Point,
  end: Point,
  allGroups: readonly Rect[],
): number {
  let hits = 0
  for (const g of allGroups) {
    if (point_inside_rect(start, g) !== point_inside_rect(end, g)) {
      hits += count_bends_inside_group(points, g)
    }
  }
  return hits * SCORE_INTERNAL_DETOUR
}

function is_default_side_pair(
  ctx: CandidateRouteContext,
  startSide: Side,
  endSide: Side,
): boolean {
  return (
    startSide === ctx.defaultEnds.from.side &&
    endSide === ctx.defaultEnds.to.side
  )
}

function is_ideal_straight(
  clean: boolean,
  crossings: number,
  pillHits: number,
  labelPenalty: number,
  pointCount: number,
): boolean {
  return (
    clean &&
    crossings === 0 &&
    pillHits === 0 &&
    labelPenalty === 0 &&
    pointCount === 2
  )
}

function pill_hits_group_border(pill: Rect, rect: Rect): boolean {
  const x2 = rect.x + rect.w
  const y2 = rect.y + rect.h
  const edges: readonly (readonly [Point, Point])[] = [
    [
      [rect.x, rect.y],
      [x2, rect.y],
    ],
    [
      [rect.x, y2],
      [x2, y2],
    ],
    [
      [rect.x, rect.y],
      [rect.x, y2],
    ],
    [
      [x2, rect.y],
      [x2, y2],
    ],
  ]
  return edges.some(([a, b]) => segmentIntersectsRect(a, b, pill, 0.5))
}

function in_1d_range(v: number, a: number, b: number): boolean {
  return v >= Math.min(a, b) - 0.5 && v <= Math.max(a, b) + 0.5
}

function point_on_horizontal(pt: Point, a: Point, b: Point): boolean {
  return (
    Math.abs(a[1] - b[1]) <= 0.5 &&
    Math.abs(pt[1] - a[1]) <= 0.5 &&
    in_1d_range(pt[0], a[0], b[0])
  )
}

function point_on_vertical(pt: Point, a: Point, b: Point): boolean {
  return (
    Math.abs(a[0] - b[0]) <= 0.5 &&
    Math.abs(pt[0] - a[0]) <= 0.5 &&
    in_1d_range(pt[1], a[1], b[1])
  )
}

function point_on_segment(pt: Point, a: Point, b: Point): boolean {
  return point_on_horizontal(pt, a, b) || point_on_vertical(pt, a, b)
}

function other_segment_hits_pill(
  a: Point | undefined,
  b: Point | undefined,
  labelAt: Point,
  pill: Rect,
): boolean {
  if (!a || !b || point_on_segment(labelAt, a, b)) return false
  return segmentIntersectsRect(a, b, pill, 0)
}

function pill_hits_own_other_segment(
  pill: Rect,
  labelAt: Point,
  points: readonly Point[],
): boolean {
  for (let i = 0; i < points.length - 1; i += 1) {
    if (other_segment_hits_pill(points[i], points[i + 1], labelAt, pill)) {
      return true
    }
  }
  return false
}

function pill_hits_group_obstacles(
  pill: Rect,
  allGroups: readonly Rect[],
  groupObstacles: readonly Rect[] | undefined,
): boolean {
  if (groupObstacles && groupObstacles.length > 0) {
    return groupObstacles.some((obs) => rectsOverlap(pill, obs, 0))
  }
  return allGroups.some((g) => pill_hits_group_border(pill, g))
}

function pill_hits_any_group_or_wire(
  pill: Rect,
  padded: Rect,
  allGroups: readonly Rect[],
  groupObstacles: readonly Rect[] | undefined,
  placedSegments: readonly (readonly [Point, Point])[],
): boolean {
  if (pill_hits_group_obstacles(pill, allGroups, groupObstacles)) {
    return true
  }
  return placedSegments.some(([a, b]) =>
    segmentIntersectsRect(a, b, padded, 0),
  )
}

function pill_hits_any_part(
  pill: Rect,
  partRects: readonly Rect[] | undefined,
): boolean {
  if (!partRects?.length) return false
  return partRects.some((r) => rectsOverlap(pill, inflateRect(r, 1), 0))
}

function is_pill_obstructed(
  pill: Rect,
  labelAt: Point,
  points: readonly Point[],
  allGroups: readonly Rect[],
  groupObstacles: readonly Rect[] | undefined,
  placedSegments: readonly (readonly [Point, Point])[],
  partRects: readonly Rect[] | undefined,
): boolean {
  const padded = inflateRect(pill, 2)
  if (pill_hits_any_part(pill, partRects)) return true
  if (
    pill_hits_any_group_or_wire(
      pill,
      padded,
      allGroups,
      groupObstacles,
      placedSegments,
    )
  ) {
    return true
  }
  return pill_hits_own_other_segment(padded, labelAt, points)
}

function label_obstruction_penalty(
  points: readonly Point[],
  labelAt: Point | undefined,
  label: string | undefined,
  allGroups: readonly Rect[],
  groupObstacles: readonly Rect[] | undefined,
  placedSegments: readonly (readonly [Point, Point])[],
  partRects: readonly Rect[] | undefined,
): number {
  if (!label || !labelAt) return 0
  const pill = wirePillRect(labelAt, label)
  return is_pill_obstructed(
    pill,
    labelAt,
    points,
    allGroups,
    groupObstacles,
    placedSegments,
    partRects,
  )
    ? SCORE_LABEL_OBSTRUCTED
    : 0
}

function is_corridor_vertical_segment(
  a: Point,
  b: Point,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
): boolean {
  if (Math.abs(a[0] - b[0]) > 0.5) return false
  if (a[0] <= minX + 12 || a[0] >= maxX - 12) return false
  return (
    Math.max(a[1], b[1]) >= minY - 120 && Math.min(a[1], b[1]) <= maxY + 120
  )
}

function prior_corridor_trunk_x(
  start: Point,
  end: Point,
  placedSegments: readonly (readonly [Point, Point])[],
): number | undefined {
  const minX = Math.min(start[0], end[0])
  const maxX = Math.max(start[0], end[0])
  const minY = Math.min(start[1], end[1])
  const maxY = Math.max(start[1], end[1])
  let sum = 0
  let count = 0
  for (const [a, b] of placedSegments) {
    if (!is_corridor_vertical_segment(a, b, minX, maxX, minY, maxY)) {
      continue
    }
    sum += a[0]
    count += 1
  }
  return count > 0 ? sum / count : undefined
}

function is_orthogonal_hh_quad(
  p0: Point,
  p1: Point,
  p2: Point,
  p3: Point,
): boolean {
  return (
    Math.abs(p0[1] - p1[1]) <= 0.5 &&
    Math.abs(p1[0] - p2[0]) <= 0.5 &&
    Math.abs(p2[1] - p3[1]) <= 0.5
  )
}

function hh_elbow_bend_x(points: readonly Point[]): number | undefined {
  if (points.length !== 4) return undefined
  const [p0, p1, p2, p3] = points as readonly [Point, Point, Point, Point]
  return is_orthogonal_hh_quad(p0, p1, p2, p3) ? p1[0] : undefined
}

function default_trunk_dir(
  start: Point,
  end: Point,
  ctx: CandidateRouteContext,
): number {
  const fromFanned = is_fanned_side(
    ctx.defaultEnds.from,
    ctx.defaultEnds.from.side,
  )
  const toFanned = is_fanned_side(
    ctx.defaultEnds.to,
    ctx.defaultEnds.to.side,
  )
  return fromFanned && !toFanned ? start[0] - end[0] : end[0] - start[0]
}

function corridor_trunk_side_penalty(
  points: readonly Point[],
  start: Point,
  end: Point,
  ctx: CandidateRouteContext,
): number {
  if (!ctx.wire.label) return 0
  const bendX = hh_elbow_bend_x(points)
  if (bendX === undefined) return 0
  const midX = (start[0] + end[0]) / 2
  const priorX = prior_corridor_trunk_x(start, end, ctx.placedSegments)
  const targetDir =
    priorX !== undefined
      ? priorX - midX
      : default_trunk_dir(start, end, ctx)
  return (bendX - midX) * targetDir < -1 ? SCORE_WRONG_TRUNK_SIDE : 0
}

const CHROME_SEGMENT_PAD = 4

function count_chrome_hits(
  points: readonly Point[],
  chromeObstacles: readonly Rect[] | undefined,
): number {
  if (!chromeObstacles?.length) return 0
  return count_segment_rect_hits(points, chromeObstacles, (a, b, r) =>
    segmentIntersectsRect(a, b, inflateRect(r, CHROME_SEGMENT_PAD), 0.5),
  )
}

function build_chosen_route(
  points: readonly Point[],
  startSide: Side,
  endSide: Side,
  start: Point,
  end: Point,
  labelAt: Point | undefined,
): ChosenRoute {
  return labelAt
    ? { points, startSide, endSide, start, end, labelAt }
    : { points, startSide, endSide, start, end }
}

function count_part_border_hits(
  points: readonly Point[],
  nonEndpointParts: readonly Rect[] | undefined,
): number {
  if (!nonEndpointParts?.length) return 0
  return count_segment_rect_hits(points, nonEndpointParts, (a, b, r) =>
    segmentRidesPartBorder(a, b, r, PART_BORDER_CLEARANCE),
  )
}

function is_clean_poly_hits(
  obsHits: number,
  partBorderHits: number,
  chromeHits: number,
  grpHits: number,
): boolean {
  return (
    obsHits === 0 &&
    partBorderHits === 0 &&
    chromeHits === 0 &&
    grpHits === 0
  )
}

function score_polyline(
  points: readonly Point[],
  startSide: Side,
  endSide: Side,
  start: Point,
  end: Point,
  ctx: CandidateRouteContext,
): _ScoredCandidate {
  const obsHits = count_segment_rect_hits(
    points,
    ctx.obstacles,
    (a, b, r) => segmentIntersectsRect(a, b, r, 0.5),
  )
  const partBorderHits = count_part_border_hits(
    points,
    ctx.nonEndpointParts,
  )
  const chromeHits = count_chrome_hits(points, ctx.chromeObstacles)
  const nonAncHits = count_segment_rect_hits(
    points,
    ctx.nonAncGroups,
    (a, b, r) => segmentNearRectBorder(a, b, r, GROUP_BORDER_CLEARANCE),
  )
  const allBorderHits = count_segment_rect_hits(
    points,
    ctx.allGroups,
    (a, b, r) =>
      segmentRidesRectBorder(a, b, r, ALL_GROUP_BORDER_CLEARANCE),
  )
  const grpHits = nonAncHits + allBorderHits
  const labelAt = ctx.wire.label ? ctx.pickLabel(points) : undefined
  const crossings = count_wire_crossings(points, ctx.placedSegments)
  const pillHits = count_pill_overlaps(
    points,
    labelAt,
    ctx.wire.label,
    ctx.placedPills,
  )
  const labelObs = label_obstruction_penalty(
    points,
    labelAt,
    ctx.wire.label,
    ctx.allGroups,
    ctx.groupLabelObstacles,
    ctx.placedSegments,
    ctx.partRects,
  )
  const defaultPenalty = is_default_side_pair(ctx, startSide, endSide)
    ? 0
    : SCORE_NON_DEFAULT
  const score =
    obsHits * SCORE_OBSTACLE +
    partBorderHits * SCORE_PART_BORDER +
    chromeHits * SCORE_CHROME +
    grpHits * SCORE_GROUP_BORDER +
    crossings * SCORE_CROSSING +
    pillHits * SCORE_PILL +
    side_congestion(ctx, startSide, endSide) * SCORE_CONGESTION +
    Math.max(0, points.length - 2) * SCORE_BEND +
    polyline_length(points) * 0.5 +
    label_arm_penalty(points, labelAt, ctx.wire.label) +
    labelObs +
    corridor_trunk_side_penalty(points, start, end, ctx) +
    internal_group_detour_penalty(points, start, end, ctx.allGroups) +
    rightward_vertical_entry_penalty(ctx, startSide, endSide) +
    fanned_fork_break_penalty(ctx, startSide) +
    defaultPenalty
  const clean = is_clean_poly_hits(
    obsHits,
    partBorderHits,
    chromeHits,
    grpHits,
  )
  return {
    route: build_chosen_route(
      points,
      startSide,
      endSide,
      start,
      end,
      labelAt,
    ),
    score,
    clean,
    ideal: is_ideal_straight(
      clean,
      crossings,
      pillHits,
      labelObs,
      points.length,
    ),
  }
}

function secondary_facing_side(
  selfRect: Rect,
  peerRect: Rect,
  defaultSide: Side,
): Side {
  const dx = peerRect.x + peerRect.w / 2 - (selfRect.x + selfRect.w / 2)
  const dy = peerRect.y + peerRect.h / 2 - (selfRect.y + selfRect.h / 2)
  if (is_horizontal(defaultSide)) return dy >= 0 ? 's' : 'n'
  return dx >= 0 ? 'e' : 'w'
}

function candidate_sides_for(
  ref: EndpointRef,
  defaultSide: Side,
  selfRect: Rect,
  peerRect: Rect,
): readonly Side[] {
  if (ref.side || ref.portId) return [defaultSide]
  const second = secondary_facing_side(selfRect, peerRect, defaultSide)
  const rest = ALL_SIDES.filter((s) => s !== defaultSide && s !== second)
  return [defaultSide, second, ...rest]
}

function resolve_candidate_end(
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

function is_free_end(ref: EndpointRef): boolean {
  return ref.along === undefined && ref.portId === undefined
}

function try_straight_candidate_points(
  sSide: Side,
  eSide: Side,
  ctx: CandidateRouteContext,
): { start: Point; end: Point } | undefined {
  if (ctx.parallelSlot !== 0) return undefined
  if (!is_free_end(ctx.wire.from) || !is_free_end(ctx.wire.to)) {
    return undefined
  }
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

function resolve_candidate_pair_points(
  sSide: Side,
  eSide: Side,
  ctx: CandidateRouteContext,
): { start: Point; end: Point } {
  if (is_default_side_pair(ctx, sSide, eSide)) {
    return { start: ctx.defaultEnds.from.at, end: ctx.defaultEnds.to.at }
  }
  const snapped = try_straight_candidate_points(sSide, eSide, ctx)
  if (snapped) return snapped
  return {
    start: resolve_candidate_end(
      ctx.wire.from,
      sSide,
      ctx.defaultEnds.from,
      ctx.fromPart.rect,
      ctx.parallelSlot,
    ),
    end: resolve_candidate_end(
      ctx.wire.to,
      eSide,
      ctx.defaultEnds.to,
      ctx.toPart.rect,
      ctx.parallelSlot,
    ),
  }
}

function point_inside_rect(pt: Point, r: Rect): boolean {
  return (
    pt[0] > r.x && pt[0] < r.x + r.w && pt[1] > r.y && pt[1] < r.y + r.h
  )
}

function append_safe_obstacles(
  out: Rect[],
  rects: readonly Rect[],
  pad: number,
  start: Point,
  end: Point,
): void {
  for (const rect of rects) {
    const padded = pad > 0 ? inflateRect(rect, pad) : rect
    if (
      !point_inside_rect(start, padded) &&
      !point_inside_rect(end, padded)
    ) {
      out.push(padded)
    }
  }
}

function build_astar_obstacles(
  start: Point,
  end: Point,
  obstacles: readonly Rect[],
  nonAncGroups: readonly Rect[],
  chromeObstacles: readonly Rect[],
): Rect[] {
  const out = [...obstacles]
  append_safe_obstacles(
    out,
    nonAncGroups,
    GROUP_BORDER_CLEARANCE,
    start,
    end,
  )
  append_safe_obstacles(out, chromeObstacles, 2, start, end)
  return out
}

function pick_better(
  a: _ScoredCandidate | undefined,
  b: _ScoredCandidate | undefined,
): _ScoredCandidate | undefined {
  if (!a) return b
  if (!b) return a
  return b.score < a.score ? b : a
}

const OPPOSITE_SIDES: Readonly<Record<Side, Side>> = {
  n: 's',
  s: 'n',
  e: 'w',
  w: 'e',
}

function is_opposite_pair(a: Side, b: Side): boolean {
  return OPPOSITE_SIDES[a] === b
}

function rect_perp_span(
  rect: Rect,
  horiz: boolean,
): readonly [number, number] {
  return horiz ? [rect.y, rect.h] : [rect.x, rect.w]
}

function safe_overlap_interval(
  rectA: Rect,
  rectB: Rect,
  horiz: boolean,
): readonly [number, number] | undefined {
  const [a0, aS] = rect_perp_span(rectA, horiz)
  const [b0, bS] = rect_perp_span(rectB, horiz)
  const lo = Math.max(a0 + PORT_MIN_ALONG * aS, b0 + PORT_MIN_ALONG * bS)
  const hi = Math.min(a0 + PORT_MAX_ALONG * aS, b0 + PORT_MAX_ALONG * bS)
  return hi >= lo ? [lo, hi] : undefined
}

function push_if_in_span(
  out: number[],
  val: number,
  lo: number,
  hi: number,
): void {
  if (val >= lo && val <= hi) out.push(val)
}

function collect_escape_coords_for_rects(
  rects: readonly Rect[],
  horiz: boolean,
  lo: number,
  hi: number,
): number[] {
  const raw: number[] = []
  for (const r of rects) {
    const start = horiz ? r.y : r.x
    const size = horiz ? r.h : r.w
    push_if_in_span(raw, start - CHROME_CLEARANCE_PX, lo, hi)
    push_if_in_span(raw, start + size + CHROME_CLEARANCE_PX, lo, hi)
  }
  return dedupe_coords([...raw, lo, hi])
}

function make_straight_pair(
  coord: number,
  rectA: Rect,
  sSide: Side,
  rectB: Rect,
  eSide: Side,
  horiz: boolean,
): { readonly start: Point; readonly end: Point } {
  const alongA = horiz
    ? (coord - rectA.y) / Math.max(1, rectA.h)
    : (coord - rectA.x) / Math.max(1, rectA.w)
  const alongB = horiz
    ? (coord - rectB.y) / Math.max(1, rectB.h)
    : (coord - rectB.x) / Math.max(1, rectB.w)
  return {
    start: sidePoint(rectA, sSide, clampAlong(alongA)),
    end: sidePoint(rectB, eSide, clampAlong(alongB)),
  }
}

function can_shift_straight(
  sSide: Side,
  eSide: Side,
  ctx: CandidateRouteContext,
): boolean {
  if (ctx.parallelSlot !== 0 || !is_opposite_pair(sSide, eSide)) {
    return false
  }
  return is_free_end(ctx.wire.from) && is_free_end(ctx.wire.to)
}

function collect_shifted_straight_pairs(
  sSide: Side,
  eSide: Side,
  ctx: CandidateRouteContext,
): { readonly start: Point; readonly end: Point }[] {
  if (!can_shift_straight(sSide, eSide, ctx)) return []
  const horiz = is_horizontal(sSide)
  const span = safe_overlap_interval(
    ctx.fromPart.rect,
    ctx.toPart.rect,
    horiz,
  )
  const blockers = [...(ctx.chromeObstacles ?? []), ...ctx.placedPills]
  if (!span || blockers.length === 0) return []
  return collect_escape_coords_for_rects(
    blockers,
    horiz,
    span[0],
    span[1],
  ).map((coord) =>
    make_straight_pair(
      coord,
      ctx.fromPart.rect,
      sSide,
      ctx.toPart.rect,
      eSide,
      horiz,
    ),
  )
}

function vertical_chrome_detours(
  start: Point,
  end: Point,
  rect: Rect,
): Point[][] {
  const minY = Math.min(start[1], end[1])
  const maxY = Math.max(start[1], end[1])
  const above = rect.y - CHROME_CLEARANCE_PX
  const below = rect.y + rect.h + CHROME_CLEARANCE_PX
  if (above <= minY + 4 || below >= maxY - 4) return []
  const y1 = end[1] >= start[1] ? above : below
  const y2 = end[1] >= start[1] ? below : above
  const left = rect.x - CHROME_CLEARANCE_PX
  const right = rect.x + rect.w + CHROME_CLEARANCE_PX
  return [
    simplifyPolyline([
      start,
      [start[0], y1],
      [right, y1],
      [right, y2],
      [end[0], y2],
      end,
    ]),
    simplifyPolyline([
      start,
      [start[0], y1],
      [left, y1],
      [left, y2],
      [end[0], y2],
      end,
    ]),
  ]
}

function horizontal_chrome_detours(
  start: Point,
  end: Point,
  rect: Rect,
): Point[][] {
  const minX = Math.min(start[0], end[0])
  const maxX = Math.max(start[0], end[0])
  const left = rect.x - CHROME_CLEARANCE_PX
  const right = rect.x + rect.w + CHROME_CLEARANCE_PX
  if (left <= minX + 4 || right >= maxX - 4) return []
  const x1 = end[0] >= start[0] ? left : right
  const x2 = end[0] >= start[0] ? right : left
  const above = rect.y - CHROME_CLEARANCE_PX
  const below = rect.y + rect.h + CHROME_CLEARANCE_PX
  return [
    simplifyPolyline([
      start,
      [x1, start[1]],
      [x1, above],
      [x2, above],
      [x2, end[1]],
      end,
    ]),
    simplifyPolyline([
      start,
      [x1, start[1]],
      [x1, below],
      [x2, below],
      [x2, end[1]],
      end,
    ]),
  ]
}

function collect_detours_for_rect(
  start: Point,
  sSide: Side,
  end: Point,
  eSide: Side,
  rect: Rect,
): Point[][] {
  if (!segmentIntersectsRect(start, end, rect, 0.5)) return []
  const raw = is_horizontal(sSide)
    ? horizontal_chrome_detours(start, end, rect)
    : vertical_chrome_detours(start, end, rect)
  return raw.filter(
    (pts) => pts.length >= 2 && ends_agree(pts, sSide, eSide),
  )
}

function build_chrome_detours(
  start: Point,
  sSide: Side,
  end: Point,
  eSide: Side,
  chromeObstacles: readonly Rect[],
): Point[][] {
  const out: Point[][] = []
  for (const r of chromeObstacles) {
    out.push(...collect_detours_for_rect(start, sSide, end, eSide, r))
  }
  return out
}

function score_pair_polylines(
  polylines: readonly Point[][],
  sSide: Side,
  eSide: Side,
  start: Point,
  end: Point,
  ctx: CandidateRouteContext,
  initial: _ScoredCandidate | undefined,
): _ScoredCandidate | undefined {
  let best = initial
  for (const pts of polylines) {
    const scored = score_polyline(pts, sSide, eSide, start, end, ctx)
    best = pick_better(best, scored)
  }
  return best
}

function evaluate_shifted_straights(
  sSide: Side,
  eSide: Side,
  ctx: CandidateRouteContext,
  initial: _ScoredCandidate | undefined,
): _ScoredCandidate | undefined {
  let best = initial
  for (const pair of collect_shifted_straight_pairs(sSide, eSide, ctx)) {
    const pts = straight_line(pair.start, sSide, pair.end, eSide)
    if (!pts) continue
    const scored = score_polyline(
      pts,
      sSide,
      eSide,
      pair.start,
      pair.end,
      ctx,
    )
    best = pick_better(best, scored)
  }
  return best
}

function evaluate_pair_fast(
  sSide: Side,
  eSide: Side,
  ctx: CandidateRouteContext,
): _ScoredCandidate | undefined {
  const { start, end } = resolve_candidate_pair_points(sSide, eSide, ctx)
  const polylines = [
    ...buildFastPolylines(
      start,
      sSide,
      end,
      eSide,
      ctx.wire.label,
      ctx.parallelSlot,
      ctx.allGroups,
    ),
    ...build_chrome_detours(
      start,
      sSide,
      end,
      eSide,
      ctx.chromeObstacles ?? [],
    ),
  ]
  const base = score_pair_polylines(
    polylines,
    sSide,
    eSide,
    start,
    end,
    ctx,
    undefined,
  )
  return base?.ideal
    ? base
    : evaluate_shifted_straights(sSide, eSide, ctx, base)
}

function top_astar_pairs(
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

function evaluate_single_astar_pair(
  sSide: Side,
  eSide: Side,
  ctx: CandidateRouteContext,
): _ScoredCandidate | undefined {
  const { start, end } = resolve_candidate_pair_points(sSide, eSide, ctx)
  const astarObs = build_astar_obstacles(
    start,
    end,
    ctx.obstacles,
    ctx.nonAncGroups,
    ctx.chromeObstacles ?? [],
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
  return pts
    ? score_polyline(pts, sSide, eSide, start, end, ctx)
    : undefined
}

function evaluate_astar_fallback(
  sSides: readonly Side[],
  eSides: readonly Side[],
  ctx: CandidateRouteContext,
): _ScoredCandidate | undefined {
  let best: _ScoredCandidate | undefined
  for (const [sSide, eSide] of top_astar_pairs(sSides, eSides)) {
    best = pick_better(best, evaluate_single_astar_pair(sSide, eSide, ctx))
  }
  return best
}

function is_ideal_short_circuit(
  cand: _ScoredCandidate | undefined,
): boolean {
  return Boolean(cand?.ideal)
}

interface _GridScanAcc {
  bestClean?: _ScoredCandidate
  bestAny?: _ScoredCandidate
}

function update_scan_acc(
  acc: _GridScanAcc,
  cand: _ScoredCandidate | undefined,
): void {
  acc.bestAny = pick_better(acc.bestAny, cand)
  if (cand?.clean) acc.bestClean = pick_better(acc.bestClean, cand)
}

function scan_row_for_start_side(
  sSide: Side,
  eSides: readonly Side[],
  skipDefault: boolean,
  ctx: CandidateRouteContext,
  acc: _GridScanAcc,
): void {
  for (let j = 0; j < eSides.length; j += 1) {
    if (skipDefault && j === 0) continue
    update_scan_acc(acc, evaluate_pair_fast(sSide, eSides[j]!, ctx))
  }
}

function scan_fast_side_grid(
  sSides: readonly Side[],
  eSides: readonly Side[],
  firstFast: _ScoredCandidate | undefined,
  ctx: CandidateRouteContext,
): _GridScanAcc {
  const acc: _GridScanAcc = {}
  update_scan_acc(acc, firstFast)
  for (let i = 0; i < sSides.length; i += 1) {
    scan_row_for_start_side(sSides[i]!, eSides, i === 0, ctx, acc)
  }
  return acc
}

function default_fallback_route(ctx: CandidateRouteContext): ChosenRoute {
  const { from, to } = ctx.defaultEnds
  const points = build_standard_elbow(from.at, from.side, to.at, to.side, 0)
  return {
    points,
    startSide: from.side,
    endSide: to.side,
    start: from.at,
    end: to.at,
  }
}

function build_pass_under_context(
  ctx: CandidateRouteContext,
): PassUnderContext {
  return {
    fromRect: ctx.fromPart.rect,
    toRect: ctx.toPart.rect,
    fromFixed: !is_free_end(ctx.wire.from),
    toFixed: !is_free_end(ctx.wire.to),
    fromFixedAt: ctx.defaultEnds.from.at,
    toFixedAt: ctx.defaultEnds.to.at,
    ...(ctx.wire.label ? { label: ctx.wire.label } : {}),
    nonEndpointParts: ctx.nonEndpointParts ?? [],
    partRects: ctx.partRects ?? ctx.obstacles,
    allGroups: ctx.allGroups,
    chromeObstacles: ctx.chromeObstacles ?? [],
    placedSegments: ctx.placedSegments,
    placedPills: ctx.placedPills,
    pickLabel: ctx.pickLabel,
  }
}

function accepts_pass_under(
  under: ChosenRoute,
  avoid: _ScoredCandidate | undefined,
  ctx: CandidateRouteContext,
): boolean {
  return isBetterPassUnder(
    under.points,
    avoid?.route.points,
    Boolean(avoid?.clean),
    ctx.fromPart.rect,
    ctx.toPart.rect,
  )
}

function try_pass_under_upgrade(
  sSides: readonly Side[],
  eSides: readonly Side[],
  avoid: _ScoredCandidate | undefined,
  ctx: CandidateRouteContext,
): ChosenRoute | undefined {
  if (!ctx.nonEndpointParts?.length) return undefined
  const under = findBestPassUnderRoute(
    sSides,
    eSides,
    build_pass_under_context(ctx),
  )
  return under && accepts_pass_under(under, avoid, ctx) ? under : undefined
}

function resolve_astar_or_pass_under(
  sSides: readonly Side[],
  eSides: readonly Side[],
  bestAny: _ScoredCandidate | undefined,
  ctx: CandidateRouteContext,
): ChosenRoute {
  const winner = pick_better(
    bestAny,
    evaluate_astar_fallback(sSides, eSides, ctx),
  )
  const under = try_pass_under_upgrade(sSides, eSides, winner, ctx)
  return under ?? winner?.route ?? default_fallback_route(ctx)
}

/**
 * Evaluates valid `(startSide, endSide)` candidate pairs and selects the
 * highest-scoring obstacle-free, group-border-safe orthogonal route, or a
 * crisp perpendicular pass-under route when obstacle avoidance requires a
 * convoluted multi-bend or backtracking detour.
 */
export function selectBestMultiSideRoute(
  ctx: CandidateRouteContext,
): ChosenRoute {
  const sSides = candidate_sides_for(
    ctx.wire.from,
    ctx.defaultEnds.from.side,
    ctx.fromPart.rect,
    ctx.toPart.rect,
  )
  const eSides = candidate_sides_for(
    ctx.wire.to,
    ctx.defaultEnds.to.side,
    ctx.toPart.rect,
    ctx.fromPart.rect,
  )
  const firstFast = evaluate_pair_fast(sSides[0]!, eSides[0]!, ctx)
  if (is_ideal_short_circuit(firstFast)) return firstFast!.route
  const { bestClean, bestAny } = scan_fast_side_grid(
    sSides,
    eSides,
    firstFast,
    ctx,
  )
  if (bestClean) {
    return (
      try_pass_under_upgrade(sSides, eSides, bestClean, ctx) ??
      bestClean.route
    )
  }
  return resolve_astar_or_pass_under(sSides, eSides, bestAny, ctx)
}
