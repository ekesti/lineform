/**
 * Core geometric primitives, coordinate transforms, and intersection tests
 * shared by the Lineform layout engine and orthogonal/isometric router.
 */

import type {
  IsoPlane,
  PlannedDim,
  PlannedMark,
  PlannedNote,
  PlannedPart,
  PlannedPort,
  PlannedSequenceFrame,
  Point,
  Rect,
  Side,
} from '#src/ir'

/**
 * One grid unit, in SVG pixels.
 */
export const UNIT = 20

/**
 * Margin around the grid field, in SVG pixels.
 */
export const MARGIN = 16

/**
 * Default corner rounding radius for orthogonal wires, in SVG pixels.
 */
export const CORNER = 6

/**
 * Isometric horizontal cosine factor (`cos(30deg)`).
 */
export const COS = Math.cos(Math.PI / 6)

/**
 * Isometric vertical sine factor (`sin(30deg)`).
 */
export const SIN = Math.sin(Math.PI / 6)

/**
 * Default isometric plate slab drop, in grid units.
 */
export const SLAB_DROP = 0.45

/**
 * Default upward 2.5D extrusion lift for isometric `store` volumes sitting
 * on top of a plate, in grid units (`0.5 * 20 = 10px`).
 */
export const ISO_STORE_LIFT = 0.5

/**
 * Rounds a number to 3 decimal places for deterministic SVG output.
 */
export function round(value: number): number {
  return Math.round(value * 1000) / 1000
}

/**
 * Converts a scalar grid coordinate to an SVG pixel coordinate.
 */
export function px(value: number): number {
  return MARGIN + value * UNIT
}

/**
 * Converts a grid point to an SVG pixel point.
 */
export function toPx(point: Point): Point {
  return [px(point[0]), px(point[1])]
}

/**
 * Projects an isometric plane point `[x, y]` at elevation `z` (in grid
 * units) to SVG pixel coordinates relative to `origin`.
 */
export function isoPoint(point: Point, z: number, origin: Point): Point {
  const [x, y] = point
  const [ox, oy] = toPx(origin)
  return [ox + (x - y) * COS * UNIT, oy + ((x + y) * SIN - z) * UNIT]
}

/**
 * Builds the SVG `transform` attribute string laying a 2D plane at
 * elevation `z` into isometric projection.
 */
export function isoPlaneTransform(z: number, origin: Point): string {
  const [ox, oy] = isoPoint([0, 0], z, origin)
  const c = round(COS)
  const s = round(SIN)
  return `translate(${round(ox)} ${round(oy)}) matrix(${c} ${s} ${-c} ${s} 0 0)`
}

/**
 * Returns the screen-space extrusion vector `[dx, dy]` for upright `xz` or
 * `yz` isometric walls of thickness `depthPx`, pointing cleanly away from
 * the viewer. Returns `undefined` for horizontal `xy` planes or zero
 * depth.
 */
export function isoExtrusionOffset(
  plane: IsoPlane | undefined,
  depthPx: number,
): Point | undefined {
  if (depthPx <= 0) return undefined
  if (plane === 'xz') return [COS * depthPx, -SIN * depthPx]
  if (plane === 'yz') return [-COS * depthPx, -SIN * depthPx]
  return undefined
}

function upright_plane_transform(
  plane: 'xz' | 'yz',
  rectPx: Rect,
  z: number,
  origin: Point,
): string {
  const [ix, iy] = isoPoint([rectPx.x / UNIT, rectPx.y / UNIT], z, origin)
  const sinSign = plane === 'xz' ? SIN : -SIN
  const tx = ix - rectPx.x * COS
  const ty = iy - rectPx.x * sinSign - (rectPx.y + rectPx.h)
  return `translate(${round(tx)} ${round(ty)}) matrix(${round(COS)} ${round(sinSign)} 0 1 0 0)`
}

/**
 * Builds the exact SVG 2D affine `transform` string for any isometric plane
 * orientation (`xy` floor, `xz` front-left upright wall reading
 * left-to-right, or `yz` front-right upright wall reading left-to-right).
 */
export function isoPlaneTransformFor(
  plane: IsoPlane | undefined,
  rectPx: Rect,
  z: number,
  origin: Point,
): string {
  if (plane === 'xz' || plane === 'yz') {
    return upright_plane_transform(plane, rectPx, z, origin)
  }
  return isoPlaneTransform(z, origin)
}

const PLANE_TRANSLATE_RE =
  /translate\(\s*([+-]?\d*\.?\d+)\s+([+-]?\d*\.?\d+)\s*\)/
const PLANE_MATRIX_VALUES_RE =
  /matrix\(\s*([+-]?\d*\.?\d+)\s+([+-]?\d*\.?\d+)\s+([+-]?\d*\.?\d+)\s+([+-]?\d*\.?\d+)/

export interface ParsedPlaneAffine {
  readonly tx: number
  readonly ty: number
  readonly a: number
  readonly b: number
  readonly c: number
  readonly d: number
}

function parse_matrix_part(
  plane: string,
): readonly [number, number, number, number] {
  const m = PLANE_MATRIX_VALUES_RE.exec(plane)
  if (!m) return [COS, SIN, -COS, SIN]
  return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]
}

/**
 * Parses an isometric `part.plane` SVG affine transform string into its
 * translation and 2x2 matrix components.
 */
