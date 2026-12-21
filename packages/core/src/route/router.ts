/**
 * Obstacle-aware orthogonal wire router, fast unobstructed short-circuit,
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
  SLAB_DROP,
  UNIT,
  distance,
  formatPoint,
  isoPoint,
  lerp,
  optional,
  rectsOverlap,
  roundedPath,
  segmentIntersectsRect,
  sideNormal,
  simplifyPolyline,
  toPx,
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
  return dx * nx + dy * ny >= -0.01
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

function straightCandidate(
  start: Point,
  startSide: Side,
  end: Point,
  endSide: Side,
): Point[] | undefined {
  const aligned =
    Math.abs(start[0] - end[0]) < 0.01 || Math.abs(start[1] - end[1]) < 0.01
  if (!aligned) return undefined
  if (!exitAgrees(start, startSide, end)) return undefined
  if (!exitAgrees(end, endSide, start)) return undefined
  return [start, end]
}

function simpleElbow(
  start: Point,
  startSide: Side,
  end: Point,
  endSide: Side,
): Point[] {
  const [sx, sy] = start
  const [ex, ey] = end
  const mx = (sx + ex) / 2
  const my = (sy + ey) / 2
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

function validSimpleRoute(
  points: readonly Point[],
  startSide: Side,
  endSide: Side,
  obstacles: readonly Rect[],
): boolean {
  if (points.length < 2) return false
  if (!endsAgree(points, startSide, endSide)) return false
  return polylineClear(points, obstacles)
}

function tryFastRoute(
  start: Point,
  startSide: Side,
  end: Point,
  endSide: Side,
  obstacles: readonly Rect[],
): Point[] | undefined {
  const straight = straightCandidate(start, startSide, end, endSide)
  if (straight && polylineClear(straight, obstacles)) return straight
  const elbow = simpleElbow(start, startSide, end, endSide)
  return validSimpleRoute(elbow, startSide, endSide, obstacles)
    ? elbow
    : undefined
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
  return (
    astar ??
    simpleElbow(input.start, input.startSide, input.end, input.endSide)
  )
}

/**
 * Routes a single orthogonal wire between `start` and `end`, honoring
 * explicit `via` points verbatim, using an O(N) fast check when clear, and
 * falling back to obstacle-aware sparse channel A* when blocked.
 */
export function routeWire(input: RouteWireInput): Point[] {
  const { start, startSide, end, endSide, via } = input
  if (via && via.length > 0) {
    return simplifyPolyline([start, ...via, end])
  }
  const obstacles = input.obstacles ?? []
  const fast = tryFastRoute(start, startSide, end, endSide, obstacles)
  return fast ?? fallbackRoute(input, obstacles)
}

interface LabelCandidate {
  readonly point: Point
  readonly tier: number
  readonly centered: number
  readonly len: number
}

const LABEL_T_SAMPLES: readonly number[] = [
  0.5, 0.4, 0.6, 0.3, 0.7, 0.25, 0.75,
]

function pillRectAt(point: Point, label: string | undefined): Rect {
  const w = label ? Math.max(24, label.length * 6.5 + 12) : 24
  const h = 16
  return { x: point[0] - w / 2, y: point[1] - h / 2, w, h }
}

function inflateRect(rect: Rect, pad: number): Rect {
  return {
    x: rect.x - pad,
    y: rect.y - pad,
    w: rect.w + pad * 2,
    h: rect.h + pad * 2,
  }
}

