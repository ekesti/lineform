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
} from '#src/ir'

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
} from './geom'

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

function is_point(value: EndpointRef | Point): value is Point {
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

function resolve_ref_on_part(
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
  if (is_point(target)) return toPx(target)
  const part = ctx.partMap.get(target.nodeId)
  if (!part) return [0, 0]
  return resolve_ref_on_part(target, part, ctx.origin)
}

function collect_dim_obstacles(ctx: AttachmentContext): Rect[] {
  if (ctx.groups) return [...ctx.obstacles, ...ctx.groups]
  const out = [...ctx.obstacles]
  for (const part of ctx.partMap.values()) {
    if (part.isGroup) out.push(partScreenRect(part, ctx.origin))
  }
  return out
}

function rect_overlaps_span(
  rect: Rect,
  lo: number,
  hi: number,
  vertical: boolean,
): boolean {
  const start = vertical ? rect.y : rect.x
  const end = start + (vertical ? rect.h : rect.w)
  return start < hi - 0.5 && end > lo + 0.5
}

interface _EdgeBounds {
  minEdge?: number
  maxEdge?: number
}

function rect_perp_edges(
  rect: Rect,
  vertical: boolean,
): readonly [number, number] {
  const start = vertical ? rect.x : rect.y
  return [start, start + (vertical ? rect.w : rect.h)]
}

function merge_edge_bounds(
  bounds: _EdgeBounds,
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

function span_obstacle_bounds(
  obstacles: readonly Rect[],
  lo: number,
  hi: number,
  vertical: boolean,
): _EdgeBounds {
  const bounds: _EdgeBounds = {}
  for (const rect of obstacles) {
    if (!rect_overlaps_span(rect, lo, hi, vertical)) continue
    const [edgeMin, edgeMax] = rect_perp_edges(rect, vertical)
    merge_edge_bounds(bounds, edgeMin, edgeMax)
  }
  return bounds
}

function point_axis_pair(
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

function offset_clear_coord(
  ca: number,
  cb: number,
  offset: number,
  edges: _EdgeBounds,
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

function is_coord_only_dim(dim: ResolvedDim): boolean {
  return is_point(dim.from) && is_point(dim.to)
}

function explicit_point_dim_coord(
  dim: ResolvedDim,
  ca: number,
  cb: number,
): number | undefined {
  if (dim.offset === 0) return (ca + cb) / 2
  if (dim.offset === undefined || !is_coord_only_dim(dim)) return undefined
  const base = dim.offset > 0 ? Math.max(ca, cb) : Math.min(ca, cb)
  return base + dim.offset * UNIT
}

function compute_clear_dim_coord(
  dim: ResolvedDim,
  a: Point,
  b: Point,
  vertical: boolean,
  obstacles: readonly Rect[],
): number {
  const { spanLo, spanHi, ca, cb } = point_axis_pair(a, b, vertical)
  const exact = explicit_point_dim_coord(dim, ca, cb)
  if (exact !== undefined) return exact
  const offset = dim.offset ?? 1
  const edges = span_obstacle_bounds(obstacles, spanLo, spanHi, vertical)
  return offset_clear_coord(ca, cb, offset, edges)
}

function dim_line_endpoints(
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

function expanded_part_rect(part: PlannedPart, origin: Point): Rect {
  const r = partScreenRect(part, origin)
  const topPad = part.badge ? EXT_BADGE_TOP_PAD : EXT_CLEAR_PX
  return {
    x: r.x - EXT_CLEAR_PX,
    y: r.y - topPad,
    w: r.w + EXT_CLEAR_PX * 2,
    h: r.h + topPad + EXT_CLEAR_PX,
  }
}

function collect_extension_obstacles(
  target: EndpointRef | Point,
  ctx: AttachmentContext,
): Rect[] {
  const skipId = is_point(target) ? undefined : target.nodeId
  const out: Rect[] = []
  for (const part of ctx.partMap.values()) {
    if (part.isGroup || part.scopedId === skipId) continue
    out.push(expanded_part_rect(part, ctx.origin))
  }
  return out
}

function rect_axis_span(
  box: Rect,
  vertical: boolean,
): readonly [number, number] {
  const start = vertical ? box.y : box.x
  return [start, start + (vertical ? box.h : box.w)]
}

function axis_intersects_box(
  lineCoord: number,
  lo: number,
  hi: number,
  box: Rect,
  extVertical: boolean,
): boolean {
  const [perpLo, perpHi] = rect_axis_span(box, !extVertical)
  if (lineCoord <= perpLo || lineCoord >= perpHi) return false
  const [spanLo, spanHi] = rect_axis_span(box, extVertical)
  return spanHi > lo + 0.5 && spanLo < hi - 0.5
}

function advance_trim_coord(
  curr: number,
  end: number,
  box: Rect,
  extVertical: boolean,
): number {
  const [spanLo, spanHi] = rect_axis_span(box, extVertical)
  return end > curr
    ? Math.min(end, Math.max(curr, spanHi))
    : Math.max(end, Math.min(curr, spanLo))
}

function compute_trimmed_coord(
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
    if (axis_intersects_box(fixedCoord, lo, hi, box, extVertical)) {
      trimmed = advance_trim_coord(trimmed, endCoord, box, extVertical)
    }
  }
  return trimmed
}

function trim_dim_extension(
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
  const trimmed = compute_trimmed_coord(
    fixedCoord,
    startCoord,
    endCoord,
    extVertical,
    collect_extension_obstacles(target, ctx),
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
  const lineCoord = compute_clear_dim_coord(
    dim,
    fromPt,
    toPt,
    vertical,
    collect_dim_obstacles(ctx),
  )
  const [a, b] = dim_line_endpoints(fromPt, toPt, vertical, lineCoord)
  const base: PlannedDim = {
    key: dim.id,
    line: [a, b],
    extensions: [
      trim_dim_extension(fromPt, a, dim.from, vertical, ctx),
      trim_dim_extension(toPt, b, dim.to, vertical, ctx),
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

function side_anchor_on_rect(rect: Rect, side: NoteSide): Point {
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

function note_anchor_box(anchor: Point, text: string, flip: boolean): Rect {
  const w = Math.max(40, text.length * 7 + 16)
  const h = 20
  const x = flip ? anchor[0] - w : anchor[0]
  return { x, y: anchor[1] - h / 2, w, h }
}

function score_note_candidate(
  anchor: Point,
  target: Point,
  text: string,
  obstacles: readonly Rect[],
): number {
  const flip = target[0] > anchor[0]
  const box = note_anchor_box(anchor, text, flip)
  let overlaps = 0
  let minClear = 400
  for (const obs of obstacles) {
    if (rectsOverlap(box, obs, -2)) overlaps += 1
    const dist = distance(anchor, rectCenter(obs))
    minClear = Math.min(minClear, dist)
  }
  return overlaps * 10_000 - minClear
}

function pick_best_note_side(
  rect: Rect,
  distPx: number,
  text: string,
  obstacles: readonly Rect[],
): NoteSide {
  let bestSide: NoteSide = 'ne'
  let bestScore = Infinity
  for (const side of NOTE_SIDE_ORDER) {
    const target = side_anchor_on_rect(rect, side)
    const [vx, vy] = NOTE_VECTORS[side]
    const anchor: Point = [target[0] + vx * distPx, target[1] + vy * distPx]
    const score = score_note_candidate(anchor, target, text, obstacles)
    if (score < bestScore) {
      bestScore = score
      bestSide = side
    }
  }
  return bestSide
}

function note_target_rect(
  to: EndpointRef | Point,
  ctx: AttachmentContext,
): Rect {
  if (is_point(to)) {
    const [x, y] = toPx(to)
    return { x, y, w: 0, h: 0 }
  }
  const part = ctx.partMap.get(to.nodeId)
  if (!part) return { x: 0, y: 0, w: 0, h: 0 }
  return partScreenRect(part, ctx.origin)
}

function resolve_explicit_note_target(
  to: EndpointRef | Point,
  anchor: Point,
  ctx: AttachmentContext,
): Point {
  if (is_point(to)) return toPx(to)
  const part = ctx.partMap.get(to.nodeId)
  if (!part) return anchor
  if (to.portId || to.side) {
    return resolve_ref_on_part(to, part, ctx.origin)
  }
  return nearestOnRect(partScreenRect(part, ctx.origin), anchor)
}

const PORT_DODGE_ALONGS: readonly number[] = [0.78, 0.22, 0.85, 0.15]
const PORT_COLLISION_PX = 10

function is_near_any_port(
  pt: Point,
  ports: readonly PlannedPort[],
): boolean {
  for (const port of ports) {
    if (distance(pt, port.at) < PORT_COLLISION_PX) return true
  }
  return false
}

function as_cardinal_side(side: NoteSide): Side | undefined {
  if (side === 'n' || side === 's' || side === 'e' || side === 'w') {
    return side
  }
  return undefined
}

function dodge_port_pins(
  target: Point,
  rect: Rect,
  side: Side,
  ports: readonly PlannedPort[],
): Point {
  if (!is_near_any_port(target, ports)) return target
  for (const along of PORT_DODGE_ALONGS) {
    const candidate = sidePoint(rect, side, along)
    if (!is_near_any_port(candidate, ports)) return candidate
  }
  return target
}

function note_target_ports(
  to: EndpointRef | Point,
  ctx: AttachmentContext,
): readonly PlannedPort[] {
  if (is_point(to) || to.portId) return []
  return ctx.partMap.get(to.nodeId)?.ports ?? []
}

function iso_diamond_anchor(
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

function resolve_note_target_part(
  to: EndpointRef | Point,
  ctx: AttachmentContext,
): PlannedPart | undefined {
  return is_point(to) ? undefined : ctx.partMap.get(to.nodeId)
}

function resolve_directional_target(
  note: ResolvedNote,
  rect: Rect,
  side: NoteSide,
  ctx: AttachmentContext,
): Point {
  const part = resolve_note_target_part(note.to, ctx)
  if (part?.plane) return iso_diamond_anchor(part, side, ctx.origin)
  const rawTarget = side_anchor_on_rect(rect, side)
  const cardinal = as_cardinal_side(side)
  const ports = note_target_ports(note.to, ctx)
  return cardinal && ports.length > 0
    ? dodge_port_pins(rawTarget, rect, cardinal, ports)
    : rawTarget
}

function resolve_directional_note(
  note: ResolvedNote,
  ctx: AttachmentContext,
): { target: Point; anchor: Point } {
  const rect = note_target_rect(note.to, ctx)
  const distPx = (note.dist ?? 2) * UNIT
  const side =
    note.side ?? pick_best_note_side(rect, distPx, note.text, ctx.obstacles)
  const target = resolve_directional_target(note, rect, side, ctx)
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
        target: resolve_explicit_note_target(note.to, toPx(note.at), ctx),
      }
    : resolve_directional_note(note, ctx)
  const part = is_point(note.to) ? undefined : note.to.nodeId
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

function is_iso_side_note(
  note: ResolvedNote,
  side: 'e' | 'w',
  ctx: AttachmentContext,
): boolean {
  if (note.at || note.side !== side) return false
  return Boolean(resolve_note_target_part(note.to, ctx)?.plane)
}

function rail_bound(a: number, b: number, side: 'e' | 'w'): number {
  return side === 'e' ? Math.max(a, b) : Math.min(a, b)
}

function obstacle_rail_edge(obs: Rect, side: 'e' | 'w'): number {
  return side === 'e' ? obs.x + obs.w + 1.5 * UNIT : obs.x - 1.5 * UNIT
}

function max_note_rail_x(
  indices: readonly number[],
  planned: readonly PlannedNote[],
  side: 'e' | 'w',
): number {
  let railX = side === 'e' ? -Infinity : Infinity
  for (const idx of indices) {
    const item = planned[idx]
    if (item) railX = rail_bound(railX, item.anchor[0], side)
  }
  return railX
}

function compute_iso_rail_x(
  indices: readonly number[],
  planned: readonly PlannedNote[],
  side: 'e' | 'w',
  obstacles: readonly Rect[],
): number {
  let railX = max_note_rail_x(indices, planned, side)
  for (const obs of obstacles) {
    railX = rail_bound(railX, obstacle_rail_edge(obs, side), side)
  }
  return railX
}

function align_iso_rail(
  indices: readonly number[],
  planned: PlannedNote[],
  side: 'e' | 'w',
  ctx: AttachmentContext,
): void {
  if (indices.length < 2) return
  const railX = compute_iso_rail_x(indices, planned, side, ctx.obstacles)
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
    if (is_iso_side_note(note, 'e', ctx)) eastIdx.push(i)
    if (is_iso_side_note(note, 'w', ctx)) westIdx.push(i)
  }
  align_iso_rail(eastIdx, planned, 'e', ctx)
  align_iso_rail(westIdx, planned, 'w', ctx)
  return planned
}

function build_axis_ticks(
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

function mark_tick_count(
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
  const tickCount = mark_tick_count(mark, labels)
  return {
    key: mark.id,
    kind: mark.kind,
    at,
    r: (mark.r ?? 1) * UNIT,
    ticks: build_axis_ticks(at, to, tickCount, labels),
    accent: mark.accent,
    ...optional('color', mark.color),
    ...optional('to', to),
    ...optional('layer', mark.layer),
  }
}