export function parsePlaneAffine(
  plane: string | undefined,
): ParsedPlaneAffine | undefined {
  if (!plane) return undefined
  const t = PLANE_TRANSLATE_RE.exec(plane)
  if (!t) return undefined
  const [a, b, c, d] = parse_matrix_part(plane)
  return { tx: Number(t[1]), ty: Number(t[2]), a, b, c, d }
}

/**
 * Projects a plane-local pixel point `(lx, ly)` through a parsed affine
 * plane transform into screen coordinates.
 */
export function projectAffinePt(
  lx: number,
  ly: number,
  p: ParsedPlaneAffine,
): Point {
  return [p.tx + p.a * lx + p.c * ly, p.ty + p.b * lx + p.d * ly]
}

/**
 * Inverts a parsed affine plane transform, mapping a screen-space pixel
 * point `(sx, sy)` back into plane-local pixel coordinates.
 */
export function invertAffinePt(
  sx: number,
  sy: number,
  p: ParsedPlaneAffine,
): Point | undefined {
  const det = p.a * p.d - p.b * p.c
  if (Math.abs(det) < 1e-6) return undefined
  const dx = sx - p.tx
  const dy = sy - p.ty
  return [(p.d * dx - p.c * dy) / det, (-p.b * dx + p.a * dy) / det]
}

function append_extruded_corners(
  corners: readonly Point[],
  offset: Point | undefined,
): Point[] {
  if (!offset) return [...corners]
  const [dx, dy] = offset
  return [...corners, ...corners.map(([x, y]): Point => [x + dx, y + dy])]
}

function is_upright_plane(
  plane: IsoPlane | undefined,
): plane is 'xz' | 'yz' {
  return plane === 'xz' || plane === 'yz'
}

function upright_part_screen_rect(
  part: PlannedPart,
  baseCorners: readonly Point[],
): Rect {
  const ext = isoExtrusionOffset(
    part.planeOrientation,
    (part.depth ?? 0) * UNIT,
  )
  return points_bounding_rect(
    append_extruded_corners(baseCorners, ext),
    0,
    0,
  )
}

function fallback_iso_lift(shape: PlannedPart['shape']): number {
  return shape === 'store' ? ISO_STORE_LIFT * UNIT : 0
}

/**
 * Returns the upward 2.5D extrusion lift (in SVG pixels) above base `z` for
 * a horizontal isometric volume (`part.lift` when set, falling back to
 * `ISO_STORE_LIFT * UNIT` for isometric `store` cylinders).
 */
export function isoPartLiftPx(
  part: Pick<PlannedPart, 'plane' | 'planeOrientation' | 'shape' | 'lift'>,
): number {
  if (!part.plane || is_upright_plane(part.planeOrientation)) return 0
  return part.lift && part.lift > 0
    ? part.lift
    : fallback_iso_lift(part.shape)
}

function flat_part_screen_rect(
  part: PlannedPart,
  baseCorners: readonly Point[],
): Rect {
  return points_bounding_rect(
    baseCorners,
    part.drop ?? 0,
    isoPartLiftPx(part),
  )
}

/**
 * Computes the screen-space bounding box of an isometric part directly from
 * its final `part.plane` transform (supporting `xy`, `xz`, and `yz` planes,
 * downward slab `drop`, upward volume `lift`, and upright `depth`
 * extrusion).
 */
export function isoScreenRectFromPlane(
  part: PlannedPart,
): Rect | undefined {
  const affine = parsePlaneAffine(part.plane)
  if (!affine) return undefined
  const { x, y, w, h } = part.rect
  const baseCorners: Point[] = [
    projectAffinePt(x, y, affine),
    projectAffinePt(x + w, y, affine),
    projectAffinePt(x, y + h, affine),
    projectAffinePt(x + w, y + h, affine),
  ]
  return is_upright_plane(part.planeOrientation)
    ? upright_part_screen_rect(part, baseCorners)
    : flat_part_screen_rect(part, baseCorners)
}

/**
 * Computes the screen-space bounding box of an isometric plane rectangle
 * including optional downward slab drop and upward volume lift.
 */
export function isoScreenRect(
  rectPx: Rect,
  z: number,
  origin: Point,
  dropPx = 0,
  liftPx = 0,
): Rect {
  const x0 = rectPx.x / UNIT
  const y0 = rectPx.y / UNIT
  const x1 = (rectPx.x + rectPx.w) / UNIT
  const y1 = (rectPx.y + rectPx.h) / UNIT
  const corners = [
    isoPoint([x0, y0], z, origin),
    isoPoint([x1, y0], z, origin),
    isoPoint([x0, y1], z, origin),
    isoPoint([x1, y1], z, origin),
  ]
  return points_bounding_rect(corners, dropPx, liftPx)
}

function upright_screen_corners(
  rectPx: Rect,
  plane: 'xz' | 'yz',
  z: number,
  origin: Point,
): Point[] {
  const [ix, iy] = isoPoint([rectPx.x / UNIT, rectPx.y / UNIT], z, origin)
  const dx = rectPx.w * COS
  const dy = rectPx.w * (plane === 'xz' ? SIN : -SIN)
  return [
    [ix, iy],
    [ix + dx, iy + dy],
    [ix, iy - rectPx.h],
    [ix + dx, iy + dy - rectPx.h],
  ]
}

/**
 * Computes the screen-space bounding box of an isometric rectangle on any
 * plane (`xy`, `xz`, or `yz`), including slab `dropPx`, `liftPx`, or
 * upright `depthPx` extrusion.
 */