function pillHitsParts(pill: Rect, obstacles: readonly Rect[]): boolean {
  for (const rect of obstacles) {
    if (rectsOverlap(pill, inflateRect(rect, 2), 0)) return true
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
): number {
  const pill = pillRectAt(point, label)
  if (pillHitsParts(pill, obstacles)) return 0
  return pillHitsGroups(pill, groups) ? 1 : 2
}

function isBetterCandidate(
  next: LabelCandidate,
  curr: LabelCandidate | undefined,
): boolean {
  if (!curr) return true
  if (next.tier !== curr.tier) return next.tier > curr.tier
  if (next.centered !== curr.centered) return next.centered > curr.centered
  return next.len > curr.len
}

function evalSegmentSamples(
  a: Point,
  b: Point,
  label: string | undefined,
  obstacles: readonly Rect[],
  groups: readonly PlannedPart[],
  best: LabelCandidate | undefined,
): LabelCandidate | undefined {
  const len = distance(a, b)
  let current = best
  for (const t of LABEL_T_SAMPLES) {
    const point = lerp(a, b, t)
    const tier = scoreLabelTier(point, label, obstacles, groups)
    const centered = Math.abs(t - 0.5) < 0.01 ? 1 : 0
    const cand: LabelCandidate = { point, tier, centered, len }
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
  best: LabelCandidate | undefined,
): LabelCandidate | undefined {
  const a = points[index]
  const b = points[index + 1]
  if (!a || !b) return best
  return evalSegmentSamples(a, b, label, obstacles, groups, best)
}

/**
 * Picks the cleanest unobstructed segment point for a wire label,
 * preferring segment midpoints whose full pill rectangle clears all parts
 * and group borders.
 */
export function pickLabelPoint(
  points: readonly Point[],
  obstacles: readonly Rect[],
  label?: string,
  groups: readonly PlannedPart[] = [],
): Point | undefined {
  if (points.length < 2) return undefined
  let best: LabelCandidate | undefined
  for (let i = 0; i < points.length - 1; i += 1) {
    best = evalSegmentAt(points, i, label, obstacles, groups, best)
  }
  return best?.point
}

function recordUsedSegments(
  points: readonly Point[],
  used: Set<string>,
): void {
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (a && b) used.add(segmentKey(a, b))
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
): Rect[] {
  const obs: Rect[] = []
  for (const part of ctx.parts) {
    if (!isAncestorOfEither(part.scopedId, fromId, toId, ctx.ancestors)) {
      obs.push(part.rect)
    }
  }
  for (const group of ctx.groups) {
    if (!isExcludedGroup(group.scopedId, fromId, toId, ctx.ancestors)) {
      obs.push(group.rect)
    }
  }
  return obs
}

function defaultRiserAt(a: PlannedPart, b: PlannedPart): Point {
  const x0 = Math.max(a.rect.x, b.rect.x)
  const y0 = Math.max(a.rect.y, b.rect.y)
  const x1 = Math.min(a.rect.x + a.rect.w, b.rect.x + b.rect.w)
  const y1 = Math.min(a.rect.y + a.rect.h, b.rect.y + b.rect.h)
  if (x1 > x0 && y1 > y0) {
    return [(x0 + x1) / (2 * UNIT), (y0 + y1) / (2 * UNIT)]
  }
  return [
    (a.rect.x + a.rect.w / 2) / UNIT,
    (a.rect.y + a.rect.h / 2) / UNIT,
  ]
}

function riserEnd(
  part: PlannedPart,
  upper: PlannedPart,
  at: Point,
  origin: Point,
): Point {
  const z = part.z ?? 0
  const drop = part === upper ? SLAB_DROP : 0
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

/**
 * Plans an isometric vertical riser dropping between two elevated plates.
 */
export function planRiser(
  wire: ResolvedWire,
  fromPart: PlannedPart,
  toPart: PlannedPart,
  origin: Point,
  underId?: string,
): PlannedWire {
  const at = wire.at ?? defaultRiserAt(fromPart, toPart)
  const upper = pickUpperPart(fromPart, toPart)
  const start = riserEnd(fromPart, upper, at, origin)
  const end = riserEnd(toPart, upper, at, origin)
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
    return planRiser(wire, fromPart, toPart, ctx.origin, underId)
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

function buildPlanWire(
  wire: ResolvedWire,
  ends: ResolvedWireEnds,
  obstacles: readonly Rect[],
  partRects: readonly Rect[],
  groups: readonly PlannedPart[],
  used: Set<string>,
): PlannedWire {
  const viaPx = wire.via?.map(toPx)
  const points = routeWire({
    start: ends.from.at,
    startSide: ends.from.side,
    end: ends.to.at,
    endSide: ends.to.side,
    via: viaPx,
    obstacles,
    usedSegments: used,
  })
  recordUsedSegments(points, used)
  const labelAt = pickLabelPoint(points, partRects, wire.label, groups)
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

function isIsoPair(
  ctx: PlanWiresContext,
  fromPart: PlannedPart,
  toPart: PlannedPart,
): boolean {
  return ctx.iso && Boolean(fromPart.plane ?? toPart.plane)
}

function planSingleWire(
  wire: ResolvedWire,
  ctx: PlanWiresContext,
  used: Set<string>,
): PlannedWire | undefined {
  const fromPart = ctx.partMap.get(wire.from.nodeId)
  const toPart = ctx.partMap.get(wire.to.nodeId)
  if (!fromPart || !toPart) return undefined
  const ends = ctx.wireEnds.get(wire.id)
  if (isIsoPair(ctx, fromPart, toPart)) {
    return planIsoWire(wire, fromPart, toPart, ends, ctx)
  }
  if (!ends) return undefined
  const obstacles = buildWireObstacles(
    wire.from.nodeId,
    wire.to.nodeId,
    ctx,
  )
  const partRects = ctx.parts.map((part) => part.rect)
  return buildPlanWire(wire, ends, obstacles, partRects, ctx.groups, used)
}

/**
 * Plans all wires in a Blueprint scene (orthogonal obstacle-avoiding in
 * plan mode, risers / same-plane projected paths in isometric mode).
 */
export function planWires(ctx: PlanWiresContext): PlannedWire[] {
  const used = new Set<string>()
  const out: PlannedWire[] = []
  for (const wire of ctx.wires) {
    const planned = planSingleWire(wire, ctx, used)
    if (planned) out.push(planned)
  }
  return out
}

export type { EndpointPosition }
