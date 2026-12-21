/**
 * Obstacle-aware multi-side orthogonal & smooth cubic Bézier wire router,
 * self-loop planner, parallel edge separator, sequence message bypass,
 * isometric plate risers, and obstacle-aware wire label placement.
 */

import type {
  PlannedPart,
  PlannedWire,
  Point,
  Rect,
  ResolvedWire,
  Side,
} from '#src/ir'

import { routeAStar, segmentKey } from './astar'
import { buildFastPolylines, selectBestMultiSideRoute } from './candidates'
import { buildSelfLoop, buildSmoothCurve, pickSelfLoopSide } from './curves'
import {
  ISO_STORE_LIFT,
  SLAB_DROP,
  UNIT,
  collectChromeObstacles,
  distance,
  formatPoint,
  groupLabelObstacles,
  inflateRect,
  isoPoint,
  lerp,
  nodeBadgeRect,
  optional,
  pointInRect,
  rectsOverlap,
  roundedPath,
  segmentIntersectsRect,
  simplifyPolyline,
  toPx,
  wirePillRect,
} from './geom'
import type { EndpointPosition, ResolvedWireEnds } from './ports'
import { solvePlanWireCollisions } from './solver'

/**
 * Input for standalone {@link routeWire} routing.
 */
export interface RouteWireInput {
  readonly start: Point
  readonly startSide: Side
  readonly end: Point
  readonly endSide: Side
  readonly via?: readonly Point[]
  readonly obstacles?: readonly Rect[]
  readonly usedSegments?: ReadonlySet<string>
  readonly label?: string
}

/**
 * Pixel-space sequence message coordinates bypassing the A* router.
 */
export interface SequenceWireRoute {
  readonly fromX: number
  readonly toX: number
  readonly y: number
  readonly isSelf: boolean
}

function segment_hits_obstacles(
  a: Point,
  b: Point,
  obstacles: readonly Rect[],
): boolean {
  for (const rect of obstacles) {
    if (segmentIntersectsRect(a, b, rect, 0.5)) return true
  }
  return false
}

function polyline_clear(
  points: readonly Point[],
  obstacles: readonly Rect[],
): boolean {
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (a && b && segment_hits_obstacles(a, b, obstacles)) return false
  }
  return true
}

function try_fast_route(
  start: Point,
  startSide: Side,
  end: Point,
  endSide: Side,
  obstacles: readonly Rect[],
  label?: string,
): Point[] | undefined {
  const candidates = buildFastPolylines(
    start,
    startSide,
    end,
    endSide,
    label,
    0,
  )
  for (const pts of candidates) {
    if (polyline_clear(pts, obstacles)) return pts
  }
  return undefined
}

function fallback_route(
  input: RouteWireInput,
  obstacles: readonly Rect[],
): Point[] {
  const astar = routeAStar({
    start: input.start,
    startSide: input.startSide,
    end: input.end,
    endSide: input.endSide,
    obstacles,
    usedSegments: input.usedSegments,
  })
  if (astar) return astar
  const fast = buildFastPolylines(
    input.start,
    input.startSide,
    input.end,
    input.endSide,
    input.label,
    0,
  )
  return fast.at(-1) ?? [input.start, input.end]
}

/**
 * Routes a single orthogonal wire between `start` and `end`, honoring
 * explicit `via` points verbatim, using an O(N) fast check (including
 * asymmetric labeled elbows) when clear, and falling back to obstacle-aware
 * sparse channel A* when blocked.
 */
export function routeWire(input: RouteWireInput): Point[] {
  const { start, startSide, end, endSide, via } = input
  if (via && via.length > 0) {
    return simplifyPolyline([start, ...via, end])
  }
  const obstacles = input.obstacles ?? []
  const fast = try_fast_route(
    start,
    startSide,
    end,
    endSide,
    obstacles,
    input.label,
  )
  return fast ?? fallback_route(input, obstacles)
}

interface _LabelCandidate {
  readonly point: Point
  readonly tier: number
  readonly horizFit: number
  readonly centered: number
  readonly len: number
}

const LABEL_T_SAMPLES: readonly number[] = [
  0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65, 0.3, 0.7, 0.25, 0.75, 0.2, 0.8,
]