export function isoScreenRectForPlane(
  rectPx: Rect,
  plane: IsoPlane | undefined,
  z: number,
  origin: Point,
  dropPx = 0,
  liftPx = 0,
  depthPx = 0,
): Rect {
  if (is_upright_plane(plane)) {
    const base = upright_screen_corners(rectPx, plane, z, origin)
    const ext = isoExtrusionOffset(plane, depthPx)
    return points_bounding_rect(append_extruded_corners(base, ext), 0, 0)
  }
  return isoScreenRect(rectPx, z, origin, dropPx, liftPx)
}

function points_bounding_rect(
  points: readonly Point[],
  dropPx: number,
  liftPx: number,
): Rect {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const [x, y] of points) {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  return {
    x: minX,
    y: minY - liftPx,
    w: maxX - minX,
    h: maxY - minY + dropPx + liftPx,
  }
}

/**
 * Returns the geometric center of a rectangle.
 */
export function rectCenter(rect: Rect): Point {
  return [rect.x + rect.w / 2, rect.y + rect.h / 2]
}

/**
 * Returns a point on a side of `rect` at normalized offset `along` (`0..1`,
 * default `0.5`).
 */
export function sidePoint(rect: Rect, side: Side, along = 0.5): Point {
  const x = rect.x + rect.w * along
  const y = rect.y + rect.h * along
  const table: Record<Side, Point> = {
    n: [x, rect.y],
    e: [rect.x + rect.w, y],
    s: [x, rect.y + rect.h],
    w: [rect.x, y],
  }
  return table[side]
}

function overlap_1d(
  a0: number,
  aSize: number,
  b0: number,
  bSize: number,
): number {
  return Math.min(a0 + aSize, b0 + bSize) - Math.max(a0, b0)
}

function separated_1d(
  a0: number,
  aSize: number,
  b0: number,
  bSize: number,
): boolean {
  return a0 + aSize <= b0 || b0 + bSize <= a0
}

function vertical_overlap_facing(from: Rect, to: Rect): Side | undefined {
  const sep = separated_1d(from.y, from.h, to.y, to.h)
  if (!sep || overlap_1d(from.x, from.w, to.x, to.w) <= 0) return undefined
  return from.y < to.y ? 's' : 'n'
}

function horizontal_overlap_facing(from: Rect, to: Rect): Side | undefined {
  const sep = separated_1d(from.x, from.w, to.x, to.w)
  if (!sep || overlap_1d(from.y, from.h, to.y, to.h) <= 0) return undefined
  return from.x < to.x ? 'e' : 'w'
}

function overlap_facing(from: Rect, to: Rect): Side | undefined {
  return (
    vertical_overlap_facing(from, to) ?? horizontal_overlap_facing(from, to)
  )
}

/**
 * Returns the side of `from` that faces `to`, preferring the perpendicular
 * axis whenever the two rectangles are strictly separated along one axis
 * and overlap along the other (such as a narrow bar directly below a wide
 * spanning bar).
 */
export function facing(from: Rect, to: Rect): Side {
  const direct = overlap_facing(from, to)
  if (direct) return direct
  const [fx, fy] = rectCenter(from)
  const [tx, ty] = rectCenter(to)
  const dx = tx - fx
  const dy = ty - fy
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? 'e' : 'w'
  }
  return dy >= 0 ? 's' : 'n'
}

/**
 * Returns the point on or inside `rect` closest to `point`.
 */
export function nearestOnRect(rect: Rect, point: Point): Point {
  const x = Math.min(Math.max(point[0], rect.x), rect.x + rect.w)
  const y = Math.min(Math.max(point[1], rect.y), rect.y + rect.h)
  return [x, y]
}

/**
 * Euclidean distance between two points.
 */
export function distance(a: Point, b: Point): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1])
}

/**
 * Linear interpolation between two points.
 */
