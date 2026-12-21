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
} from '#src/ir/index.ts'

import { routeAStar, segmentKey } from './astar.ts'
import {
  buildFastPolylines,
  selectBestMultiSideRoute,
} from './candidates.ts'
import {
  buildSelfLoop,
  buildSmoothCurve,
  pickSelfLoopSide,
} from './curves.ts'
import {
  COS,
  SLAB_DROP,
  UNIT,
  computeIsoCylinderMetrics,
  distance,
  formatPoint,
  inflateRect,
  isoPoint,
  lerp,
  optional,
  pointInRect,
  rectsOverlap,
  roundedPath,
  segmentIntersectsRect,
  simplifyPolyline,
  toPx,
  wirePillRect,
} from './geom.ts'
import type { EndpointPosition, ResolvedWireEnds } from './ports.ts'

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

function segmentHitsObstacles(
  a: Point,
  b: Point,
  obstacles: readonly Rect[],
): boolean {
  for (const rect of obstacles) {
    if (segmentIntersectsRect(a, b, rect, 0.5)) return true
  }
  return false
}

function polylineClear(
  points: readonly Point[],
  obstacles: readonly Rect[],
): boolean {
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (a && b && segmentHitsObstacles(a, b, obstacles)) return false
  }
  return true
}

function tryFastRoute(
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
    if (polylineClear(pts, obstacles)) return pts
  }
  return undefined
}

function fallbackRoute(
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
  const fast = tryFastRoute(
    start,
    startSide,
    end,
    endSide,
    obstacles,
    input.label,
  )
  return fast ?? fallbackRoute(input, obstacles)
}

interface LabelCandidate {
  readonly point: Point
  readonly tier: number
  readonly horizFit: number
  readonly centered: number
  readonly len: number
}

const LABEL_T_SAMPLES: readonly number[] = [
  0.5, 0.4, 0.6, 0.3, 0.7, 0.25, 0.75,
]

function pillHitsParts(pill: Rect, obstacles: readonly Rect[]): boolean {
  for (const rect of obstacles) {
    if (rectsOverlap(pill, inflateRect(rect, 2), 0)) return true
  }
  return false
}

function pillHitsExistingPills(
  pill: Rect,
  placedPills: readonly Rect[],
): boolean {
  for (const other of placedPills) {
    if (rectsOverlap(pill, inflateRect(other, 2), 0)) return true
  }
  return false
}

