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
  UNIT,
  distance,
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
  return isoScreenRect(part.rect, part.z ?? 0, origin, part.drop ?? 0)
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

function computeClearDimCoord(
  a: Point,
  b: Point,
  vertical: boolean,
  offset: number,
  obstacles: readonly Rect[],
): number {
  const { spanLo, spanHi, ca, cb } = pointAxisPair(a, b, vertical)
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

/**
 * Plans an engineering dimension line with extension lines and centered
 * label anchor, automatically clearing any parts or groups spanning its
 * extent.
 */
export function planDim(
  dim: ResolvedDim,
  ctx: AttachmentContext,
): PlannedDim {
  const fromPt = resolveAttachmentPoint(dim.from, ctx)
  const toPt = resolveAttachmentPoint(dim.to, ctx)
  const vertical =
    Math.abs(toPt[0] - fromPt[0]) < Math.abs(toPt[1] - fromPt[1])
  const offset = dim.offset ?? 1
  const lineCoord = computeClearDimCoord(
    fromPt,
    toPt,
    vertical,
    offset,
    collectDimObstacles(ctx),
  )
  const [a, b] = dimLineEndpoints(fromPt, toPt, vertical, lineCoord)
  const base: PlannedDim = {
    key: dim.id,
    line: [a, b],
    extensions: [
      [fromPt, a],
      [toPt, b],
    ],
    labelAt: lerp(a, b, 0.5),
    vertical,
    accent: dim.accent,
  }
  return {
    ...base,
    ...optional('tone', dim.tone),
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

function resolveDirectionalNote(
  note: ResolvedNote,
  ctx: AttachmentContext,
): { target: Point; anchor: Point } {
  const rect = noteTargetRect(note.to, ctx)
  const distPx = (note.dist ?? 2) * UNIT
  const side =
    note.side ?? pickBestNoteSide(rect, distPx, note.text, ctx.obstacles)
  const rawTarget = sideAnchorOnRect(rect, side)
  const cardinal = asCardinalSide(side)
  const ports = noteTargetPorts(note.to, ctx)
  const target =
    cardinal && ports.length > 0
      ? dodgePortPins(rawTarget, rect, cardinal, ports)
      : rawTarget
  const [vx, vy] = NOTE_VECTORS[side]
  return {
    target,
    anchor: [target[0] + vx * distPx, target[1] + vy * distPx],
  }
}

/**
 * Plans an annotation callout note with explicit or least-crowded
 * directional placement.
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
    ...optional('tone', mark.tone),
    ...optional('to', to),
    ...optional('layer', mark.layer),
  }
}
