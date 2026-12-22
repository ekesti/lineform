/**
 * Semantic attachment planners for engineering dimensions (`planDim`,
 * `planDims`), directional callout notes (`planNote`, `planNotes`), and
 * geometric construction marks (`planMark`).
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

import { resolvePlannedAxisTickAt } from './axis'
import {
  COS,
  ISO_STORE_LIFT,
  SIN,
  UNIT,
  dimLabelRect,
  dimLineBandRect,
  distance,
  groupBadgeRect,
  groupHeaderRect,
  isoPoint,
  isoScreenRectForPlane,
  isoScreenRectFromPlane,
  lerp,
  nearestOnRect,
  nodeBadgeRect,
  optional,
  plannedNoteRect,
  rectCenter,
  sidePoint,
  toPx,
} from './geom'
import { NOTE_VECTORS, solveDirectionalNote } from './note-solve'
import type { SceneObstacles } from './obstacles'

/**
 * Shared lookup context for resolving semantic attachments.
 */
export interface AttachmentContext {
  readonly partMap: ReadonlyMap<string, PlannedPart>
  readonly obstacles: readonly Rect[]
  readonly groups?: readonly Rect[]
  readonly scene?: SceneObstacles
  readonly origin: Point
}

function is_point(value: EndpointRef | Point): value is Point {
  return Array.isArray(value)
}

function fallback_part_iso_rect(part: PlannedPart, origin: Point): Rect {
  const liftPx = part.shape === 'store' ? ISO_STORE_LIFT * UNIT : 0
  return isoScreenRectForPlane(
    part.rect,
    part.planeOrientation,
    part.z ?? 0,
    origin,
    part.drop ?? 0,
    liftPx,
    (part.depth ?? 0) * UNIT,
  )
}

/**
 * Computes the screen-space bounding rectangle of a planned part
 * (projecting isometric plates and upright `xz`/`yz` walls into screen
 * space).
 */
export function partScreenRect(part: PlannedPart, origin: Point): Rect {
  if (!part.plane) return part.rect
  return (
    isoScreenRectFromPlane(part) ?? fallback_part_iso_rect(part, origin)
  )
}

function has_explicit_along(raw: string): boolean {
  const geomIdx = raw.indexOf('#')
  const tail = geomIdx === -1 ? raw : raw.slice(geomIdx + 1)
  return tail.includes(':')
}

function resolve_port_along(ref: EndpointRef, port: PlannedPort): number {
  return has_explicit_along(ref.raw)
    ? (ref.along ?? port.along)
    : port.along
}

function resolve_port_ref_point(
  ref: EndpointRef,
  part: PlannedPart,
  rect: Rect,
): Point | undefined {
  if (!ref.portId) return undefined
  const port = part.ports.find((p) => p.id === ref.portId)
  if (!port) return undefined
  if (!ref.side) return port.at
  return sidePoint(rect, ref.side, resolve_port_along(ref, port))
}

function resolve_axis_ref_point(
  ref: EndpointRef,
  part: PlannedPart,
): Point | undefined {
  if (part.shape !== 'axis' || !part.axis || !ref.portId) return undefined
  return resolvePlannedAxisTickAt(part.axis, ref.portId)
}