function pill_hits_parts(pill: Rect, obstacles: readonly Rect[]): boolean {
  for (const rect of obstacles) {
    if (rectsOverlap(pill, inflateRect(rect, 2), 0)) return true
  }
  return false
}

function pill_hits_existing_pills(
  pill: Rect,
  placedPills: readonly Rect[],
): boolean {
  for (const other of placedPills) {
    if (rectsOverlap(pill, inflateRect(other, 2), 0)) return true
  }
  return false
}

function pill_hits_single_group(pill: Rect, group: PlannedPart): boolean {
  return groupLabelObstacles(group).some((obs) =>
    rectsOverlap(pill, obs, 0),
  )
}

function pill_hits_groups(
  pill: Rect,
  groups: readonly PlannedPart[],
): boolean {
  for (const group of groups) {
    if (pill_hits_single_group(pill, group)) return true
  }
  return false
}

interface _LabelEvalContext {
  readonly points: readonly Point[]
  readonly segIndex: number
  readonly label: string | undefined
  readonly obstacles: readonly Rect[]
  readonly groups: readonly PlannedPart[]
  readonly placedPills: readonly Rect[]
  readonly otherSegments: readonly (readonly [Point, Point])[]
}

function pill_hits_other_segments(
  pill: Rect,
  otherSegments: readonly (readonly [Point, Point])[],
): boolean {
  const padded = inflateRect(pill, 2)
  for (const [a, b] of otherSegments) {
    if (segmentIntersectsRect(a, b, padded, 0)) return true
  }
  return false
}

function seg_pair_hits_rect(
  a: Point | undefined,
  b: Point | undefined,
  rect: Rect,
): boolean {
  return Boolean(a && b && segmentIntersectsRect(a, b, rect, 0))
}

function pill_hits_own_bends(
  pill: Rect,
  points: readonly Point[],
  segIndex: number,
): boolean {
  const padded = inflateRect(pill, 2)
  for (let i = 0; i < points.length - 1; i += 1) {
    if (
      i !== segIndex &&
      seg_pair_hits_rect(points[i], points[i + 1], padded)
    ) {
      return true
    }
  }
  return false
}

function pill_hits_wire_geometry(
  pill: Rect,
  ctx: _LabelEvalContext,
): boolean {
  return (
    pill_hits_other_segments(pill, ctx.otherSegments) ||
    pill_hits_own_bends(pill, ctx.points, ctx.segIndex)
  )
}

function score_label_tier(point: Point, ctx: _LabelEvalContext): number {
  const pill = wirePillRect(point, ctx.label)
  if (pill_hits_parts(pill, ctx.obstacles)) return 0
  if (pill_hits_existing_pills(pill, ctx.placedPills)) return 1
  if (pill_hits_groups(pill, ctx.groups)) return 2
  return pill_hits_wire_geometry(pill, ctx) ? 3 : 4
}

function is_better_candidate(
  next: _LabelCandidate,
  curr: _LabelCandidate | undefined,
): boolean {
  if (!curr) return true
  if (next.tier !== curr.tier) return next.tier > curr.tier
  if (next.horizFit !== curr.horizFit) return next.horizFit > curr.horizFit
  if (next.centered !== curr.centered) return next.centered > curr.centered
  return next.len > curr.len
}

function segment_horiz_fit(
  a: Point,
  b: Point,
  label: string | undefined,
): number {
  if (Math.abs(a[1] - b[1]) > 0.5) return 0
  const span = Math.abs(b[0] - a[0])
  const need = wirePillRect([0, 0], label).w + 8
  return span >= need ? 2 : 1
}

function eval_segment_samples(
  a: Point,
  b: Point,
  ctx: _LabelEvalContext,
  best: _LabelCandidate | undefined,
): _LabelCandidate | undefined {
  const len = distance(a, b)
  const horizFit = segment_horiz_fit(a, b, ctx.label)
  let current = best
  for (const t of LABEL_T_SAMPLES) {
    const point = lerp(a, b, t)
    const tier = score_label_tier(point, ctx)
    const centered = Math.abs(t - 0.5) < 0.01 ? 1 : 0
    const cand: _LabelCandidate = { point, tier, horizFit, centered, len }
    if (is_better_candidate(cand, current)) current = cand
  }
  return current
}