export function lerp(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

/**
 * Unit direction vector pointing outward from a box side.
 */
export function sideNormal(side: Side): Point {
  const table: Record<Side, Point> = {
    n: [0, -1],
    e: [1, 0],
    s: [0, 1],
    w: [-1, 0],
  }
  return table[side]
}

/**
 * Formats a point as `x y` rounded to 3 decimals.
 */
export function formatPoint(point: Point): string {
  return `${round(point[0])} ${round(point[1])}`
}

function move_toward(from: Point, to: Point, length: number): Point {
  const total = distance(from, to)
  const t = total === 0 ? 0 : Math.min(1, length / total)
  return lerp(from, to, t)
}

function corner_segment(
  before: Point,
  corner: Point,
  after: Point,
): string {
  const radius = Math.min(
    CORNER,
    distance(before, corner) / 2,
    distance(corner, after) / 2,
  )
  const p1 = formatPoint(move_toward(corner, before, radius))
  const p2 = formatPoint(move_toward(corner, after, radius))
  return `L ${p1} Q ${formatPoint(corner)} ${p2}`
}

/**
 * Returns `{ [key]: value }` when `value` is defined and non-empty, or `{}`
 * otherwise, for clean optional property spreading.
 */
export function optional<Key extends string, Value>(
  key: Key,
  value: Value | undefined,
): Partial<Record<Key, Value>> {
  return value === undefined || value === ''
    ? {}
    : ({ [key]: value } as Record<Key, Value>)
}

function rounded_segments(
  points: readonly Point[],
  first: Point,
): string[] {
  const out: string[] = []
  for (let i = 1; i < points.length - 1; i += 1) {
    const before = points[i - 1] ?? first
    const corner = points[i] ?? first
    const after = points[i + 1] ?? corner
    out.push(corner_segment(before, corner, after))
  }
  return out
}

/**
 * Converts a polyline into an SVG path string with crisp rounded corners.
 */
export function roundedPath(points: readonly Point[]): string {
  const [first] = points
  if (!first) return ''
  if (points.length === 1) return `M ${formatPoint(first)}`
  const last = points.at(-1) ?? first
  const middle = rounded_segments(points, first)
  return [
    `M ${formatPoint(first)}`,
    ...middle,
    `L ${formatPoint(last)}`,
  ].join(' ')
}

/**
 * Returns `true` when two axis-aligned rectangles strictly overlap.
 */
export function rectsOverlap(a: Rect, b: Rect, eps = 0.001): boolean {
  const xOverlap = a.x < b.x + b.w - eps && a.x + a.w > b.x + eps
  const yOverlap = a.y < b.y + b.h - eps && a.y + a.h > b.y + eps
  return xOverlap && yOverlap
}

/**
 * Returns `true` when `point` lies strictly inside `rect` (inflated by
 * `pad`).
 */
export function pointInRect(point: Point, rect: Rect, pad = 0): boolean {
  const [x, y] = point
  const inX = x > rect.x - pad && x < rect.x + rect.w + pad
  const inY = y > rect.y - pad && y < rect.y + rect.h + pad
  return inX && inY
}

function ranges_overlap(
  a0: number,
  a1: number,
  b0: number,
  b1: number,
  eps: number,
): boolean {
  const lo = Math.min(a0, a1)
  const hi = Math.max(a0, a1)
  return hi > b0 + eps && lo < b1 - eps
}

function horizontal_hits_rect(
  a: Point,
  b: Point,
  rect: Rect,
  eps: number,
): boolean {
  const [, y] = a
  if (y <= rect.y + eps || y >= rect.y + rect.h - eps) return false
  return ranges_overlap(a[0], b[0], rect.x, rect.x + rect.w, eps)
}

function vertical_hits_rect(
  a: Point,
  b: Point,
  rect: Rect,
  eps: number,
): boolean {
  const [x] = a
  if (x <= rect.x + eps || x >= rect.x + rect.w - eps) return false
  return ranges_overlap(a[1], b[1], rect.y, rect.y + rect.h, eps)
}

/**
 * Returns `true` when axis-aligned (or diagonal) segment `a -> b` enters
 * the interior of `rect`.
 */
export function segmentIntersectsRect(
  a: Point,
  b: Point,
  rect: Rect,
  eps = 0.5,
): boolean {
  if (Math.abs(a[1] - b[1]) <= 0.01) {
    return horizontal_hits_rect(a, b, rect, eps)
  }
  if (Math.abs(a[0] - b[0]) <= 0.01) {
    return vertical_hits_rect(a, b, rect, eps)
  }
  return diagonal_hits_rect(a, b, rect, eps)
}

function clip_slab(
  p0: number,
  delta: number,
  minB: number,
  maxB: number,
  bounds: [number, number],
): boolean {
  if (Math.abs(delta) < 1e-9) {
    return p0 > minB && p0 < maxB
  }
  const t1 = (minB - p0) / delta
  const t2 = (maxB - p0) / delta
  bounds[0] = Math.max(bounds[0], Math.min(t1, t2))
  bounds[1] = Math.min(bounds[1], Math.max(t1, t2))
  return bounds[0] < bounds[1]
}

function diagonal_hits_rect(
  a: Point,
  b: Point,
  rect: Rect,
  eps: number,
): boolean {
  const bounds: [number, number] = [0, 1]
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const okX = clip_slab(
    a[0],
    dx,
    rect.x + eps,
    rect.x + rect.w - eps,
    bounds,
  )
  if (!okX) return false
  return clip_slab(a[1], dy, rect.y + eps, rect.y + rect.h - eps, bounds)
}

/**
 * Inflates a rectangle symmetrically on all sides by `pad` pixels.
 */
export function inflateRect(rect: Rect, pad: number): Rect {
  return {
    x: rect.x - pad,
    y: rect.y - pad,
    w: rect.w + pad * 2,
    h: rect.h + pad * 2,
  }
}

const CHAR_WIDTH_FACTOR: Readonly<Record<string, number>> =
  Object.fromEntries([
    ...'iIlj|!.,:;'.split('').map((c) => [c, 0.3] as const),
    ...'ft1r()[]/\\ '.split('').map((c) => [c, 0.39] as const),
    ...'mwMW@%&'.split('').map((c) => [c, 0.87] as const),
  ])
const UPPERCASE_CHAR_RE = /^[A-Z]$/

function proportional_char_factor(ch: string): number {
  const mapped = CHAR_WIDTH_FACTOR[ch]
  if (mapped !== undefined) return mapped
  return UPPERCASE_CHAR_RE.test(ch) ? 0.69 : 0.57
}

/**
 * Estimates the rendered horizontal width (in SVG pixels) of a single-line
 * label for fitting bordered wire pills, badges, and sequence keyword
 * tabs.
 */
export function estimateTextWidthPx(
  text: string,
  fontSize: number,
  mono = false,
): number {
  if (text.length === 0) return 0
  if (mono) return text.length * fontSize * 0.62
  let units = 0
  for (const ch of text) {
    units += proportional_char_factor(ch)
  }
  return units * fontSize
}

/**
 * Estimates the rendered pixel width of a bordered wire label pill with
 * tight symmetric horizontal padding.
 */
export function wirePillWidthPx(label: string, mono = false): number {
  return Math.max(24, estimateTextWidthPx(label, 10.5, mono) + 12)
}

/**
 * Estimates the rendered pixel width of a monospace node or group
 * micro-badge pill with tight symmetric horizontal padding.
 */
export function badgeWidthPx(label: string): number {
  return Math.max(22, estimateTextWidthPx(label, 9, true) + 10)
}

/**
 * Default half-width (in SVG pixels) of the forbidden border band around
 * every group frame edge so wire label pills never straddle a dashed group
 * border.
 */
export const GROUP_BORDER_BAND_PX = 10

/**
 * Default clearance (in SVG pixels) required between orthogonal wire
 * segments and non-endpoint part borders so wires never ride flush along a
 * node edge.
 */
export const PART_BORDER_CLEARANCE = 4

const MAX_AUTO_PORT_LABEL_LEN = 14
const PORT_PIN_HALF_PX = 3
const PORT_LABEL_H = 12

function resolve_port_label_text(
  port: PlannedPort,
  showLabels: boolean,
): string | undefined {
  if (!showLabels) return undefined
  if (port.label) return port.label
  return port.id.length > 0 && port.id.length <= MAX_AUTO_PORT_LABEL_LEN
    ? port.id
    : undefined
}

/**
 * Computes the bounding rectangle of a port pin dot (`r = 2.6px`).
 */
export function portPinRect(port: PlannedPort): Rect {
  const [px, py] = port.at
  return {
    x: px - PORT_PIN_HALF_PX,
    y: py - PORT_PIN_HALF_PX,
    w: PORT_PIN_HALF_PX * 2,
    h: PORT_PIN_HALF_PX * 2,
  }
}

function port_label_rect_for_side(
  side: Side,
  px: number,
  py: number,
  w: number,
): Rect {
  const h = PORT_LABEL_H
  const table: Record<Side, Rect> = {
    e: { x: px + 2, y: py - 13, w, h },
    w: { x: px - 2 - w, y: py - 13, w, h },
    n: { x: px + 3, y: py - 11, w, h },
    s: { x: px + 3, y: py + 1, w, h },
  }
  return table[side]
}

/**
 * Computes the rendered bounding rectangle of a port pin's monospace text
 * label (`.lf-port-label`, `9px` mono) matching `svg/shapes.ts` layout.
 */
export function portLabelRect(
  port: PlannedPort,
  showLabels = true,
): Rect | undefined {
  const text = resolve_port_label_text(port, showLabels)
  if (!text) return undefined
  const [px, py] = port.at
  const w = Math.ceil(estimateTextWidthPx(text, 9, true) * 1.06) + 4
  return port_label_rect_for_side(port.side, px, py, w)
}

function should_show_part_port_labels(
  part: PlannedPart,
  scenePortLabels: boolean | undefined,
): boolean {
  return (
    scenePortLabels !== false &&
    part.portLabels !== false &&
    part.shape !== 'record' &&
    part.shape !== 'axis'
  )
}

/**
 * Collects bounding rectangles for every declared port pin dot in `parts`.
 */
export function collectPortPinObstacles(
  parts: readonly PlannedPart[],
): Rect[] {
  const out: Rect[] = []
  for (const part of parts) {
    if (part.shape === 'axis') continue
    for (const port of part.ports) out.push(portPinRect(port))
  }
  return out
}

function append_part_port_labels(
  part: PlannedPart,
  scenePortLabels: boolean | undefined,
  out: Rect[],
): void {
  if (!should_show_part_port_labels(part, scenePortLabels)) return
  for (const port of part.ports) {
    const rect = portLabelRect(port, true)
    if (rect) out.push(rect)
  }
}

/**
 * Collects rendered text bounding rectangles for every visible port pin
 * label across `parts`.
 */
export function collectPortLabelObstacles(
  parts: readonly PlannedPart[],
  scenePortLabels?: boolean,
): Rect[] {
  const out: Rect[] = []
  for (const part of parts) {
    append_part_port_labels(part, scenePortLabels, out)
  }
  return out
}

/**
 * Estimates the bounding rectangle of a centered wire label pill at
 * `point`.
 */
export function wirePillRect(
  point: Point,
  label: string | undefined,
): Rect {
  const w = label ? wirePillWidthPx(label) : 24
  const h = 16
  return { x: point[0] - w / 2, y: point[1] - h / 2, w, h }
}

/**
 * Computes the bounding rectangle of a group's top-left header title
 * rendered along `group.rect.y`, accounting for bold weight and glyph
 * halo.
 */
export function groupHeaderRect(group: PlannedPart): Rect | undefined {
  if (!group.label) return undefined
  const w = Math.max(
    24,
    estimateTextWidthPx(group.label, 11, false) * 1.08 + 14,
  )
  return {
    x: group.rect.x + 8,
    y: group.rect.y - GROUP_BORDER_BAND_PX,
    w,
    h: GROUP_BORDER_BAND_PX * 2,
  }
}

/**
 * Computes the bounding rectangle of a group's top-right badge pill
 * rendered centered along `group.rect.y`.
 */
export function groupBadgeRect(group: PlannedPart): Rect | undefined {
  if (!group.badge) return undefined
  const badgeW = badgeWidthPx(group.badge)
  const bx = group.rect.x + group.rect.w - badgeW - 8
  return {
    x: bx - 2,
    y: group.rect.y - GROUP_BORDER_BAND_PX,
    w: badgeW + 4,
    h: GROUP_BORDER_BAND_PX * 2,
  }
}

/**
 * Computes the bounding rectangle of a part's top-right micro-badge pill
 * rendered along `part.rect.y - 7`.
 */
export function nodeBadgeRect(part: PlannedPart): Rect | undefined {
  if (!part.badge || part.isGroup) return undefined
  const badgeW = badgeWidthPx(part.badge)
  const bx = part.rect.x + part.rect.w - badgeW - 6
  return {
    x: bx - 2,
    y: part.rect.y - 8,
    w: badgeW + 4,
    h: 16,
  }
}

/**
 * Computes the bounding rectangle of a dimension's centered label text
 * (including `.lf-dim-label` bold weight and glyph halo), accounting for
 * `-90deg` rotation on vertical dimensions.
 */
export function dimLabelRect(dim: PlannedDim): Rect | undefined {
  if (!dim.label) return undefined
  const w = Math.ceil(
    estimateTextWidthPx(dim.label, 11.5, false) * 1.08 + 14,
  )
  const h = 18
  const [lx, ly] = dim.labelAt
  if (dim.vertical) {
    return { x: lx - h / 2, y: ly - w / 2, w: h, h: w }
  }
  return { x: lx - w / 2, y: ly - h / 2, w, h }
}

/**
 * Computes the bounding rectangle covering a dimension's main stroke and
 * `±4px` slash end-ticks.
 */
export function dimLineBandRect(dim: PlannedDim): Rect {
  const [a, b] = dim.line
  const minX = Math.min(a[0], b[0])
  const maxX = Math.max(a[0], b[0])
  const minY = Math.min(a[1], b[1])
  const maxY = Math.max(a[1], b[1])
  return {
    x: minX - 5,
    y: minY - 6,
    w: maxX - minX + 10,
    h: maxY - minY + 12,
  }
}

const NOTE_BADGE_RADIUS = 6

/**
 * Computes the bounding rectangle of a callout note's badge circle and text
 * label anchored at `anchor`. Numbered callouts center their `r = 6` circle
 * directly at `anchor` with text starting at `anchor ± 12`.
 */
export function noteContentRect(
  anchor: Point,
  text: string,
  flip: boolean,
  n?: string,
): Rect {
  const textW = Math.ceil(estimateTextWidthPx(text, 12.5, false) * 1.06)
  const h = 20
  if (n) {
    const r = NOTE_BADGE_RADIUS
    const extent = Math.max(30, 12 + textW + 6)
    const w = r + extent
    const x = flip ? anchor[0] - extent : anchor[0] - r
    return { x, y: anchor[1] - h / 2, w, h }
  }
  const w = Math.max(36, 6 + textW + 6)
  const x = flip ? anchor[0] - w : anchor[0]
  return { x, y: anchor[1] - h / 2, w, h }
}

/**
 * Convenience wrapper computing the bounding rectangle of a
 * {@link PlannedNote}'s rendered badge and label.
 */
export function plannedNoteRect(note: PlannedNote): Rect {
  return noteContentRect(note.anchor, note.text, note.flip, note.n)
}

function format_seq_cond(label: string): string {
  const trimmed = label.trim()
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) return trimmed
  return `[${trimmed}]`
}

