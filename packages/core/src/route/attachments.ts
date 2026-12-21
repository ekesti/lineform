/**
 * Semantic attachment planners for engineering dimensions (`planDim`),
 * directional callout notes (`planNote`), and geometric construction marks
 * (`planMark`).
 */

import type {
  EndpointRef,
  NoteSide,
  PlannedDim,
  PlannedMark,
  PlannedMarkTick,
  PlannedNote,
  PlannedPart,
  PlannedPort,
  Point,
  Rect,
  ResolvedDim,
  ResolvedMark,
  ResolvedNote,
  Side,
} from '#src/ir/index.ts'

import {
  ISO_STORE_LIFT,
  UNIT,
  distance,
  isoPoint,
  isoScreenRect,
  lerp,
  nearestOnRect,
  optional,
  rectCenter,
  rectsOverlap,
  sidePoint,
  toPx,
} from './geom.ts'

/**
 * Shared lookup context for resolving semantic attachments.
 */
export interface AttachmentContext {
  readonly partMap: ReadonlyMap<string, PlannedPart>
  readonly obstacles: readonly Rect[]
  readonly groups?: readonly Rect[]
  readonly origin: Point
}

const DIAG = Math.SQRT1_2

const NOTE_VECTORS: Record<NoteSide, Point> = {
  n: [0, -1],
  ne: [DIAG, -DIAG],
  e: [1, 0],
  se: [DIAG, DIAG],
  s: [0, 1],
  sw: [-DIAG, DIAG],
  w: [-1, 0],
  nw: [-DIAG, -DIAG],
}

const NOTE_SIDE_ORDER: readonly NoteSide[] = [
  'ne',
  'e',
  'se',
  'n',
  's',
  'nw',
  'w',
  'sw',
]

function isPoint(value: EndpointRef | Point): value is Point {
  return Array.isArray(value)
}

/**
 * Computes the screen-space bounding rectangle of a planned part
 * (projecting isometric plates into screen space).
 */
export function partScreenRect(part: PlannedPart, origin: Point): Rect {
  if (!part.plane) return part.rect
  const liftPx = part.shape === 'store' ? ISO_STORE_LIFT * UNIT : 0
  return isoScreenRect(
    part.rect,
    part.z ?? 0,
    origin,
    part.drop ?? 0,
    liftPx,
  )
}

function resolveRefOnPart(
  ref: EndpointRef,
  part: PlannedPart,
  origin: Point,
): Point {
  const rect = partScreenRect(part, origin)
  if (ref.portId) {
    const port = part.ports.find((p) => p.id === ref.portId)
    if (port) return port.at
  }
  if (ref.side) {
    return sidePoint(rect, ref.side, ref.along ?? 0.5)
  }
  return rectCenter(rect)
}

/**
 * Resolves a semantic endpoint reference or raw grid point to SVG pixel
 * coordinates.
 */
export function resolveAttachmentPoint(
  target: EndpointRef | Point,
  ctx: AttachmentContext,
): Point {
  if (isPoint(target)) return toPx(target)
  const part = ctx.partMap.get(target.nodeId)
  if (!part) return [0, 0]
  return resolveRefOnPart(target, part, ctx.origin)
}

function collectDimObstacles(ctx: AttachmentContext): Rect[] {
  if (ctx.groups) return [...ctx.obstacles, ...ctx.groups]
  const out = [...ctx.obstacles]
  for (const part of ctx.partMap.values()) {
    if (part.isGroup) out.push(partScreenRect(part, ctx.origin))
  }
  return out
}

function rectOverlapsSpan(
  rect: Rect,
  lo: number,
  hi: number,
  vertical: boolean,
): boolean {
  const start = vertical ? rect.y : rect.x
  const end = start + (vertical ? rect.h : rect.w)
  return start < hi - 0.5 && end > lo + 0.5
}

interface EdgeBounds {
  minEdge?: number
  maxEdge?: number
}

