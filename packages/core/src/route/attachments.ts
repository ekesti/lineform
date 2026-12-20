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
  Point,
  Rect,
  ResolvedDim,
  ResolvedMark,
  ResolvedNote,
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

function dimLineEndpoints(
  a: Point,
  b: Point,
  vertical: boolean,
  shift: number,
): readonly [Point, Point] {
  if (vertical) {
    return [
      [a[0] + shift, a[1]],
      [a[0] + shift, b[1]],
    ]
  }
  return [
    [a[0], a[1] + shift],
    [b[0], a[1] + shift],
  ]
}

/**
 * Plans an engineering dimension line with extension lines and centered
 * label anchor.
 */
export function planDim(
  dim: ResolvedDim,
  ctx: AttachmentContext,
): PlannedDim {
  const fromPt = resolveAttachmentPoint(dim.from, ctx)
  const toPt = resolveAttachmentPoint(dim.to, ctx)
  const vertical =
    Math.abs(toPt[0] - fromPt[0]) < Math.abs(toPt[1] - fromPt[1])
  const shift = (dim.offset ?? 1) * UNIT
  const [a, b] = dimLineEndpoints(fromPt, toPt, vertical, shift)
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

function resolveDirectionalNote(
  note: ResolvedNote,
  ctx: AttachmentContext,
): { target: Point; anchor: Point } {
  const rect = noteTargetRect(note.to, ctx)
  const distPx = (note.dist ?? 2) * UNIT
  const side =
    note.side ?? pickBestNoteSide(rect, distPx, note.text, ctx.obstacles)
  const target = sideAnchorOnRect(rect, side)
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
    ...optional('to', to),
    ...optional('layer', mark.layer),
  }
}