function resolve_ref_on_part(
  ref: EndpointRef,
  part: PlannedPart,
  origin: Point,
): Point {
  const axisPt = resolve_axis_ref_point(ref, part)
  if (axisPt) return axisPt
  const rect = partScreenRect(part, origin)
  const portPt = resolve_port_ref_point(ref, part, rect)
  if (portPt) return portPt
  return ref.side
    ? sidePoint(rect, ref.side, ref.along ?? 0.5)
    : rectCenter(rect)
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

function collect_scene_dim_extras(
  scene: SceneObstacles | undefined,
): readonly Rect[] {
  if (!scene) return []
  return [
    ...scene.chromeRects,
    ...scene.wirePills,
    ...scene.noteRects,
    ...scene.externalLabels,
    ...scene.dimLineBands,
    ...scene.dimLabels,
  ]
}

function collect_group_rects(ctx: AttachmentContext): Rect[] {
  if (ctx.groups) return [...ctx.groups]
  const out: Rect[] = []
  for (const part of ctx.partMap.values()) {
    if (part.isGroup) out.push(partScreenRect(part, ctx.origin))
  }
  return out
}

function collect_dim_obstacles(
  ctx: AttachmentContext,
  extraRects: readonly Rect[] = [],
): Rect[] {
  return [
    ...ctx.obstacles,
    ...collect_group_rects(ctx),
    ...collect_scene_dim_extras(ctx.scene),
    ...extraRects,
  ]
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

/**
 * Returns `true` when both dimension endpoints are explicit raw grid
 * coordinates rather than semantic part references.
 */
export function isCoordOnlyDim(dim: ResolvedDim): boolean {
  return is_point(dim.from) && is_point(dim.to)
}

function ref_side(ref: EndpointRef | Point): Side | undefined {
  return is_point(ref) ? undefined : ref.side
}

function dim_anchor_outward_dir(
  dim: ResolvedDim,
  vertical: boolean,
): -1 | 1 {
  const side = ref_side(dim.from) ?? ref_side(dim.to)
  const posSide = vertical ? 'e' : 's'
  return side === posSide ? 1 : -1
}

function clear_zero_edge(
  mid: number,
  edge: number | undefined,
  dir: -1 | 1,
): number {
  const pad = 12
  if (edge === undefined) return mid
  if (dir < 0) return mid >= edge - pad ? edge - pad : mid
  return mid <= edge + pad ? edge + pad : mid
}

function explicit_zero_part_dim_coord(
  dim: ResolvedDim,
  ca: number,
  cb: number,
  vertical: boolean,
  edges: _EdgeBounds,
): number {
  const dir = dim_anchor_outward_dir(dim, vertical)
  const edge = dir < 0 ? edges.minEdge : edges.maxEdge
  return clear_zero_edge((ca + cb) / 2, edge, dir)
}

function explicit_point_dim_coord(
  dim: ResolvedDim,
  ca: number,
  cb: number,
): number | undefined {
  if (!isCoordOnlyDim(dim)) return undefined
  if (dim.offset === 0) return (ca + cb) / 2
  if (dim.offset === undefined) return undefined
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
  const edges = span_obstacle_bounds(obstacles, spanLo, spanHi, vertical)
  if (dim.offset === 0) {
    return explicit_zero_part_dim_coord(dim, ca, cb, vertical, edges)
  }
  return offset_clear_coord(ca, cb, dim.offset ?? 1, edges)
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

function push_group_chrome(part: PlannedPart, out: Rect[]): void {
  const hdr = groupHeaderRect(part)
  if (hdr) out.push(hdr)
  const badge = groupBadgeRect(part)
  if (badge) out.push(badge)
}

function collect_part_ext_boxes(
  skipId: string | undefined,
  ctx: AttachmentContext,
): Rect[] {
  const out: Rect[] = []
  for (const part of ctx.partMap.values()) {
    if (part.isGroup) {
      push_group_chrome(part, out)
      continue
    }
    if (part.scopedId !== skipId) {
      out.push(expanded_part_rect(part, ctx.origin))
    }
  }
  return out
}

function collect_extension_obstacles(
  target: EndpointRef | Point,
  ctx: AttachmentContext,
): Rect[] {
  const skipId = is_point(target) ? undefined : target.nodeId
  const out = collect_part_ext_boxes(skipId, ctx)
  if (ctx.scene) {
    out.push(...ctx.scene.noteRects, ...ctx.scene.externalLabels)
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

function plan_single_dim(
  dim: ResolvedDim,
  ctx: AttachmentContext,
  extraObstacles: readonly Rect[],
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
    collect_dim_obstacles(ctx, extraObstacles),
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

/**
 * Plans an engineering dimension line with extension lines and centered
 * label anchor, automatically clearing any parts, groups, chrome, notes, or
 * wire pills spanning its extent and trimming extension lines past
 * intervening obstacles.
 */
export function planDim(
  dim: ResolvedDim,
  ctx: AttachmentContext,
): PlannedDim {
  return plan_single_dim(dim, ctx, [])
}

/**
 * Plans all engineering dimensions sequentially so overlapping dimensions
 * stack cleanly without colliding with each other or scene annotations.
 */
export function planDims(
  dims: readonly ResolvedDim[],
  ctx: AttachmentContext,
): PlannedDim[] {
  const out: PlannedDim[] = []
  const placedRects: Rect[] = []
  for (const dim of dims) {
    const planned = plan_single_dim(dim, ctx, placedRects)
    out.push(planned)
    placedRects.push(dimLineBandRect(planned))
    const lbl = dimLabelRect(planned)
    if (lbl) placedRects.push(lbl)
  }
  return out
}

function side_anchor_on_rect(
  rect: Rect,
  side: NoteSide,
  along = 0.5,
): Point {
  const cx = rect.x + rect.w * along
  const cy = rect.y + rect.h * along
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

function upright_iso_anchor(
  part: PlannedPart,
  side: NoteSide,
  origin: Point,
): Point {
  const [ix, iy] = isoPoint(
    [part.rect.x / UNIT, part.rect.y / UNIT],
    part.z ?? 0,
    origin,
  )
  const dx = part.rect.w * COS
  const dy = part.rect.w * (part.planeOrientation === 'xz' ? SIN : -SIN)
  const pTL: Point = [ix, iy - part.rect.h]
  const pTR: Point = [ix + dx, iy + dy - part.rect.h]
  const pBL: Point = [ix, iy]
  const pBR: Point = [ix + dx, iy + dy]
  const table: Record<NoteSide, Point> = {
    nw: pTL,
    n: lerp(pTL, pTR, 0.5),
    ne: pTR,
    e: lerp(pTR, pBR, 0.5),
    se: pBR,
    s: lerp(pBL, pBR, 0.5),
    sw: pBL,
    w: lerp(pTL, pBL, 0.5),
  }
  return table[side]
}

function iso_diamond_anchor(
  part: PlannedPart,
  side: NoteSide,
  origin: Point,
): Point {
  if (part.planeOrientation === 'xz' || part.planeOrientation === 'yz') {
    return upright_iso_anchor(part, side, origin)
  }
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

function resolve_plan_target(
  note: ResolvedNote,
  rect: Rect,
  side: NoteSide,
  ctx: AttachmentContext,
  along: number,
): Point {
  const rawTarget = side_anchor_on_rect(rect, side, along)
  const cardinal = as_cardinal_side(side)
  const ports = note_target_ports(note.to, ctx)
  return cardinal && ports.length > 0
    ? dodge_port_pins(rawTarget, rect, cardinal, ports)
    : rawTarget
}

function axis_note_target(
  to: EndpointRef | Point,
  part: PlannedPart | undefined,
): Point | undefined {
  if (is_point(to) || !to.portId) return undefined
  return part?.axis
    ? resolvePlannedAxisTickAt(part.axis, to.portId)
    : undefined
}

function resolve_directional_target(
  note: ResolvedNote,
  rect: Rect,
  side: NoteSide,
  ctx: AttachmentContext,
  along = 0.5,
): Point {
  const part = resolve_note_target_part(note.to, ctx)
  const axisPt = axis_note_target(note.to, part)
  if (axisPt) return axisPt
  if (part?.plane) return iso_diamond_anchor(part, side, ctx.origin)
  return resolve_plan_target(note, rect, side, ctx, along)
}

function collect_fallback_chrome(ctx: AttachmentContext): Rect[] {
  const out: Rect[] = []
  for (const part of ctx.partMap.values()) {
    if (part.isGroup) {
      push_group_chrome(part, out)
      continue
    }
    const nb = nodeBadgeRect(part)
    if (nb) out.push(nb)
  }
  return out
}

function collect_note_box_obstacles(
  ctx: AttachmentContext,
  extraNotes: readonly Rect[],
): Rect[] {
  const s = ctx.scene
  if (!s) {
    return [
      ...ctx.obstacles,
      ...collect_fallback_chrome(ctx),
      ...extraNotes,
    ]
  }
  return [
    ...s.partRects,
    ...s.chromeRects,
    ...s.groupBorderBands,
    ...s.wirePills,
    ...s.frameChrome,
    ...s.dimLineBands,
    ...s.dimLabels,
    ...s.markRects,
    ...s.externalLabels,
    ...s.noteRects,
    ...extraNotes,
  ]
}

function collect_non_target_parts(
  targetId: string | undefined,
  ctx: AttachmentContext,
): Rect[] {
  const out: Rect[] = []
  for (const part of ctx.partMap.values()) {
    if (part.isGroup || part.scopedId === targetId) continue
    out.push(partScreenRect(part, ctx.origin))
  }
  return out
}

function collect_note_leader_obstacles(
  targetId: string | undefined,
  ctx: AttachmentContext,
  extraNotes: readonly Rect[],
): Rect[] {
  const base = collect_non_target_parts(targetId, ctx)
  const s = ctx.scene
  if (!s) return [...base, ...collect_fallback_chrome(ctx), ...extraNotes]
  return [
    ...base,
    ...s.chromeRects,
    ...s.wirePills,
    ...s.frameChrome,
    ...s.dimLabels,
    ...s.externalLabels,
    ...s.noteRects,
    ...extraNotes,
  ]
}

function collect_note_segments(
  ctx: AttachmentContext,
): readonly (readonly [Point, Point])[] {
  if (!ctx.scene) return []
  return [...ctx.scene.wireSegments, ...ctx.scene.dimExtensions]
}

function resolve_iso_directional_note(
  note: ResolvedNote,
  rect: Rect,
  distPx: number,
  ctx: AttachmentContext,
): { target: Point; anchor: Point; flip: boolean } {
  const side = note.side ?? 'e'
  const target = resolve_directional_target(note, rect, side, ctx)
  const [vx, vy] = NOTE_VECTORS[side]
  const anchor: Point = [target[0] + vx * distPx, target[1] + vy * distPx]
  return { target, anchor, flip: target[0] > anchor[0] }
}

function resolve_directional_note(
  note: ResolvedNote,
  ctx: AttachmentContext,
  extraNotes: readonly Rect[],
): { target: Point; anchor: Point; flip: boolean } {
  const rect = note_target_rect(note.to, ctx)
  const distPx = (note.dist ?? 2) * UNIT
  const targetPart = resolve_note_target_part(note.to, ctx)
  if (targetPart?.plane) {
    return resolve_iso_directional_note(note, rect, distPx, ctx)
  }
  const targetId = targetPart?.scopedId
  return solveDirectionalNote({
    note,
    distPx,
    boxObstacles: collect_note_box_obstacles(ctx, extraNotes),
    leaderObstacles: collect_note_leader_obstacles(
      targetId,
      ctx,
      extraNotes,
    ),
    segmentObstacles: collect_note_segments(ctx),
    resolveTarget: (side, along) =>
      resolve_directional_target(note, rect, side, ctx, along),
  })
}

function plan_single_note(
  note: ResolvedNote,
  ctx: AttachmentContext,
  extraNotes: readonly Rect[],
): PlannedNote {
  const pos = note.at
    ? (() => {
        const anchor = toPx(note.at)
        const target = resolve_explicit_note_target(note.to, anchor, ctx)
        return { anchor, target, flip: target[0] > anchor[0] }
      })()
    : resolve_directional_note(note, ctx, extraNotes)
  const part = is_point(note.to) ? undefined : note.to.nodeId
  return {
    key: note.id,
    target: pos.target,
    anchor: pos.anchor,
    text: note.text,
    flip: pos.flip,
    ...optional('n', note.n),
    ...optional('part', part),
    ...optional('layer', note.layer),
  }
}

/**
 * Plans an annotation callout note with explicit, isometric diamond-edge,
 * or unified collision-avoiding directional placement.
 */
export function planNote(
  note: ResolvedNote,
  ctx: AttachmentContext,
): PlannedNote {
  return plan_single_note(note, ctx, [])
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

const RAIL_MIN_GAP_Y = 24

function separate_rail_notes_y(
  indices: readonly number[],
  planned: PlannedNote[],
): void {
  const sorted = [...indices].sort(
    (a, b) => (planned[a]?.anchor[1] ?? 0) - (planned[b]?.anchor[1] ?? 0),
  )
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = planned[sorted[i - 1]!]
    const curr = planned[sorted[i]!]
    if (!prev || !curr) continue
    const minY = prev.anchor[1] + RAIL_MIN_GAP_Y
    if (curr.anchor[1] < minY) {
      planned[sorted[i]!] = { ...curr, anchor: [curr.anchor[0], minY] }
    }
  }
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
  separate_rail_notes_y(indices, planned)
}

/**
 * Plans all annotation notes sequentially against unified scene obstacles
 * (preventing sibling note overlaps as well as chrome/dim/wire collisions)
 * and aligns multiple sibling isometric notes on `'e'` or `'w'` onto a
 * crisp vertical callout rail.
 */
export function planNotes(
  notes: readonly ResolvedNote[],
  ctx: AttachmentContext,
): PlannedNote[] {
  const planned: PlannedNote[] = []
  const placedRects: Rect[] = []
  const eastIdx: number[] = []
  const westIdx: number[] = []
  for (let i = 0; i < notes.length; i += 1) {
    const note = notes[i]
    if (!note) continue
    const item = plan_single_note(note, ctx, placedRects)
    planned.push(item)
    placedRects.push(plannedNoteRect(item))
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
  const base: PlannedMark = {
    key: mark.id,
    kind: mark.kind,
    at,
    r: (mark.r ?? 1.5) * UNIT,
    ticks: build_axis_ticks(at, to, tickCount, labels),
    accent: mark.accent,
  }
  return {
    ...base,
    ...optional('color', mark.color),
    ...optional('to', to),
    ...optional('layer', mark.layer),
  }
}