function rectPerpEdges(
  rect: Rect,
  vertical: boolean,
): readonly [number, number] {
  const start = vertical ? rect.x : rect.y
  return [start, start + (vertical ? rect.w : rect.h)]
}

function mergeEdgeBounds(
  bounds: EdgeBounds,
  edgeMin: number,
  edgeMax: number,
): void {
  bounds.minEdge =
    bounds.minEdge === undefined
      ? edgeMin
      : Math.min(bounds.minEdge, edgeMin)
  bounds.maxEdge =
    bounds.maxEdge === undefined
      ? edgeMax
      : Math.max(bounds.maxEdge, edgeMax)
}

function spanObstacleBounds(
  obstacles: readonly Rect[],
  lo: number,
  hi: number,
  vertical: boolean,
): EdgeBounds {
  const bounds: EdgeBounds = {}
  for (const rect of obstacles) {
    if (!rectOverlapsSpan(rect, lo, hi, vertical)) continue
    const [edgeMin, edgeMax] = rectPerpEdges(rect, vertical)
    mergeEdgeBounds(bounds, edgeMin, edgeMax)
  }
  return bounds
}

function pointAxisPair(
  a: Point,
  b: Point,
  vertical: boolean,
): {
  readonly spanLo: number
  readonly spanHi: number
  readonly ca: number
  readonly cb: number
} {
  const sa = vertical ? a[1] : a[0]
  const sb = vertical ? b[1] : b[0]
  return {
    spanLo: Math.min(sa, sb),
    spanHi: Math.max(sa, sb),
    ca: vertical ? a[0] : a[1],
    cb: vertical ? b[0] : b[1],
  }
}

function offsetClearCoord(
  ca: number,
  cb: number,
  offset: number,
  edges: EdgeBounds,
): number {
  if (offset >= 0) {
    const base = Math.max(ca, cb)
    const clear = Math.max(base, edges.maxEdge ?? base)
    return clear + Math.max(offset, 1) * UNIT
  }
  const base = Math.min(ca, cb)
  const clear = Math.min(base, edges.minEdge ?? base)
  return clear + offset * UNIT
}

function isCoordOnlyDim(dim: ResolvedDim): boolean {
  return isPoint(dim.from) && isPoint(dim.to)
}

function explicitPointDimCoord(
  dim: ResolvedDim,
  ca: number,
  cb: number,
): number | undefined {
  if (dim.offset === 0) return (ca + cb) / 2
  if (dim.offset === undefined || !isCoordOnlyDim(dim)) return undefined
  const base = dim.offset > 0 ? Math.max(ca, cb) : Math.min(ca, cb)
  return base + dim.offset * UNIT
}

function computeClearDimCoord(
  dim: ResolvedDim,
  a: Point,
  b: Point,
  vertical: boolean,
  obstacles: readonly Rect[],
): number {
  const { spanLo, spanHi, ca, cb } = pointAxisPair(a, b, vertical)
  const exact = explicitPointDimCoord(dim, ca, cb)
  if (exact !== undefined) return exact
  const offset = dim.offset ?? 1
  const edges = spanObstacleBounds(obstacles, spanLo, spanHi, vertical)
  return offsetClearCoord(ca, cb, offset, edges)
}

function dimLineEndpoints(
  a: Point,
  b: Point,
  vertical: boolean,
  lineCoord: number,
): readonly [Point, Point] {
  if (vertical) {
    return [
      [lineCoord, a[1]],
      [lineCoord, b[1]],
    ]
  }
  return [
    [a[0], lineCoord],
    [b[0], lineCoord],
  ]
}

const EXT_CLEAR_PX = 6
const EXT_BADGE_TOP_PAD = 14

function expandedPartRect(part: PlannedPart, origin: Point): Rect {
  const r = partScreenRect(part, origin)
  const topPad = part.badge ? EXT_BADGE_TOP_PAD : EXT_CLEAR_PX
  return {
    x: r.x - EXT_CLEAR_PX,
    y: r.y - topPad,
    w: r.w + EXT_CLEAR_PX * 2,
    h: r.h + topPad + EXT_CLEAR_PX,
  }
}