function append_divider_rects(
  frame: PlannedSequenceFrame,
  dy: number,
  lbl: string | undefined,
  out: Rect[],
): void {
  out.push({ x: frame.rect.x, y: dy - 3, w: frame.rect.w, h: 6 })
  if (!lbl) return
  const cw = Math.ceil(
    estimateTextWidthPx(format_seq_cond(lbl), 10, true) + 10,
  )
  out.push({ x: frame.rect.x + 6, y: dy + 2, w: cw, h: 18 })
}

function seq_frame_divider_rects(frame: PlannedSequenceFrame): Rect[] {
  const ys = frame.dividerYs ?? []
  const out: Rect[] = []
  for (let i = 0; i < ys.length; i += 1) {
    const dy = ys[i]
    if (dy !== undefined) {
      append_divider_rects(frame, dy, frame.dividerLabels?.[i], out)
    }
  }
  return out
}

/**
 * Computes all rendered chrome rectangles for a `sequence` combined
 * fragment frame: its top-left keyword tab, header `[condition]` text, and
 * every `else` horizontal divider band and `[condition]` text.
 */
export function sequenceFrameChromeRects(
  frame: PlannedSequenceFrame,
): Rect[] {
  const tabW = Math.max(32, estimateTextWidthPx(frame.kind, 9.5, true) + 16)
  const out: Rect[] = [{ x: frame.rect.x, y: frame.rect.y, w: tabW, h: 18 }]
  if (frame.label) {
    const cw = Math.ceil(
      estimateTextWidthPx(format_seq_cond(frame.label), 10, true) + 10,
    )
    out.push({ x: frame.rect.x + tabW + 4, y: frame.rect.y, w: cw, h: 18 })
  }
  out.push(...seq_frame_divider_rects(frame))
  return out
}