function eval_segment_at(
  ctx: _LabelEvalContext,
  best: _LabelCandidate | undefined,
): _LabelCandidate | undefined {
  const a = ctx.points[ctx.segIndex]
  const b = ctx.points[ctx.segIndex + 1]
  if (!a || !b) return best
  return eval_segment_samples(a, b, ctx, best)
}

function scan_label_segments(
  base: Omit<_LabelEvalContext, 'segIndex'>,
): _LabelCandidate | undefined {
  let best: _LabelCandidate | undefined
  for (let i = 0; i < base.points.length - 1; i += 1) {
    best = eval_segment_at({ ...base, segIndex: i }, best)
  }
  return best
}

/**
 * Picks the cleanest unobstructed segment point for a wire label,
 * preferring horizontal arms wide enough for the pill whose full bounding
 * box clears all parts, existing pills, group borders, and other wire
 * segments.
 */
export function pickLabelPoint(
  points: readonly Point[],
  obstacles: readonly Rect[],
  label?: string,
  groups: readonly PlannedPart[] = [],
  placedPills: readonly Rect[] = [],
  otherSegments: readonly (readonly [Point, Point])[] = [],
): Point | undefined {
  return scan_label_segments({
    points,
    label,
    obstacles,
    groups,
    placedPills,
    otherSegments,
  })?.point
}

function record_used_segments(
  points: readonly Point[],
  used: Set<string>,
  placedSegments: (readonly [Point, Point])[],
): void {
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (a && b) {
      used.add(segmentKey(a, b))
      placedSegments.push([a, b])
    }
  }
}

/**
 * Context required to plan all wires for a Blueprint scene.
 */
export interface PlanWiresContext {
  readonly wires: readonly ResolvedWire[]
  readonly wireEnds: ReadonlyMap<string, ResolvedWireEnds>
  readonly parts: readonly PlannedPart[]
  readonly groups: readonly PlannedPart[]
  readonly partMap: ReadonlyMap<string, PlannedPart>
  readonly ancestors: ReadonlyMap<string, ReadonlySet<string>>
  readonly iso: boolean
  readonly origin: Point
  readonly sequenceWireRoutes?: ReadonlyMap<string, SequenceWireRoute>
}

interface _RoutingState {
  readonly usedSegments: Set<string>
  readonly placedSegments: (readonly [Point, Point])[]
  readonly placedPills: Rect[]
  readonly sideUsage: Map<string, number>
  readonly parallelMeta: ReadonlyMap<string, _ParallelMeta>
  readonly chromeObstacles: readonly Rect[]
  readonly groupLabelObstacles: readonly Rect[]
}

interface _ParallelMeta {
  readonly slot: number
  readonly canonicalForward: boolean
}