function collectExtensionObstacles(
  target: EndpointRef | Point,
  ctx: AttachmentContext,
): Rect[] {
  const skipId = isPoint(target) ? undefined : target.nodeId
  const out: Rect[] = []
  for (const part of ctx.partMap.values()) {
    if (part.isGroup || part.scopedId === skipId) continue
    out.push(expandedPartRect(part, ctx.origin))
  }
  return out
}

function rectAxisSpan(
  box: Rect,
  vertical: boolean,
): readonly [number, number] {
  const start = vertical ? box.y : box.x
  return [start, start + (vertical ? box.h : box.w)]
}

function axisIntersectsBox(
  lineCoord: number,
  lo: number,
  hi: number,
  box: Rect,
  extVertical: boolean,
): boolean {
  const [perpLo, perpHi] = rectAxisSpan(box, !extVertical)
  if (lineCoord <= perpLo || lineCoord >= perpHi) return false
  const [spanLo, spanHi] = rectAxisSpan(box, extVertical)
  return spanHi > lo + 0.5 && spanLo < hi - 0.5
}

function advanceTrimCoord(
  curr: number,
  end: number,
  box: Rect,
  extVertical: boolean,
): number {
  const [spanLo, spanHi] = rectAxisSpan(box, extVertical)
  return end > curr
    ? Math.min(end, Math.max(curr, spanHi))
    : Math.max(end, Math.min(curr, spanLo))
}

function computeTrimmedCoord(
  fixedCoord: number,
  startCoord: number,
  endCoord: number,
  extVertical: boolean,
  boxes: readonly Rect[],
): number {
  const lo = Math.min(startCoord, endCoord)
  const hi = Math.max(startCoord, endCoord)
  let trimmed = startCoord
  for (const box of boxes) {
    if (axisIntersectsBox(fixedCoord, lo, hi, box, extVertical)) {
      trimmed = advanceTrimCoord(trimmed, endCoord, box, extVertical)
    }
  }
  return trimmed
}

function trimDimExtension(
  anchor: Point,
  dimEnd: Point,
  target: EndpointRef | Point,
  dimVertical: boolean,
  ctx: AttachmentContext,
): readonly [Point, Point] {
  const extVertical = !dimVertical
  const fixedCoord = extVertical ? anchor[0] : anchor[1]
  const startCoord = extVertical ? anchor[1] : anchor[0]
  const endCoord = extVertical ? dimEnd[1] : dimEnd[0]
  const trimmed = computeTrimmedCoord(
    fixedCoord,
    startCoord,
    endCoord,
    extVertical,
    collectExtensionObstacles(target, ctx),
  )
  const startPt: Point = extVertical
    ? [anchor[0], trimmed]
    : [trimmed, anchor[1]]
  return [startPt, dimEnd]
}

/**
 * Plans an engineering dimension line with extension lines and centered
 * label anchor, automatically clearing any parts or groups spanning its
 * extent and trimming extension lines past intervening obstacles.
 */
export function planDim(
  dim: ResolvedDim,
  ctx: AttachmentContext,
): PlannedDim {
  const fromPt = resolveAttachmentPoint(dim.from, ctx)
  const toPt = resolveAttachmentPoint(dim.to, ctx)
  const vertical =
    Math.abs(toPt[0] - fromPt[0]) < Math.abs(toPt[1] - fromPt[1])
  const lineCoord = computeClearDimCoord(
    dim,
    fromPt,
    toPt,
    vertical,
    collectDimObstacles(ctx),
  )
  const [a, b] = dimLineEndpoints(fromPt, toPt, vertical, lineCoord)
  const base: PlannedDim = {
    key: dim.id,
    line: [a, b],
    extensions: [
      trimDimExtension(fromPt, a, dim.from, vertical, ctx),
      trimDimExtension(toPt, b, dim.to, vertical, ctx),
    ],
    labelAt: lerp(a, b, 0.5),
    vertical,
    accent: dim.accent,
  }
  return {
    ...base,
    ...optional('color', dim.color),
    ...(dim.label ? { label: dim.label } : {}),
    ...(dim.layer ? { layer: dim.layer } : {}),
  }
}