function tick_label_rect(
  at: Point,
  label: string,
  vertical: boolean,
): Rect {
  const w = Math.ceil(estimateTextWidthPx(label, 10.5, false) + 8)
  const [px, py] = at
  return vertical
    ? { x: px + 4, y: py - 8, w, h: 16 }
    : { x: px - w / 2, y: py + 8, w, h: 16 }
}

/**
 * Computes bounding rectangles for an `axis` mark's calibrated line and
 * tick labels.
 */
export function markLabelRects(mark: PlannedMark): Rect[] {
  if (mark.kind !== 'axis' || !mark.to) return []
  const [ax, ay] = mark.at
  const [tx, ty] = mark.to
  const vertical = Math.abs(ty - ay) > Math.abs(tx - ax)
  const out: Rect[] = [
    {
      x: Math.min(ax, tx) - 4,
      y: Math.min(ay, ty) - 4,
      w: Math.abs(tx - ax) + 8,
      h: Math.abs(ty - ay) + 8,
    },
  ]
  for (const tick of mark.ticks) {
    if (tick.label) out.push(tick_label_rect(tick.at, tick.label, vertical))
  }
  return out
}

function push_if_rect(out: Rect[], rect: Rect | undefined): void {
  if (rect) out.push(rect)
}

/**
 * Collects all rendered chrome obstacle rectangles across the scene: group
 * top-left headers, group top-right badges, and node top-right badges. Used
 * by the unified collision solver so neither wire segments nor wire label
 * pills slice through headers or badges.
 */