function groupEdges(rect: Rect): readonly (readonly [Point, Point])[] {
  const x2 = rect.x + rect.w
  const y2 = rect.y + rect.h
  return [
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
}

function pillHitsSingleGroup(pill: Rect, group: PlannedPart): boolean {
  for (const [a, b] of groupEdges(group.rect)) {
    if (segmentIntersectsRect(a, b, pill, 0.5)) return true
  }
  if (!group.label) return false
  const headerRect: Rect = {
    x: group.rect.x + 10,
    y: group.rect.y - 6,
    w: Math.max(24, group.label.length * 7),
    h: 12,
  }
  return rectsOverlap(pill, headerRect, 0.5)
}

function pillHitsGroups(
  pill: Rect,
  groups: readonly PlannedPart[],
): boolean {
  for (const group of groups) {
    if (pillHitsSingleGroup(pill, group)) return true
  }
  return false
}

function scoreLabelTier(
  point: Point,
  label: string | undefined,
  obstacles: readonly Rect[],
  groups: readonly PlannedPart[],
  placedPills: readonly Rect[],
): number {
  const pill = wirePillRect(point, label)
  if (pillHitsParts(pill, obstacles)) return 0
  if (pillHitsExistingPills(pill, placedPills)) return 1
  return pillHitsGroups(pill, groups) ? 2 : 3
}

function isBetterCandidate(
  next: LabelCandidate,
  curr: LabelCandidate | undefined,
): boolean {
  if (!curr) return true
  if (next.tier !== curr.tier) return next.tier > curr.tier
  if (next.horizFit !== curr.horizFit) return next.horizFit > curr.horizFit
  if (next.centered !== curr.centered) return next.centered > curr.centered
  return next.len > curr.len
}

function segmentHorizFit(
  a: Point,
  b: Point,
  label: string | undefined,
): number {
  if (Math.abs(a[1] - b[1]) > 0.5) return 0
  const span = Math.abs(b[0] - a[0])
  const need = wirePillRect([0, 0], label).w + 8
  return span >= need ? 2 : 1
}

function evalSegmentSamples(
  a: Point,
  b: Point,
  label: string | undefined,
  obstacles: readonly Rect[],
  groups: readonly PlannedPart[],
  placedPills: readonly Rect[],
  best: LabelCandidate | undefined,
): LabelCandidate | undefined {
  const len = distance(a, b)
  const horizFit = segmentHorizFit(a, b, label)
  let current = best
  for (const t of LABEL_T_SAMPLES) {
    const point = lerp(a, b, t)
    const tier = scoreLabelTier(
      point,
      label,
      obstacles,
      groups,
      placedPills,
    )
    const centered = Math.abs(t - 0.5) < 0.01 ? 1 : 0
    const cand: LabelCandidate = { point, tier, horizFit, centered, len }
    if (isBetterCandidate(cand, current)) current = cand
  }
  return current
}

function evalSegmentAt(
  points: readonly Point[],
  index: number,
  label: string | undefined,
  obstacles: readonly Rect[],
  groups: readonly PlannedPart[],
  placedPills: readonly Rect[],
  best: LabelCandidate | undefined,
): LabelCandidate | undefined {
  const a = points[index]
  const b = points[index + 1]
  if (!a || !b) return best
  return evalSegmentSamples(
    a,
    b,
    label,
    obstacles,
    groups,
    placedPills,
    best,
  )
}

/**
 * Picks the cleanest unobstructed segment point for a wire label,
 * preferring horizontal arms wide enough for the pill whose full bounding
 * box clears all parts, existing pills, and group borders.
 */
export function pickLabelPoint(
  points: readonly Point[],
  obstacles: readonly Rect[],
  label?: string,
  groups: readonly PlannedPart[] = [],
  placedPills: readonly Rect[] = [],
): Point | undefined {
  let best: LabelCandidate | undefined
  for (let i = 0; i < points.length - 1; i += 1) {
    best = evalSegmentAt(
      points,
      i,
      label,
      obstacles,
      groups,
      placedPills,
      best,
    )
  }
  return best?.point
}

function recordUsedSegments(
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

interface RoutingState {
  readonly usedSegments: Set<string>
  readonly placedSegments: (readonly [Point, Point])[]
  readonly placedPills: Rect[]
  readonly sideUsage: Map<string, number>
  readonly parallelMeta: ReadonlyMap<string, ParallelMeta>
}

interface ParallelMeta {
  readonly slot: number
  readonly canonicalForward: boolean
}

function unorderedPairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

function groupWiresByPair(
  wires: readonly ResolvedWire[],
): Map<string, ResolvedWire[]> {
  const byPair = new Map<string, ResolvedWire[]>()
  for (const w of wires) {
    if (w.from.nodeId === w.to.nodeId) continue
    const key = unorderedPairKey(w.from.nodeId, w.to.nodeId)
    const list = byPair.get(key) ?? []
    list.push(w)
    byPair.set(key, list)
  }
  return byPair
}

function recordPairParallelMeta(
  group: readonly ResolvedWire[],
  meta: Map<string, ParallelMeta>,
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

function buildParallelMeta(
  wires: readonly ResolvedWire[],
): Map<string, ParallelMeta> {
  const meta = new Map<string, ParallelMeta>()
  for (const group of groupWiresByPair(wires).values()) {
    recordPairParallelMeta(group, meta)
  }
  return meta
}

function bumpSideUsage(
  sideUsage: Map<string, number>,
  partId: string,
  side: Side,
): void {
  const key = `${partId}:${side}`
  sideUsage.set(key, (sideUsage.get(key) ?? 0) + 1)
}

function hasAncestor(
  nodeId: string,
  candidateId: string,
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  return ancestors.get(nodeId)?.has(candidateId) ?? false
}

function isAncestorOfEither(
  id: string,
  fromId: string,
  toId: string,
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  return (
    hasAncestor(fromId, id, ancestors) || hasAncestor(toId, id, ancestors)
  )
}

function isExcludedGroup(
  groupId: string,
  fromId: string,
  toId: string,
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  if (groupId === fromId || groupId === toId) return true
  return isAncestorOfEither(groupId, fromId, toId, ancestors)
}

function buildWireObstacles(
  fromId: string,
  toId: string,
  ctx: PlanWiresContext,
): { obstacles: Rect[]; nonAncGroups: Rect[] } {
  const obstacles: Rect[] = []
  const nonAncGroups: Rect[] = []
  for (const part of ctx.parts) {
    if (!isAncestorOfEither(part.scopedId, fromId, toId, ctx.ancestors)) {
      obstacles.push(part.rect)
    }
  }
  for (const group of ctx.groups) {
    if (!isExcludedGroup(group.scopedId, fromId, toId, ctx.ancestors)) {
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

function isLeafIsoTarget(part: PlannedPart): boolean {
  return part.shape !== 'plate'
}

function childLabelZone(part: PlannedPart): Rect {
  return {
    x: part.rect.x + part.rect.w * 0.1,
    y: part.rect.y + part.rect.h * 0.25,
    w: part.rect.w * 0.75,
    h: part.rect.h * 0.65,
  }
}

function sharesPlaneZ(
  part: PlannedPart,
  a: PlannedPart,
  b: PlannedPart,
): boolean {
  const pz = part.z ?? 0
  return pz === (a.z ?? 0) || pz === (b.z ?? 0)
}

function isSiblingChildOnPlanes(
  part: PlannedPart,
  a: PlannedPart,
  b: PlannedPart,
): boolean {
  if (part === a || part === b || part.shape === 'plate') return false
  return sharesPlaneZ(part, a, b)
}

function hitsNestedChildLabel(
  ptPx: Point,
  a: PlannedPart,
  b: PlannedPart,
  parts: readonly PlannedPart[],
): boolean {
  for (const part of parts) {
    if (
      isSiblingChildOnPlanes(part, a, b) &&
      pointInRect(ptPx, childLabelZone(part), 2)
    ) {
      return true
    }
  }
  return false
}

function pickClearRiserPoint(
  region: Rect,
  a: PlannedPart,
  b: PlannedPart,
  parts: readonly PlannedPart[],
): Point {
  for (const [fx, fy] of RISER_OFFSETS) {
    const cand: Point = [region.x + region.w * fx, region.y + region.h * fy]
    if (!hitsNestedChildLabel(cand, a, b, parts)) {
      return [cand[0] / UNIT, cand[1] / UNIT]
    }
  }
  return [
    (region.x + region.w * 0.78) / UNIT,
    (region.y + region.h * 0.25) / UNIT,
  ]
}

function overlapRect(a: Rect, b: Rect): Rect | undefined {
  const x0 = Math.max(a.x, b.x)
  const y0 = Math.max(a.y, b.y)
  const x1 = Math.min(a.x + a.w, b.x + b.w)
  const y1 = Math.min(a.y + a.h, b.y + b.h)
  return x1 > x0 && y1 > y0
    ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
    : undefined
}

function defaultRiserAt(
  a: PlannedPart,
  b: PlannedPart,
  parts: readonly PlannedPart[] = [],
): Point {
  if (isLeafIsoTarget(b)) {
    return [
      (b.rect.x + b.rect.w * 0.78) / UNIT,
      (b.rect.y + b.rect.h * 0.25) / UNIT,
    ]
  }
  if (isLeafIsoTarget(a)) {
    return [
      (a.rect.x + a.rect.w * 0.78) / UNIT,
      (a.rect.y + a.rect.h * 0.25) / UNIT,
    ]
  }
  const region = overlapRect(a.rect, b.rect) ?? a.rect
  return pickClearRiserPoint(region, a, b, parts)
}

function riserEnd(
  part: PlannedPart,
  upper: PlannedPart,
  at: Point,
  origin: Point,
): Point {
  const z = part.z ?? 0
  const drop = part === upper && part.drop ? SLAB_DROP : 0
  return isoPoint(at, z - drop, origin)
}

function findEnclosingPlate(
  anc: ReadonlySet<string>,
  partMap: ReadonlyMap<string, PlannedPart>,
): string | undefined {
  for (const id of anc) {
    if (partMap.get(id)?.shape === 'plate') return id
  }
  return undefined
}

function resolveRiserUnder(
  upper: PlannedPart,
  ctx: PlanWiresContext,
): string {
  if (upper.shape === 'plate') return upper.scopedId
  const anc = ctx.ancestors.get(upper.scopedId)
  return (anc && findEnclosingPlate(anc, ctx.partMap)) ?? upper.scopedId
}

function pickUpperPart(a: PlannedPart, b: PlannedPart): PlannedPart {
  return (a.z ?? 0) >= (b.z ?? 0) ? a : b
}

function isIsoStoreCylinder(part: PlannedPart): boolean {
  return part.shape === 'store' && Boolean(part.plane)
}

function isoStoreCapTarget(
  store: PlannedPart,
  origin: Point,
): { readonly at: Point; readonly capPt: Point } {
  const z = store.z ?? 0
  const project = (u: number, v: number): Point =>
    isoPoint([u / UNIT, v / UNIT], z, origin)
  const metrics = computeIsoCylinderMetrics(
    store.rect,
    store.label,
    project,
  )
  const dx = metrics.rx * 0.25
  const capPt: Point = [metrics.cx + dx, metrics.topY - metrics.ry * 0.15]
  const cx0 = store.rect.x + store.rect.w / 2
  const cy0 = store.rect.y + store.rect.h / 2
  const shift = dx / (2 * COS)
  return {
    at: [(cx0 + shift) / UNIT, (cy0 - shift) / UNIT],
    capPt,
  }
}

function resolveIsoStoreRiser(
  fromPart: PlannedPart,
  toPart: PlannedPart,
  upper: PlannedPart,
  origin: Point,
): readonly [Point, Point] | undefined {
  if (isIsoStoreCylinder(toPart)) {
    const { at, capPt } = isoStoreCapTarget(toPart, origin)
    return [riserEnd(fromPart, upper, at, origin), capPt]
  }
  if (isIsoStoreCylinder(fromPart)) {
    const { at, capPt } = isoStoreCapTarget(fromPart, origin)
    return [capPt, riserEnd(toPart, upper, at, origin)]
  }
  return undefined
}

function resolveRiserEndpoints(
  wire: ResolvedWire,
  fromPart: PlannedPart,
  toPart: PlannedPart,
  origin: Point,
  parts: readonly PlannedPart[],
): readonly [Point, Point] {
  const upper = pickUpperPart(fromPart, toPart)
  const storeEnds = wire.at
    ? undefined
    : resolveIsoStoreRiser(fromPart, toPart, upper, origin)
  if (storeEnds) return storeEnds
  const at = wire.at ?? defaultRiserAt(fromPart, toPart, parts)
  return [
    riserEnd(fromPart, upper, at, origin),
    riserEnd(toPart, upper, at, origin),
  ]
}

/**
 * Plans an isometric vertical riser dropping between two elevated plates or
 * nested parts, automatically targeting the lifted top elliptical cap of 3D
 * `store` cylinders and avoiding child label centers.
 */
export function planRiser(
  wire: ResolvedWire,
  fromPart: PlannedPart,
  toPart: PlannedPart,
  origin: Point,
  underId?: string,
  parts: readonly PlannedPart[] = [],
): PlannedWire {
  const upper = pickUpperPart(fromPart, toPart)
  const [start, end] = resolveRiserEndpoints(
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
  return attachWireOptionals(base, wire, lerp(start, end, 0.5))
}

function attachWireOptionals(
  base: PlannedWire,
  wire: ResolvedWire,
  labelAt: Point | undefined,
): PlannedWire {
  const labelPos = wire.label ? labelAt : undefined
  return {
    ...base,
    ...optional('curve', wire.curve),
    ...optional('tone', wire.tone),
    ...optional('label', wire.label),
    ...optional('labelAt', labelPos),
    ...optional('layer', wire.layer),
    ...optional('span', wire.span),
  }
}

function projectIsoPoints(
  points: readonly Point[],
  z: number,
  origin: Point,
): Point[] {
  return points.map(([x, y]) => isoPoint([x / UNIT, y / UNIT], z, origin))
}

function shouldUseRiser(
  wire: ResolvedWire,
  fromPart: PlannedPart,
  toPart: PlannedPart,
  ends: ResolvedWireEnds | undefined,
): boolean {
  const sameZ = (fromPart.z ?? 0) === (toPart.z ?? 0)
  return !sameZ || Boolean(wire.at) || !ends
}

function planIsoWire(
  wire: ResolvedWire,
  fromPart: PlannedPart,
  toPart: PlannedPart,
  ends: ResolvedWireEnds | undefined,
  ctx: PlanWiresContext,
): PlannedWire {
  if (shouldUseRiser(wire, fromPart, toPart, ends) || !ends) {
    const underId = resolveRiserUnder(pickUpperPart(fromPart, toPart), ctx)
    return planRiser(wire, fromPart, toPart, ctx.origin, underId, ctx.parts)
  }
  return planSamePlaneIsoWire(wire, fromPart, ends, ctx.origin)
}

function planSamePlaneIsoWire(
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
  const screenPts = projectIsoPoints(localPts, fromPart.z ?? 0, origin)
  const base: PlannedWire = {
    id: wire.id,
    points: screenPts,
    d: roundedPath(screenPts),
    style: wire.style,
    arrow: wire.arrow,
    ends: [wire.from.nodeId, wire.to.nodeId],
    accent: wire.accent,
  }
  return attachWireOptionals(base, wire, pickLabelPoint(screenPts, []))
}

const SEQ_SELF_W = 1.8 * UNIT
const SEQ_SELF_H = 1.4 * UNIT

function planSequenceWire(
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
    return attachWireOptionals(base, wire, labelAt)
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
  return attachWireOptionals(base, wire, labelAt)
}

function planSelfLoopWire(
  wire: ResolvedWire,
  part: PlannedPart,
  obstacles: readonly Rect[],
  state: RoutingState,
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
  bumpSideUsage(state.sideUsage, part.scopedId, side)
  recordUsedSegments(loop.points, state.usedSegments, state.placedSegments)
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
  return attachWireOptionals(base, wire, loop.labelAt)
}

function planExplicitViaWire(
  wire: ResolvedWire,
  ends: ResolvedWireEnds,
  partRects: readonly Rect[],
  groups: readonly PlannedPart[],
  state: RoutingState,
): PlannedWire {
  const viaPx = wire.via?.map(toPx) ?? []
  const points = simplifyPolyline([ends.from.at, ...viaPx, ends.to.at])
  bumpSideUsage(state.sideUsage, wire.from.nodeId, ends.from.side)
  bumpSideUsage(state.sideUsage, wire.to.nodeId, ends.to.side)
  recordUsedSegments(points, state.usedSegments, state.placedSegments)
  const labelAt = pickLabelPoint(
    points,
    partRects,
    wire.label,
    groups,
    state.placedPills,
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
  return attachWireOptionals(base, wire, labelAt)
}

function finalizePlannedWire(
  wire: ResolvedWire,
  points: readonly Point[],
  d: string,
  labelAt: Point | undefined,
  startSide: Side,
  endSide: Side,
  state: RoutingState,
): PlannedWire {
  bumpSideUsage(state.sideUsage, wire.from.nodeId, startSide)
  bumpSideUsage(state.sideUsage, wire.to.nodeId, endSide)
  recordUsedSegments(points, state.usedSegments, state.placedSegments)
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
  return attachWireOptionals(base, wire, labelAt)
}

function buildRoutedMultiSideWire(
  wire: ResolvedWire,
  fromPart: PlannedPart,
  toPart: PlannedPart,
  ends: ResolvedWireEnds,
  obstacles: readonly Rect[],
  nonAncGroups: readonly Rect[],
  ctx: PlanWiresContext,
  partRects: readonly Rect[],
  state: RoutingState,
): PlannedWire {
  const pMeta = state.parallelMeta.get(wire.id) ?? {
    slot: 0,
    canonicalForward: true,
  }
  const pickLabel = (pts: readonly Point[]) =>
    pickLabelPoint(
      pts,
      partRects,
      wire.label,
      ctx.groups,
      state.placedPills,
    )
  const chosen = selectBestMultiSideRoute({
    wire,
    fromPart,
    toPart,
    defaultEnds: ends,
    obstacles,
    nonAncGroups,
    allGroups: ctx.groups.map((g) => g.rect),
    placedSegments: state.placedSegments,
    placedPills: state.placedPills,
    sideUsage: state.sideUsage,
    usedSegments: state.usedSegments,
    parallelSlot: pMeta.slot,
    pickLabel,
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
    return finalizePlannedWire(
      wire,
      smooth.points,
      smooth.d,
      smooth.labelAt,
      chosen.startSide,
      chosen.endSide,
      state,
    )
  }
  const labelAt = chosen.labelAt ?? pickLabel(chosen.points)
  return finalizePlannedWire(
    wire,
    chosen.points,
    roundedPath(chosen.points),
    labelAt,
    chosen.startSide,
    chosen.endSide,
    state,
  )
}

function buildPlanWire(
  wire: ResolvedWire,
  fromPart: PlannedPart,
  toPart: PlannedPart,
  ends: ResolvedWireEnds,
  ctx: PlanWiresContext,
  partRects: readonly Rect[],
  state: RoutingState,
): PlannedWire {
  const { obstacles, nonAncGroups } = buildWireObstacles(
    wire.from.nodeId,
    wire.to.nodeId,
    ctx,
  )
  if (wire.from.nodeId === wire.to.nodeId) {
    return planSelfLoopWire(wire, fromPart, obstacles, state)
  }
  if (wire.via?.length) {
    return planExplicitViaWire(wire, ends, partRects, ctx.groups, state)
  }
  return buildRoutedMultiSideWire(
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

function isIsoPair(
  ctx: PlanWiresContext,
  fromPart: PlannedPart,
  toPart: PlannedPart,
): boolean {
  return ctx.iso && Boolean(fromPart.plane ?? toPart.plane)
}

function planEndpointWire(
  wire: ResolvedWire,
  fromPart: PlannedPart,
  toPart: PlannedPart,
  ctx: PlanWiresContext,
  partRects: readonly Rect[],
  state: RoutingState,
): PlannedWire | undefined {
  const ends = ctx.wireEnds.get(wire.id)
  if (isIsoPair(ctx, fromPart, toPart)) {
    return planIsoWire(wire, fromPart, toPart, ends, ctx)
  }
  return ends
    ? buildPlanWire(wire, fromPart, toPart, ends, ctx, partRects, state)
    : undefined
}

function planSingleWire(
  wire: ResolvedWire,
  ctx: PlanWiresContext,
  partRects: readonly Rect[],
  state: RoutingState,
): PlannedWire | undefined {
  const seqRoute = ctx.sequenceWireRoutes?.get(wire.id)
  if (seqRoute) return planSequenceWire(wire, seqRoute)
  const fromPart = ctx.partMap.get(wire.from.nodeId)
  const toPart = ctx.partMap.get(wire.to.nodeId)
  if (!fromPart || !toPart) return undefined
  return planEndpointWire(wire, fromPart, toPart, ctx, partRects, state)
}

/**
 * Plans all wires in a Blueprint scene (multi-side obstacle-avoiding
 * orthogonal & smooth cubic Bézier in plan mode, direct horizontal/loop
 * messages in sequence mode, and risers / same-plane projected paths in
 * isometric mode).
 */
export function planWires(ctx: PlanWiresContext): PlannedWire[] {
  const state: RoutingState = {
    usedSegments: new Set(),
    placedSegments: [],
    placedPills: [],
    sideUsage: new Map(),
    parallelMeta: buildParallelMeta(ctx.wires),
  }
  const partRects = ctx.parts.map((part) => part.rect)
  const out: PlannedWire[] = []
  for (const wire of ctx.wires) {
    const planned = planSingleWire(wire, ctx, partRects, state)
    if (planned) out.push(planned)
  }
  return out
}

export type { EndpointPosition }