function sideAnchorOnRect(rect: Rect, side: NoteSide): Point {
  const cx = rect.x + rect.w / 2
  const cy = rect.y + rect.h / 2
  const rx = rect.x + rect.w
  const by = rect.y + rect.h
  const table: Record<NoteSide, Point> = {
    n: [cx, rect.y],
    ne: [rx, rect.y],
    e: [rx, cy],
    se: [rx, by],
    s: [cx, by],
    sw: [rect.x, by],
    w: [rect.x, cy],
    nw: [rect.x, rect.y],
  }
  return table[side]
}

function noteAnchorBox(anchor: Point, text: string, flip: boolean): Rect {
  const w = Math.max(40, text.length * 7 + 16)
  const h = 20
  const x = flip ? anchor[0] - w : anchor[0]
  return { x, y: anchor[1] - h / 2, w, h }
}

function scoreNoteCandidate(
  anchor: Point,
  target: Point,
  text: string,
  obstacles: readonly Rect[],
): number {
  const flip = target[0] > anchor[0]
  const box = noteAnchorBox(anchor, text, flip)
  let overlaps = 0
  let minClear = 400
  for (const obs of obstacles) {
    if (rectsOverlap(box, obs, -2)) overlaps += 1
    const dist = distance(anchor, rectCenter(obs))
    minClear = Math.min(minClear, dist)
  }
  return overlaps * 10_000 - minClear
}

function pickBestNoteSide(
  rect: Rect,
  distPx: number,
  text: string,
  obstacles: readonly Rect[],
): NoteSide {
  let bestSide: NoteSide = 'ne'
  let bestScore = Infinity
  for (const side of NOTE_SIDE_ORDER) {
    const target = sideAnchorOnRect(rect, side)
    const [vx, vy] = NOTE_VECTORS[side]
    const anchor: Point = [target[0] + vx * distPx, target[1] + vy * distPx]
    const score = scoreNoteCandidate(anchor, target, text, obstacles)
    if (score < bestScore) {
      bestScore = score
      bestSide = side
    }
  }
  return bestSide
}

function noteTargetRect(
  to: EndpointRef | Point,
  ctx: AttachmentContext,
): Rect {
  if (isPoint(to)) {
    const [x, y] = toPx(to)
    return { x, y, w: 0, h: 0 }
  }
  const part = ctx.partMap.get(to.nodeId)
  if (!part) return { x: 0, y: 0, w: 0, h: 0 }
  return partScreenRect(part, ctx.origin)
}

function resolveExplicitNoteTarget(
  to: EndpointRef | Point,
  anchor: Point,
  ctx: AttachmentContext,
): Point {
  if (isPoint(to)) return toPx(to)
  const part = ctx.partMap.get(to.nodeId)
  if (!part) return anchor
  if (to.portId || to.side) {
    return resolveRefOnPart(to, part, ctx.origin)
  }
  return nearestOnRect(partScreenRect(part, ctx.origin), anchor)
}

const PORT_DODGE_ALONGS: readonly number[] = [0.78, 0.22, 0.85, 0.15]
const PORT_COLLISION_PX = 10

function isNearAnyPort(pt: Point, ports: readonly PlannedPort[]): boolean {
  for (const port of ports) {
    if (distance(pt, port.at) < PORT_COLLISION_PX) return true
  }
  return false
}

function asCardinalSide(side: NoteSide): Side | undefined {
  if (side === 'n' || side === 's' || side === 'e' || side === 'w') {
    return side
  }
  return undefined
}

function dodgePortPins(
  target: Point,
  rect: Rect,
  side: Side,
  ports: readonly PlannedPort[],
): Point {
  if (!isNearAnyPort(target, ports)) return target
  for (const along of PORT_DODGE_ALONGS) {
    const candidate = sidePoint(rect, side, along)
    if (!isNearAnyPort(candidate, ports)) return candidate
  }
  return target
}