function unordered_pair_key(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

function group_wires_by_pair(
  wires: readonly ResolvedWire[],
): Map<string, ResolvedWire[]> {
  const byPair = new Map<string, ResolvedWire[]>()
  for (const w of wires) {
    if (w.from.nodeId === w.to.nodeId) continue
    const key = unordered_pair_key(w.from.nodeId, w.to.nodeId)
    const list = byPair.get(key) ?? []
    list.push(w)
    byPair.set(key, list)
  }
  return byPair
}

function record_pair_parallel_meta(
  group: readonly ResolvedWire[],
  meta: Map<string, _ParallelMeta>,
): void {
  const half = (group.length - 1) / 2
  for (let i = 0; i < group.length; i += 1) {
    const w = group[i]
    if (!w) continue
    meta.set(w.id, {
      slot: group.length > 1 ? i - half : 0,
      canonicalForward: w.from.nodeId <= w.to.nodeId,
    })
  }
}

function build_parallel_meta(
  wires: readonly ResolvedWire[],
): Map<string, _ParallelMeta> {
  const meta = new Map<string, _ParallelMeta>()
  for (const group of group_wires_by_pair(wires).values()) {
    record_pair_parallel_meta(group, meta)
  }
  return meta
}

function bump_side_usage(
  sideUsage: Map<string, number>,
  partId: string,
  side: Side,
): void {
  const key = `${partId}:${side}`
  sideUsage.set(key, (sideUsage.get(key) ?? 0) + 1)
}

function has_ancestor(
  nodeId: string,
  candidateId: string,
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  return ancestors.get(nodeId)?.has(candidateId) ?? false
}

function is_ancestor_of_either(
  id: string,
  fromId: string,
  toId: string,
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  return (
    has_ancestor(fromId, id, ancestors) || has_ancestor(toId, id, ancestors)
  )
}

function is_excluded_group(
  groupId: string,
  fromId: string,
  toId: string,
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  if (groupId === fromId || groupId === toId) return true
  return is_ancestor_of_either(groupId, fromId, toId, ancestors)
}

function build_wire_obstacles(
  fromId: string,
  toId: string,
  ctx: PlanWiresContext,
): { obstacles: Rect[]; nonAncGroups: Rect[] } {
  const obstacles: Rect[] = []
  const nonAncGroups: Rect[] = []
  for (const part of ctx.parts) {
    if (
      !is_ancestor_of_either(part.scopedId, fromId, toId, ctx.ancestors)
    ) {
      obstacles.push(part.rect)
    }
  }
  for (const group of ctx.groups) {
    if (!is_excluded_group(group.scopedId, fromId, toId, ctx.ancestors)) {
      obstacles.push(group.rect)
      nonAncGroups.push(group.rect)
    }
  }
  return { obstacles, nonAncGroups }
}

const RISER_OFFSETS: readonly Point[] = [
  [0.78, 0.25],
  [0.22, 0.25],
  [0.82, 0.72],
  [0.5, 0.22],
  [0.82, 0.5],
  [0.5, 0.5],
]

function is_leaf_iso_target(part: PlannedPart): boolean {
  return part.shape !== 'plate'
}

function child_label_zone(part: PlannedPart): Rect {
  return {
    x: part.rect.x + part.rect.w * 0.1,
    y: part.rect.y + part.rect.h * 0.25,
    w: part.rect.w * 0.75,
    h: part.rect.h * 0.65,
  }
}

function shares_plane_z(
  part: PlannedPart,
  a: PlannedPart,
  b: PlannedPart,
): boolean {
  const pz = part.z ?? 0
  return pz === (a.z ?? 0) || pz === (b.z ?? 0)
}

function is_sibling_child_on_planes(
  part: PlannedPart,
  a: PlannedPart,
  b: PlannedPart,
): boolean {
  if (part === a || part === b || part.shape === 'plate') return false
  return shares_plane_z(part, a, b)
}

function hits_nested_child_label(
  ptPx: Point,
  a: PlannedPart,
  b: PlannedPart,
  parts: readonly PlannedPart[],
): boolean {
  for (const part of parts) {
    if (
      is_sibling_child_on_planes(part, a, b) &&
      pointInRect(ptPx, child_label_zone(part), 2)
    ) {
      return true
    }
  }
  return false
}

function pick_clear_riser_point(
  region: Rect,
  a: PlannedPart,
  b: PlannedPart,
  parts: readonly PlannedPart[],
): Point {
  for (const [fx, fy] of RISER_OFFSETS) {
    const cand: Point = [region.x + region.w * fx, region.y + region.h * fy]
    if (!hits_nested_child_label(cand, a, b, parts)) {
      return [cand[0] / UNIT, cand[1] / UNIT]
    }
  }
  return [
    (region.x + region.w * 0.78) / UNIT,
    (region.y + region.h * 0.25) / UNIT,
  ]
}

function overlap_rect(a: Rect, b: Rect): Rect | undefined {
  const x0 = Math.max(a.x, b.x)
  const y0 = Math.max(a.y, b.y)
  const x1 = Math.min(a.x + a.w, b.x + b.w)
  const y1 = Math.min(a.y + a.h, b.y + b.h)
  return x1 > x0 && y1 > y0
    ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
    : undefined
}

function clamp_riser_x(
  rawX: number,
  target: PlannedPart,
  other: PlannedPart,
): number {
  const overlap = is_leaf_iso_target(other)
    ? overlap_rect(target.rect, other.rect)
    : undefined
  if (!overlap || overlap.w < 12) return rawX
  return Math.min(Math.max(rawX, overlap.x + 6), overlap.x + overlap.w - 6)
}

function leaf_riser_at(target: PlannedPart, other: PlannedPart): Point {
  const rawX = target.rect.x + target.rect.w * 0.78
  const x = clamp_riser_x(rawX, target, other)
  const y = target.rect.y + target.rect.h * 0.25
  return [x / UNIT, y / UNIT]
}

function default_riser_at(
  a: PlannedPart,
  b: PlannedPart,
  parts: readonly PlannedPart[] = [],
): Point {
  if (is_leaf_iso_target(b)) return leaf_riser_at(b, a)
  if (is_leaf_iso_target(a)) return leaf_riser_at(a, b)
  const region = overlap_rect(a.rect, b.rect) ?? a.rect
  return pick_clear_riser_point(region, a, b, parts)
}

function lower_part_lift(part: PlannedPart): number {
  return part.shape === 'store' && Boolean(part.plane) ? ISO_STORE_LIFT : 0
}

function part_riser_z(part: PlannedPart, upper: PlannedPart): number {
  const z = part.z ?? 0
  if (part === upper) return part.drop ? z - SLAB_DROP : z
  return z + lower_part_lift(part)
}

function riser_end(
  part: PlannedPart,
  upper: PlannedPart,
  at: Point,
  origin: Point,
): Point {
  return isoPoint(at, part_riser_z(part, upper), origin)
}

function find_enclosing_plate(
  anc: ReadonlySet<string>,
  partMap: ReadonlyMap<string, PlannedPart>,
): string | undefined {
  for (const id of anc) {
    if (partMap.get(id)?.shape === 'plate') return id
  }
  return undefined
}

function resolve_riser_under(
  upper: PlannedPart,
  ctx: PlanWiresContext,
): string {
  if (upper.shape === 'plate') return upper.scopedId
  const anc = ctx.ancestors.get(upper.scopedId)
  return (anc && find_enclosing_plate(anc, ctx.partMap)) ?? upper.scopedId
}

function pick_upper_part(a: PlannedPart, b: PlannedPart): PlannedPart {
  return (a.z ?? 0) >= (b.z ?? 0) ? a : b
}

function resolve_riser_endpoints(
  wire: ResolvedWire,
  fromPart: PlannedPart,
  toPart: PlannedPart,
  origin: Point,
  parts: readonly PlannedPart[],
): readonly [Point, Point] {
  const upper = pick_upper_part(fromPart, toPart)
  const at = wire.at ?? default_riser_at(fromPart, toPart, parts)
  return [
    riser_end(fromPart, upper, at, origin),
    riser_end(toPart, upper, at, origin),
  ]
}

/**
 * Plans an isometric vertical riser dropping between two elevated plates or
 * nested parts through the unified `isoPoint(at, z + lift, origin)`
 * projection, targeting lifted 2.5D `store` top faces cleanly away from
 * centered labels.
 */
export function planRiser(
  wire: ResolvedWire,
  fromPart: PlannedPart,
  toPart: PlannedPart,
  origin: Point,
  underId?: string,
  parts: readonly PlannedPart[] = [],
): PlannedWire {
  const upper = pick_upper_part(fromPart, toPart)
  const [start, end] = resolve_riser_endpoints(
    wire,
    fromPart,
    toPart,
    origin,
    parts,
  )
  const points: readonly Point[] = [start, end]
  const base: PlannedWire = {
    id: wire.id,
    points,
    d: `M ${formatPoint(start)} L ${formatPoint(end)}`,
    style: wire.style,
    arrow: wire.arrow,
    ends: [wire.from.nodeId, wire.to.nodeId],
    under: underId ?? upper.scopedId,
    accent: wire.accent,
  }
  return attach_wire_optionals(base, wire, lerp(start, end, 0.5))
}

function attach_wire_optionals(
  base: PlannedWire,
  wire: ResolvedWire,
  labelAt: Point | undefined,
): PlannedWire {
  const labelPos = wire.label ? labelAt : undefined
  return {
    ...base,
    ...optional('curve', wire.curve),
    ...optional('color', wire.color),
    ...optional('label', wire.label),
    ...optional('labelAt', labelPos),
    ...optional('layer', wire.layer),
    ...optional('span', wire.span),
  }
}

function project_iso_points(
  points: readonly Point[],
  z: number,
  origin: Point,
): Point[] {
  return points.map(([x, y]) => isoPoint([x / UNIT, y / UNIT], z, origin))
}

function should_use_riser(
  wire: ResolvedWire,
  fromPart: PlannedPart,
  toPart: PlannedPart,
  ends: ResolvedWireEnds | undefined,
): boolean {
  const sameZ = (fromPart.z ?? 0) === (toPart.z ?? 0)
  return !sameZ || Boolean(wire.at) || !ends
}

function plan_iso_wire(
  wire: ResolvedWire,
  fromPart: PlannedPart,
  toPart: PlannedPart,
  ends: ResolvedWireEnds | undefined,
  ctx: PlanWiresContext,
): PlannedWire {
  if (should_use_riser(wire, fromPart, toPart, ends) || !ends) {
    const underId = resolve_riser_under(
      pick_upper_part(fromPart, toPart),
      ctx,
    )
    return planRiser(wire, fromPart, toPart, ctx.origin, underId, ctx.parts)
  }
  return plan_same_plane_iso_wire(wire, fromPart, ends, ctx.origin)
}

function plan_same_plane_iso_wire(
  wire: ResolvedWire,
  fromPart: PlannedPart,
  ends: ResolvedWireEnds,
  origin: Point,
): PlannedWire {
  const localVia = wire.via?.map(([x, y]): Point => [x * UNIT, y * UNIT])
  const localPts = routeWire({
    start: ends.from.at,
    startSide: ends.from.side,
    end: ends.to.at,
    endSide: ends.to.side,
    via: localVia,
    ...optional('label', wire.label),
  })
  const screenPts = project_iso_points(localPts, fromPart.z ?? 0, origin)
  const base: PlannedWire = {
    id: wire.id,
    points: screenPts,
    d: roundedPath(screenPts),
    style: wire.style,
    arrow: wire.arrow,
    ends: [wire.from.nodeId, wire.to.nodeId],
    accent: wire.accent,
  }
  return attach_wire_optionals(base, wire, pickLabelPoint(screenPts, []))
}

const SEQ_SELF_W = 1.8 * UNIT
const SEQ_SELF_H = 1.4 * UNIT

function plan_sequence_wire(
  wire: ResolvedWire,
  route: SequenceWireRoute,
): PlannedWire {
  const { fromX, toX, y } = route
  if (route.isSelf) {
    const points: readonly Point[] = [
      [fromX, y],
      [fromX + SEQ_SELF_W, y],
      [fromX + SEQ_SELF_W, y + SEQ_SELF_H],
      [fromX, y + SEQ_SELF_H],
    ]
    const pillW = wirePillRect([0, 0], wire.label).w
    const labelAt: Point = [
      fromX + SEQ_SELF_W + pillW / 2 + 6,
      y + SEQ_SELF_H / 2,
    ]
    const base: PlannedWire = {
      id: wire.id,
      points,
      d: roundedPath(points),
      style: wire.style,
      arrow: wire.arrow,
      ends: [wire.from.nodeId, wire.to.nodeId],
      accent: wire.accent,
    }
    return attach_wire_optionals(base, wire, labelAt)
  }
  const start: Point = [fromX, y]
  const end: Point = [toX, y]
  const points: readonly Point[] = [start, end]
  const labelAt: Point = [(fromX + toX) / 2, y - 10]
  const base: PlannedWire = {
    id: wire.id,
    points,
    d: `M ${formatPoint(start)} L ${formatPoint(end)}`,
    style: wire.style,
    arrow: wire.arrow,
    ends: [wire.from.nodeId, wire.to.nodeId],
    accent: wire.accent,
  }
  return attach_wire_optionals(base, wire, labelAt)
}

function plan_self_loop_wire(
  wire: ResolvedWire,
  part: PlannedPart,
  obstacles: readonly Rect[],
  state: _RoutingState,
): PlannedWire {
  const otherObs = obstacles.filter((r) => r !== part.rect)
  const side = pickSelfLoopSide(
    part.scopedId,
    part.rect,
    wire.from.side ?? wire.to.side,
    otherObs,
    state.sideUsage,
  )
  const loop = buildSelfLoop(part.rect, side, wire.curve, wire.label)
  bump_side_usage(state.sideUsage, part.scopedId, side)
  record_used_segments(
    loop.points,
    state.usedSegments,
    state.placedSegments,
  )
  if (wire.label) {
    state.placedPills.push(wirePillRect(loop.labelAt, wire.label))
  }
  const base: PlannedWire = {
    id: wire.id,
    points: loop.points,
    d: loop.d,
    style: wire.style,
    arrow: wire.arrow,
    ends: [wire.from.nodeId, wire.to.nodeId],
    accent: wire.accent,
  }
  return attach_wire_optionals(base, wire, loop.labelAt)
}

function plan_explicit_via_wire(
  wire: ResolvedWire,
  ends: ResolvedWireEnds,
  partRects: readonly Rect[],
  groups: readonly PlannedPart[],
  state: _RoutingState,
): PlannedWire {
  const viaPx = wire.via?.map(toPx) ?? []
  const points = simplifyPolyline([ends.from.at, ...viaPx, ends.to.at])
  bump_side_usage(state.sideUsage, wire.from.nodeId, ends.from.side)
  bump_side_usage(state.sideUsage, wire.to.nodeId, ends.to.side)
  const prevSegments = [...state.placedSegments]
  record_used_segments(points, state.usedSegments, state.placedSegments)
  const labelAt = pickLabelPoint(
    points,
    partRects,
    wire.label,
    groups,
    state.placedPills,
    prevSegments,
  )
  if (wire.label && labelAt) {
    state.placedPills.push(wirePillRect(labelAt, wire.label))
  }
  const base: PlannedWire = {
    id: wire.id,
    points,
    d: roundedPath(points),
    style: wire.style,
    arrow: wire.arrow,
    ends: [wire.from.nodeId, wire.to.nodeId],
    accent: wire.accent,
  }
  return attach_wire_optionals(base, wire, labelAt)
}

function finalize_planned_wire(
  wire: ResolvedWire,
  points: readonly Point[],
  d: string,
  labelAt: Point | undefined,
  startSide: Side,
  endSide: Side,
  state: _RoutingState,
): PlannedWire {
  bump_side_usage(state.sideUsage, wire.from.nodeId, startSide)
  bump_side_usage(state.sideUsage, wire.to.nodeId, endSide)
  record_used_segments(points, state.usedSegments, state.placedSegments)
  if (wire.label && labelAt) {
    state.placedPills.push(wirePillRect(labelAt, wire.label))
  }
  const base: PlannedWire = {
    id: wire.id,
    points,
    d,
    style: wire.style,
    arrow: wire.arrow,
    ends: [wire.from.nodeId, wire.to.nodeId],
    accent: wire.accent,
  }
  return attach_wire_optionals(base, wire, labelAt)
}

function build_routed_multi_side_wire(
  wire: ResolvedWire,
  fromPart: PlannedPart,
  toPart: PlannedPart,
  ends: ResolvedWireEnds,
  obstacles: readonly Rect[],
  nonAncGroups: readonly Rect[],
  ctx: PlanWiresContext,
  partRects: readonly Rect[],
  state: _RoutingState,
): PlannedWire {
  const pMeta = state.parallelMeta.get(wire.id) ?? {
    slot: 0,
    canonicalForward: true,
  }
  const pick_label = (pts: readonly Point[]) =>
    pickLabelPoint(
      pts,
      partRects,
      wire.label,
      ctx.groups,
      state.placedPills,
      state.placedSegments,
    )
  const chosen = selectBestMultiSideRoute({
    wire,
    fromPart,
    toPart,
    defaultEnds: ends,
    obstacles,
    nonAncGroups,
    allGroups: ctx.groups.map((g) => g.rect),
    chromeObstacles: state.chromeObstacles,
    groupLabelObstacles: state.groupLabelObstacles,
    placedSegments: state.placedSegments,
    placedPills: state.placedPills,
    sideUsage: state.sideUsage,
    usedSegments: state.usedSegments,
    parallelSlot: pMeta.slot,
    pickLabel: pick_label,
  })
  if (wire.curve === 'smooth') {
    const smooth = buildSmoothCurve(
      chosen.start,
      chosen.startSide,
      chosen.end,
      chosen.endSide,
      pMeta.slot,
      pMeta.canonicalForward,
    )
    return finalize_planned_wire(
      wire,
      smooth.points,
      smooth.d,
      smooth.labelAt,
      chosen.startSide,
      chosen.endSide,
      state,
    )
  }
  const labelAt = chosen.labelAt ?? pick_label(chosen.points)
  return finalize_planned_wire(
    wire,
    chosen.points,
    roundedPath(chosen.points),
    labelAt,
    chosen.startSide,
    chosen.endSide,
    state,
  )
}

function build_plan_wire(
  wire: ResolvedWire,
  fromPart: PlannedPart,
  toPart: PlannedPart,
  ends: ResolvedWireEnds,
  ctx: PlanWiresContext,
  partRects: readonly Rect[],
  state: _RoutingState,
): PlannedWire {
  const { obstacles, nonAncGroups } = build_wire_obstacles(
    wire.from.nodeId,
    wire.to.nodeId,
    ctx,
  )
  if (wire.from.nodeId === wire.to.nodeId) {
    return plan_self_loop_wire(wire, fromPart, obstacles, state)
  }
  if (wire.via?.length) {
    return plan_explicit_via_wire(wire, ends, partRects, ctx.groups, state)
  }
  return build_routed_multi_side_wire(
    wire,
    fromPart,
    toPart,
    ends,
    obstacles,
    nonAncGroups,
    ctx,
    partRects,
    state,
  )
}

function is_iso_pair(
  ctx: PlanWiresContext,
  fromPart: PlannedPart,
  toPart: PlannedPart,
): boolean {
  return ctx.iso && Boolean(fromPart.plane ?? toPart.plane)
}

function plan_endpoint_wire(
  wire: ResolvedWire,
  fromPart: PlannedPart,
  toPart: PlannedPart,
  ctx: PlanWiresContext,
  partRects: readonly Rect[],
  state: _RoutingState,
): PlannedWire | undefined {
  const ends = ctx.wireEnds.get(wire.id)
  if (is_iso_pair(ctx, fromPart, toPart)) {
    return plan_iso_wire(wire, fromPart, toPart, ends, ctx)
  }
  return ends
    ? build_plan_wire(wire, fromPart, toPart, ends, ctx, partRects, state)
    : undefined
}

function plan_single_wire(
  wire: ResolvedWire,
  ctx: PlanWiresContext,
  partRects: readonly Rect[],
  state: _RoutingState,
): PlannedWire | undefined {
  const seqRoute = ctx.sequenceWireRoutes?.get(wire.id)
  if (seqRoute) return plan_sequence_wire(wire, seqRoute)
  const fromPart = ctx.partMap.get(wire.from.nodeId)
  const toPart = ctx.partMap.get(wire.to.nodeId)
  if (!fromPart || !toPart) return undefined
  return plan_endpoint_wire(wire, fromPart, toPart, ctx, partRects, state)
}

function collect_node_badge_rects(parts: readonly PlannedPart[]): Rect[] {
  const out: Rect[] = []
  for (const part of parts) {
    const rect = nodeBadgeRect(part)
    if (rect) out.push(rect)
  }
  return out
}

/**
 * Plans all wires in a Blueprint scene (multi-side obstacle-avoiding
 * orthogonal & smooth cubic Bézier in plan mode with unified multi-pass
 * collision solving, direct horizontal/loop messages in sequence mode, and
 * risers / same-plane projected paths in isometric mode).
 */
export function planWires(ctx: PlanWiresContext): PlannedWire[] {
  const chromeObstacles = collectChromeObstacles(ctx.parts, ctx.groups)
  const groupLabelObs = [
    ...ctx.groups.flatMap(groupLabelObstacles),
    ...collect_node_badge_rects(ctx.parts),
  ]
  const state: _RoutingState = {
    usedSegments: new Set(),
    placedSegments: [],
    placedPills: [],
    sideUsage: new Map(),
    parallelMeta: build_parallel_meta(ctx.wires),
    chromeObstacles,
    groupLabelObstacles: groupLabelObs,
  }
  const partRects = ctx.parts.map((part) => part.rect)
  const out: PlannedWire[] = []
  for (const wire of ctx.wires) {
    const planned = plan_single_wire(wire, ctx, partRects, state)
    if (planned) out.push(planned)
  }
  if (ctx.iso || ctx.sequenceWireRoutes) return out
  const resolvedById = new Map(ctx.wires.map((w) => [w.id, w]))
  return solvePlanWireCollisions({
    wires: out,
    resolvedById,
    wireEnds: ctx.wireEnds,
    parts: ctx.parts,
    groups: ctx.groups,
    partMap: ctx.partMap,
    ancestors: ctx.ancestors,
    pickLabel: (wire, pts, placedPills, otherSegments) =>
      pickLabelPoint(
        pts,
        partRects,
        wire.label,
        ctx.groups,
        placedPills,
        otherSegments,
      ),
  })
}

export type { EndpointPosition }