export function collectChromeObstacles(
  parts: readonly PlannedPart[],
  groups: readonly PlannedPart[],
): Rect[] {
  const out: Rect[] = []
  for (const group of groups) {
    push_if_rect(out, groupHeaderRect(group))
    push_if_rect(out, groupBadgeRect(group))
  }
  for (const part of parts) {
    push_if_rect(out, nodeBadgeRect(part))
  }
  return out
}

function group_border_bands(rect: Rect): Rect[] {
  const { x, y, w, h } = rect
  const b = GROUP_BORDER_BAND_PX
  return [
    { x: x - 2, y: y - b, w: w + 4, h: b * 2 },
    { x: x - 2, y: y + h - b, w: w + 4, h: b * 2 },
    { x: x - b, y: y - 2, w: b * 2, h: h + 4 },
    { x: x + w - b, y: y - 2, w: b * 2, h: h + 4 },
  ]
}

/**
 * Returns all forbidden wire-label bounding rectangles for a group:
 * top/bottom/left/right `±10px` border bands (unless borderless) plus its
 * header title and top-right badge rects when present.
 */
export function groupLabelObstacles(group: PlannedPart): Rect[] {
  const out = group.border === 'none' ? [] : group_border_bands(group.rect)
  const header = groupHeaderRect(group)
  if (header) out.push(header)
  const badge = groupBadgeRect(group)
  if (badge) out.push(badge)
  return out
}

/**
 * Returns `true` when segment `a -> b` enters or rides within `clearance`
 * pixels of `rect`'s boundary (preventing wires from riding collinearly
 * along non-ancestor group frames).
 */
export function segmentNearRectBorder(
  a: Point,
  b: Point,
  rect: Rect,
  clearance = 6,
): boolean {
  return segmentIntersectsRect(a, b, inflateRect(rect, clearance), 0.1)
}

function is_near_either_edge(
  coord: number,
  lo: number,
  hi: number,
  clearance: number,
): boolean {
  return (
    Math.abs(coord - lo) < clearance || Math.abs(coord - hi) < clearance
  )
}

function vertical_rides_rect_border(
  a: Point,
  b: Point,
  rect: Rect,
  clearance: number,
): boolean {
  if (!is_near_either_edge(a[0], rect.x, rect.x + rect.w, clearance)) {
    return false
  }
  return ranges_overlap(
    a[1],
    b[1],
    rect.y - clearance,
    rect.y + rect.h + clearance,
    0,
  )
}

function horizontal_rides_rect_border(
  a: Point,
  b: Point,
  rect: Rect,
  clearance: number,
): boolean {
  if (!is_near_either_edge(a[1], rect.y, rect.y + rect.h, clearance)) {
    return false
  }
  return ranges_overlap(
    a[0],
    b[0],
    rect.x - clearance,
    rect.x + rect.w + clearance,
    0,
  )
}

/**
 * Returns `true` when an orthogonal segment `a -> b` runs parallel within
 * `clearance` pixels of any border edge of `rect` while overlapping that
 * edge's span. Perpendicular 90° border crossings return `false`.
 */
export function segmentRidesRectBorder(
  a: Point,
  b: Point,
  rect: Rect,
  clearance = 14,
): boolean {
  if (Math.abs(a[0] - b[0]) <= 0.5) {
    return vertical_rides_rect_border(a, b, rect, clearance)
  }
  if (Math.abs(a[1] - b[1]) <= 0.5) {
    return horizontal_rides_rect_border(a, b, rect, clearance)
  }
  return false
}

function vertical_rides_part_edge(
  a: Point,
  b: Point,
  rect: Rect,
  clearance: number,
): boolean {
  if (!is_near_either_edge(a[0], rect.x, rect.x + rect.w, clearance)) {
    return false
  }
  return ranges_overlap(a[1], b[1], rect.y, rect.y + rect.h, 0.5)
}

function horizontal_rides_part_edge(
  a: Point,
  b: Point,
  rect: Rect,
  clearance: number,
): boolean {
  if (!is_near_either_edge(a[1], rect.y, rect.y + rect.h, clearance)) {
    return false
  }
  return ranges_overlap(a[0], b[0], rect.x, rect.x + rect.w, 0.5)
}

/**
 * Returns `true` when an orthogonal segment `a -> b` runs parallel within
 * `clearance` pixels of any edge of a part body `rect` while strictly
 * overlapping that edge's interior span (preventing border-riding without
 * false-positiving on perpendicular exits from nearby sibling bars).
 */
export function segmentRidesPartBorder(
  a: Point,
  b: Point,
  rect: Rect,
  clearance = PART_BORDER_CLEARANCE,
): boolean {
  if (Math.abs(a[0] - b[0]) <= 0.5) {
    return vertical_rides_part_edge(a, b, rect, clearance)
  }
  if (Math.abs(a[1] - b[1]) <= 0.5) {
    return horizontal_rides_part_edge(a, b, rect, clearance)
  }
  return false
}