function noteTargetPorts(
  to: EndpointRef | Point,
  ctx: AttachmentContext,
): readonly PlannedPort[] {
  if (isPoint(to) || to.portId) return []
  return ctx.partMap.get(to.nodeId)?.ports ?? []
}

function isoDiamondAnchor(
  part: PlannedPart,
  side: NoteSide,
  origin: Point,
): Point {
  const lift = part.shape === 'store' ? ISO_STORE_LIFT : 0
  const z = (part.z ?? 0) + lift
  const x0 = part.rect.x / UNIT
  const y0 = part.rect.y / UNIT
  const x1 = (part.rect.x + part.rect.w) / UNIT
  const y1 = (part.rect.y + part.rect.h) / UNIT
  const pN = isoPoint([x0, y0], z, origin)
  const pE = isoPoint([x1, y0], z, origin)
  const pW = isoPoint([x0, y1], z, origin)
  const pS = isoPoint([x1, y1], z, origin)
  const table: Record<NoteSide, Point> = {
    n: pN,
    e: pE,
    s: pS,
    w: pW,
    ne: lerp(pN, pE, 0.5),
    se: lerp(pE, pS, 0.5),
    sw: lerp(pW, pS, 0.5),
    nw: lerp(pN, pW, 0.5),
  }
  return table[side]
}

function resolveNoteTargetPart(
  to: EndpointRef | Point,
  ctx: AttachmentContext,
): PlannedPart | undefined {
  return isPoint(to) ? undefined : ctx.partMap.get(to.nodeId)
}

function resolveDirectionalTarget(
  note: ResolvedNote,
  rect: Rect,
  side: NoteSide,
  ctx: AttachmentContext,
): Point {
  const part = resolveNoteTargetPart(note.to, ctx)
  if (part?.plane) return isoDiamondAnchor(part, side, ctx.origin)
  const rawTarget = sideAnchorOnRect(rect, side)
  const cardinal = asCardinalSide(side)
  const ports = noteTargetPorts(note.to, ctx)
  return cardinal && ports.length > 0
    ? dodgePortPins(rawTarget, rect, cardinal, ports)
    : rawTarget
}

function resolveDirectionalNote(
  note: ResolvedNote,
  ctx: AttachmentContext,
): { target: Point; anchor: Point } {
  const rect = noteTargetRect(note.to, ctx)
  const distPx = (note.dist ?? 2) * UNIT
  const side =
    note.side ?? pickBestNoteSide(rect, distPx, note.text, ctx.obstacles)
  const target = resolveDirectionalTarget(note, rect, side, ctx)
  const [vx, vy] = NOTE_VECTORS[side]
  return {
    target,
    anchor: [target[0] + vx * distPx, target[1] + vy * distPx],
  }
}

/**
 * Plans an annotation callout note with explicit, isometric diamond-edge,
 * or least-crowded directional placement.
 */
export function planNote(
  note: ResolvedNote,
  ctx: AttachmentContext,
): PlannedNote {
  const pos = note.at
    ? {
        anchor: toPx(note.at),
        target: resolveExplicitNoteTarget(note.to, toPx(note.at), ctx),
      }
    : resolveDirectionalNote(note, ctx)
  const part = isPoint(note.to) ? undefined : note.to.nodeId
  return {
    key: note.id,
    target: pos.target,
    anchor: pos.anchor,
    text: note.text,
    flip: pos.target[0] > pos.anchor[0],
    ...optional('n', note.n),
    ...optional('part', part),
    ...optional('layer', note.layer),
  }
}

function isIsoSideNote(
  note: ResolvedNote,
  side: 'e' | 'w',
  ctx: AttachmentContext,
): boolean {
  if (note.at || note.side !== side) return false
  return Boolean(resolveNoteTargetPart(note.to, ctx)?.plane)
}

function railBound(a: number, b: number, side: 'e' | 'w'): number {
  return side === 'e' ? Math.max(a, b) : Math.min(a, b)
}

function obstacleRailEdge(obs: Rect, side: 'e' | 'w'): number {
  return side === 'e' ? obs.x + obs.w + 1.5 * UNIT : obs.x - 1.5 * UNIT
}

function maxNoteRailX(
  indices: readonly number[],
  planned: readonly PlannedNote[],
  side: 'e' | 'w',
): number {
  let railX = side === 'e' ? -Infinity : Infinity
  for (const idx of indices) {
    const item = planned[idx]
    if (item) railX = railBound(railX, item.anchor[0], side)
  }
  return railX
}

function computeIsoRailX(
  indices: readonly number[],
  planned: readonly PlannedNote[],
  side: 'e' | 'w',
  obstacles: readonly Rect[],
): number {
  let railX = maxNoteRailX(indices, planned, side)
  for (const obs of obstacles) {
    railX = railBound(railX, obstacleRailEdge(obs, side), side)
  }
  return railX
}

function alignIsoRail(
  indices: readonly number[],
  planned: PlannedNote[],
  side: 'e' | 'w',
  ctx: AttachmentContext,
): void {
  if (indices.length < 2) return
  const railX = computeIsoRailX(indices, planned, side, ctx.obstacles)
  for (const idx of indices) {
    const item = planned[idx]
    if (item) {
      planned[idx] = {
        ...item,
        anchor: [railX, item.anchor[1]],
        flip: item.target[0] > railX,
      }
    }
  }
}

/**
 * Plans all annotation notes for a scene, aligning multiple sibling
 * isometric notes on `'e'` or `'w'` onto a single crisp vertical callout
 * rail.
 */
export function planNotes(
  notes: readonly ResolvedNote[],
  ctx: AttachmentContext,
): PlannedNote[] {
  const planned = notes.map((n) => planNote(n, ctx))
  const eastIdx: number[] = []
  const westIdx: number[] = []
  for (let i = 0; i < notes.length; i += 1) {
    const note = notes[i]
    if (!note) continue
    if (isIsoSideNote(note, 'e', ctx)) eastIdx.push(i)
    if (isIsoSideNote(note, 'w', ctx)) westIdx.push(i)
  }
  alignIsoRail(eastIdx, planned, 'e', ctx)
  alignIsoRail(westIdx, planned, 'w', ctx)
  return planned
}

function buildAxisTicks(
  at: Point,
  to: Point | undefined,
  count: number,
  labels: readonly string[],
): PlannedMarkTick[] {
  if (!to || count <= 0) return []
  const out: PlannedMarkTick[] = []
  for (let step = 0; step <= count; step += 1) {
    const label = labels[step]
    const tick: PlannedMarkTick = { at: lerp(at, to, step / count) }
    out.push(label ? { ...tick, label } : tick)
  }
  return out
}

function markTickCount(
  mark: ResolvedMark,
  labels: readonly string[],
): number {
  if (mark.ticks !== undefined) return mark.ticks
  return labels.length > 1 ? labels.length - 1 : 0
}

/**
 * Plans a geometric construction mark (`orbit`, `target`, `cross`, or
 * `axis`) anchored to part centers, side refs, or raw grid points.
 */
export function planMark(
  mark: ResolvedMark,
  ctx: AttachmentContext,
): PlannedMark {
  const at = resolveAttachmentPoint(mark.at, ctx)
  const to = mark.to ? resolveAttachmentPoint(mark.to, ctx) : undefined
  const labels = mark.labels ?? []
  const tickCount = markTickCount(mark, labels)
  return {
    key: mark.id,
    kind: mark.kind,
    at,
    r: (mark.r ?? 1) * UNIT,
    ticks: buildAxisTicks(at, to, tickCount, labels),
    accent: mark.accent,
    ...optional('color', mark.color),
    ...optional('to', to),
    ...optional('layer', mark.layer),
  }
}