/**
 * Returns `true` when a group (such as a `lanes` overlay `region`)
 * spatially overlaps either wire endpoint rectangle and therefore must not
 * act as an impenetrable non-ancestor obstacle blocking connections to its
 * enclosed parts.
 */
export function groupEnclosesEndpoint(
  groupRect: Rect,
  fromRect: Rect | undefined,
  toRect: Rect | undefined,
): boolean {
  if (fromRect && rectsOverlap(groupRect, fromRect, 0.5)) return true
  return Boolean(toRect && rectsOverlap(groupRect, toRect, 0.5))
}

function orient_2d(a: Point, b: Point, c: Point): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

function shares_endpoint(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point,
): boolean {
  return (
    distance(a1, b1) < 1 ||
    distance(a1, b2) < 1 ||
    distance(a2, b1) < 1 ||
    distance(a2, b2) < 1
  )
}

function same_coord(a: number, b: number, c: number, d: number): boolean {
  return Math.abs(a - c) < 1 && Math.abs(b - d) < 1
}

function collinear_segments_overlap(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point,
): boolean {
  const sameX = same_coord(a1[0], a2[0], b1[0], b2[0])
  if (sameX) return ranges_overlap(a1[1], a2[1], b1[1], b2[1], 0.5)
  const sameY = same_coord(a1[1], a2[1], b1[1], b2[1])
  return sameY && ranges_overlap(a1[0], a2[0], b1[0], b2[0], 0.5)
}

function strict_segments_cross(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point,
): boolean {
  const o1 = orient_2d(a1, a2, b1)
  const o2 = orient_2d(a1, a2, b2)
  const o3 = orient_2d(b1, b2, a1)
  const o4 = orient_2d(b1, b2, a2)
  return o1 * o2 < -0.5 && o3 * o4 < -0.5
}

/**
 * Returns `true` when two interior line segments strictly cross or overlap
 * collinearly (ignoring shared start/end port points).
 */
export function segmentsCross(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point,
): boolean {
  if (shares_endpoint(a1, a2, b1, b2)) return false
  if (strict_segments_cross(a1, a2, b1, b2)) return true
  const collinear =
    Math.abs(orient_2d(a1, a2, b1)) < 1 &&
    Math.abs(orient_2d(a1, a2, b2)) < 1
  return collinear && collinear_segments_overlap(a1, a2, b1, b2)
}

/**
 * Removes redundant consecutive duplicate or collinear points from a
 * polyline.
 */
export function simplifyPolyline(points: readonly Point[]): Point[] {
  if (points.length <= 2) return [...points]
  const deduped = dedupe_points(points)
  return drop_collinear(deduped)
}

function dedupe_points(points: readonly Point[]): Point[] {
  const out: Point[] = []
  for (const pt of points) {
    const prev = out.at(-1)
    if (!prev || distance(prev, pt) > 0.01) {
      out.push(pt)
    }
  }
  return out
}

function is_collinear(a: Point, b: Point, c: Point): boolean {
  const sameX = Math.abs(a[0] - b[0]) < 0.01 && Math.abs(b[0] - c[0]) < 0.01
  const sameY = Math.abs(a[1] - b[1]) < 0.01 && Math.abs(b[1] - c[1]) < 0.01
  return sameX || sameY
}

function push_if_corner(
  out: Point[],
  curr: Point | undefined,
  next: Point | undefined,
): void {
  const prev = out.at(-1)
  if (prev && curr && next && !is_collinear(prev, curr, next)) {
    out.push(curr)
  }
}

function collect_non_collinear(
  points: readonly Point[],
  first: Point,
): Point[] {
  const out: Point[] = [first]
  for (let i = 1; i < points.length - 1; i += 1) {
    push_if_corner(out, points[i], points[i + 1])
  }
  return out
}

function drop_collinear(points: readonly Point[]): Point[] {
  const [first] = points
  if (!first || points.length <= 2) return [...points]
  const out = collect_non_collinear(points, first)
  const last = points.at(-1)
  if (last) out.push(last)
  return out
}

function segment_angle_deg(a: Point, b: Point): number {
  return round((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI)
}

function total_segments_length(
  segments: readonly (readonly [Point, Point])[],
): number {
  let total = 0
  for (const [a, b] of segments) total += distance(a, b)
  return total
}

function walk_segments_to_target(
  segments: readonly (readonly [Point, Point])[],
  half: number,
): { readonly at: Point; readonly angle: number } | undefined {
  let walked = 0
  for (const [a, b] of segments) {
    const len = distance(a, b)
    if (walked + len >= half && len > 1e-6) {
      return {
        at: lerp(a, b, (half - walked) / len),
        angle: segment_angle_deg(a, b),
      }
    }
    walked += len
  }
  return undefined
}

/**
 * Computes the exact arc-length midpoint and tangent angle (in degrees)
 * along a sequence of line segments.
 */
export function segmentsMidpoint(
  segments: readonly (readonly [Point, Point])[],
): { readonly at: Point; readonly angle: number } | undefined {
  const total = total_segments_length(segments)
  if (total <= 1e-6) return undefined
  const found = walk_segments_to_target(segments, total / 2)
  if (found) return found
  const last = segments.at(-1)
  return last
    ? {
        at: lerp(last[0], last[1], 0.5),
        angle: segment_angle_deg(last[0], last[1]),
      }
    : undefined
}
