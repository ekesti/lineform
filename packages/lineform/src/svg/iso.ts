/**
 * Unified 2.5D isometric projection, 3-face extrusion
 * (`wall=solid|dots|layered`), upright `xz`/`yz` back-extrusion, and
 * isometric elevation shadows for Lineform.
 */

import type { IsoPlane, PlannedPart, Point, Rect, WallStyle } from '../ir'
import { COS, ISO_STORE_LIFT, SIN, UNIT } from '../route/geom'
import { escapeXml, fmt } from './escape'

/**
 * Default corner radius (in plane pixels) for isometric plates and boxes.
 */
export const ISO_SLAB_RADIUS = 6

/**
 * Maximum corner radius (in plane pixels) for raised 2.5D isometric `store`
 * drums/capsules.
 */
export const ISO_STORE_MAX_RADIUS = 16

/**
 * Upward 2.5D extrusion lift (in screen pixels) for isometric `store`
 * volumes sitting on top of a plate (`ISO_STORE_LIFT * UNIT = 10px`).
 */
export const ISO_STORE_LIFT_PX = ISO_STORE_LIFT * UNIT

const ARC_CTRL = Math.SQRT2 - 1

/**
 * Parameters describing a unified 2.5D isometric slab or lifted volume
 * extrusion.
 */
export interface IsoExtrusionSpec {
  readonly rect: Rect
  readonly plane: string
  readonly radius: number
  readonly dropY?: number
  readonly liftY?: number
  readonly doubleBand?: boolean
  readonly wall?: WallStyle
  readonly threeFace?: boolean
  readonly prefix?: string
  readonly planeOrientation?: IsoPlane
}

/* ---------- 2D Affine Transform Parser ----------------------------------- */

type _Matrix2D = readonly [number, number, number, number, number, number]

const IDENTITY_MATRIX: _Matrix2D = [1, 0, 0, 1, 0, 0]

function mul_matrix(m1: _Matrix2D, m2: _Matrix2D): _Matrix2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ]
}

function rotate_matrix(deg: number): _Matrix2D {
  const rad = (deg * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  return [cos, sin, -sin, cos, 0, 0]
}

function affine_matrix(nums: readonly number[]): _Matrix2D {
  return nums.length >= 6
    ? [
        nums[0] as number,
        nums[1] as number,
        nums[2] as number,
        nums[3] as number,
        nums[4] as number,
        nums[5] as number,
      ]
    : IDENTITY_MATRIX
}

const MATRIX_PARSERS: Readonly<
  Record<string, (nums: readonly number[]) => _Matrix2D>
> = {
  translate: (n) => [1, 0, 0, 1, n[0] ?? 0, n[1] ?? 0],
  scale: (n) => [n[0] ?? 1, 0, 0, n[1] ?? n[0] ?? 1, 0, 0],
  rotate: (n) => rotate_matrix(n[0] ?? 0),
  matrix: affine_matrix,
}

function token_to_matrix(name: string, nums: readonly number[]): _Matrix2D {
  const fn = MATRIX_PARSERS[name]
  return fn ? fn(nums) : IDENTITY_MATRIX
}

function parse_plane_matrix(plane: string): _Matrix2D {
  let mat: _Matrix2D = IDENTITY_MATRIX
  const re = /([a-zA-Z]+)\(([^)]+)\)/g
  let match = re.exec(plane)
  while (match !== null) {
    const name = match[1] ?? ''
    const nums = (match[2] ?? '')
      .trim()
      .split(/[\s,]+/)
      .map(Number)
    mat = mul_matrix(mat, token_to_matrix(name, nums))
    match = re.exec(plane)
  }
  return mat
}

function project_point(mat: _Matrix2D, u: number, v: number): Point {
  return [
    mat[0] * u + mat[2] * v + mat[4],
    mat[1] * u + mat[3] * v + mat[5],
  ]
}

/**
 * Parses an SVG `transform` string (`translate`, `matrix`, `scale`,
 * `rotate`) into a point projector `(u, v) => [screenX, screenY]`.
 */
export function parsePlaneTransform(
  plane: string,
): (u: number, v: number) => Point {
  const mat = parse_plane_matrix(plane)
  return (u: number, v: number): Point => project_point(mat, u, v)
}

function is_upright_matrix(plane: string): boolean {
  const mat = parse_plane_matrix(plane)
  return Math.abs(mat[2]) < 0.02 && Math.abs(mat[3] - 1) < 0.02
}

/**
 * Detects whether a plane transform or explicit orientation represents an
 * upright vertical isometric plane (`xz` or `yz`).
 */
export function isUprightIsoPlane(
  planeOrientation: IsoPlane | undefined,
  plane: string | undefined,
): boolean {
  if (planeOrientation !== undefined) return planeOrientation !== 'xy'
  return plane ? is_upright_matrix(plane) : false
}

/* ---------- Tangent-Continuous 2.5D Isometric Extrusion ------------------ */

function unit_x_gradient(mat: _Matrix2D): Point {
  const [a, , c] = mat
  const len = Math.hypot(a, c)
  return len > 1e-6 ? [a / len, c / len] : [1, 0]
}

function extreme_corner(
  rect: Rect,
  r: number,
  signA: number,
  signC: number,
): Point {
  const uc = signA >= 0 ? rect.x + rect.w - r : rect.x + r
  const vc = signC >= 0 ? rect.y + rect.h - r : rect.y + r
  return [uc, vc]
}

function iso_tangents(
  rect: Rect,
  mat: _Matrix2D,
  r: number,
): { readonly left: Point; readonly right: Point } {
  const [gx, gy] = unit_x_gradient(mat)
  const [minUc, minVc] = extreme_corner(rect, r, -mat[0], -mat[2])
  const [maxUc, maxVc] = extreme_corner(rect, r, mat[0], mat[2])
  return {
    left: project_point(mat, minUc - r * gx, minVc - r * gy),
    right: project_point(mat, maxUc + r * gx, maxVc + r * gy),
  }
}

function iso_wall_quad_path(
  left: Point,
  right: Point,
  topDy: number,
  bottomDy: number,
): string {
  return [
    `M ${fmt(left[0])} ${fmt(left[1] + topDy)}`,
    `L ${fmt(right[0])} ${fmt(right[1] + topDy)}`,
    `V ${fmt(right[1] + bottomDy)}`,
    `L ${fmt(left[0])} ${fmt(left[1] + bottomDy)}`,
    'Z',
  ].join(' ')
}

function iso_edge_lines_path(
  left: Point,
  right: Point,
  topDy: number,
  bottomDy: number,
): string {
  return `M ${fmt(left[0])} ${fmt(left[1] + topDy)} V ${fmt(left[1] + bottomDy)} M ${fmt(right[0])} ${fmt(right[1] + topDy)} V ${fmt(right[1] + bottomDy)}`
}

function render_plane_rect(
  rect: Rect,
  plane: string,
  r: number,
  dy: number,
  cls: string,
): string {
  const { x, y, w, h } = rect
  const el = `<rect class="${cls}" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(r)}" />`
  const inner = `<g transform="${escapeXml(plane)}">${el}</g>`
  return dy === 0
    ? inner
    : `<g transform="translate(0 ${fmt(dy)})">${inner}</g>`
}

function extrusion_span(
  spec: IsoExtrusionSpec,
): { readonly topDy: number; readonly bottomDy: number } | undefined {
  if (spec.liftY && spec.liftY > 0) {
    return { topDy: -spec.liftY, bottomDy: 0 }
  }
  if (spec.dropY && spec.dropY > 0) {
    return { topDy: 0, bottomDy: spec.dropY }
  }
  return undefined
}

/* ---------- 3-Face & Textured XY Wall Geometry --------------------------- */

interface _FrontCurvePoints {
  readonly left: Point
  readonly blCtrl: Point
  readonly blEnd: Point
  readonly flStart: Point
  readonly flCtrl: Point
  readonly front: Point
  readonly frCtrl: Point
  readonly frEnd: Point
  readonly trStart: Point
  readonly trCtrl: Point
  readonly right: Point
}

function build_front_curve_points(
  rect: Rect,
  mat: _Matrix2D,
  r: number,
): _FrontCurvePoints {
  const { x, y, w, h } = rect
  const x2 = x + w
  const y2 = y + h
  const d = r * Math.SQRT1_2
  const k = r * ARC_CTRL
  return {
    left: project_point(mat, x + r - d, y2 - r + d),
    blCtrl: project_point(mat, x + r - k, y2),
    blEnd: project_point(mat, x + r, y2),
    flStart: project_point(mat, x2 - r, y2),
    flCtrl: project_point(mat, x2 - r + k, y2),
    front: project_point(mat, x2 - r + d, y2 - r + d),
    frCtrl: project_point(mat, x2, y2 - r + k),
    frEnd: project_point(mat, x2, y2 - r),
    trStart: project_point(mat, x2, y + r),
    trCtrl: project_point(mat, x2, y + r - k),
    right: project_point(mat, x2 - r + d, y + r - d),
  }
}

function pt_dy(pt: Point, dy: number): string {
  return `${fmt(pt[0])} ${fmt(pt[1] + dy)}`
}

function left_curve_segments(
  pts: _FrontCurvePoints,
  r: number,
  dy: number,
  reverse: boolean,
): string {
  if (r <= 0.5) {
    return reverse
      ? `L ${pt_dy(pts.left, dy)}`
      : `L ${pt_dy(pts.front, dy)}`
  }
  if (reverse) {
    return `Q ${pt_dy(pts.flCtrl, dy)} ${pt_dy(pts.flStart, dy)} L ${pt_dy(pts.blEnd, dy)} Q ${pt_dy(pts.blCtrl, dy)} ${pt_dy(pts.left, dy)}`
  }
  return `Q ${pt_dy(pts.blCtrl, dy)} ${pt_dy(pts.blEnd, dy)} L ${pt_dy(pts.flStart, dy)} Q ${pt_dy(pts.flCtrl, dy)} ${pt_dy(pts.front, dy)}`
}

function right_curve_segments(
  pts: _FrontCurvePoints,
  r: number,
  dy: number,
  reverse: boolean,
): string {
  if (r <= 0.5) {
    return reverse
      ? `L ${pt_dy(pts.front, dy)}`
      : `L ${pt_dy(pts.right, dy)}`
  }
  if (reverse) {
    return `Q ${pt_dy(pts.trCtrl, dy)} ${pt_dy(pts.trStart, dy)} L ${pt_dy(pts.frEnd, dy)} Q ${pt_dy(pts.frCtrl, dy)} ${pt_dy(pts.front, dy)}`
  }
  return `Q ${pt_dy(pts.frCtrl, dy)} ${pt_dy(pts.frEnd, dy)} L ${pt_dy(pts.trStart, dy)} Q ${pt_dy(pts.trCtrl, dy)} ${pt_dy(pts.right, dy)}`
}

function build_left_wall_path(
  pts: _FrontCurvePoints,
  r: number,
  topDy: number,
  bottomDy: number,
): string {
  return [
    `M ${pt_dy(pts.left, topDy)}`,
    left_curve_segments(pts, r, topDy, false),
    `V ${fmt(pts.front[1] + bottomDy)}`,
    left_curve_segments(pts, r, bottomDy, true),
    'Z',
  ].join(' ')
}

function build_right_wall_path(
  pts: _FrontCurvePoints,
  r: number,
  topDy: number,
  bottomDy: number,
): string {
  return [
    `M ${pt_dy(pts.front, topDy)}`,
    right_curve_segments(pts, r, topDy, false),
    `V ${fmt(pts.right[1] + bottomDy)}`,
    right_curve_segments(pts, r, bottomDy, true),
    'Z',
  ].join(' ')
}

function build_strata_curve_path(
  pts: _FrontCurvePoints,
  r: number,
  dy: number,
): string {
  return [
    `M ${pt_dy(pts.left, dy)}`,
    left_curve_segments(pts, r, dy, false),
    right_curve_segments(pts, r, dy, false),
  ].join(' ')
}

function render_layered_strata_lines(
  pts: _FrontCurvePoints,
  r: number,
  topDy: number,
  bottomDy: number,
): string {
  const height = bottomDy - topDy
  if (height < 8) return ''
  const count = Math.max(2, Math.min(8, Math.floor(height / 7)))
  const step = height / (count + 1)
  const paths: string[] = []
  for (let i = 1; i <= count; i += 1) {
    paths.push(build_strata_curve_path(pts, r, topDy + step * i))
  }
  return `<path class="lf-slab-layer-line" d="${paths.join(' ')}" />`
}

function render_dots_wall_overlay(
  leftD: string,
  rightD: string,
  prefix: string | undefined,
): string {
  if (!prefix) return ''
  const fillUrl = `url(#${prefix}-dots)`
  return `<path class="lf-wall-dots" d="${leftD}" fill="${fillUrl}" /><path class="lf-wall-dots" d="${rightD}" fill="${fillUrl}" />`
}

function render_three_face_walls(
  spec: IsoExtrusionSpec,
  mat: _Matrix2D,
  r: number,
  topDy: number,
  bottomDy: number,
): string {
  const pts = build_front_curve_points(spec.rect, mat, r)
  const leftD = build_left_wall_path(pts, r, topDy, bottomDy)
  const rightD = build_right_wall_path(pts, r, topDy, bottomDy)
  const base = `<path class="lf-slab-wall is-wall-left" d="${leftD}" /><path class="lf-slab-wall is-wall-right" d="${rightD}" />`
  const finish =
    spec.wall === 'dots'
      ? render_dots_wall_overlay(leftD, rightD, spec.prefix)
      : spec.wall === 'layered'
        ? render_layered_strata_lines(pts, r, topDy, bottomDy)
        : ''
  const crease =
    r <= 8
      ? `<path class="lf-slab-crease" d="M ${pt_dy(pts.front, topDy)} V ${fmt(pts.front[1] + bottomDy)}" />`
      : ''
  return `${base}${finish}${crease}`
}

function render_extrusion_wall(
  spec: IsoExtrusionSpec,
  mat: _Matrix2D,
  r: number,
  left: Point,
  right: Point,
  topDy: number,
  bottomDy: number,
): string {
  if (spec.wall !== undefined || spec.threeFace) {
    return render_three_face_walls(spec, mat, r, topDy, bottomDy)
  }
  if (!spec.doubleBand) {
    return `<path class="lf-slab-wall" d="${iso_wall_quad_path(left, right, topDy, bottomDy)}" />`
  }
  const midDy = (topDy + bottomDy) / 2
  const lower = `<path class="lf-slab-wall" d="${iso_wall_quad_path(left, right, midDy, bottomDy)}" />`
  const band = render_plane_rect(
    spec.rect,
    spec.plane,
    r,
    midDy,
    'lf-slab lf-iso-band',
  )
  const upper = `<path class="lf-slab-wall" d="${iso_wall_quad_path(left, right, topDy, midDy)}" />`
  return `${lower}${band}${upper}`
}

/* ---------- Upright XZ / YZ Back-Extrusion ------------------------------- */

function quad_path(a: Point, b: Point, c: Point, d: Point): string {
  return `M ${fmt(a[0])} ${fmt(a[1])} L ${fmt(b[0])} ${fmt(b[1])} L ${fmt(c[0])} ${fmt(c[1])} L ${fmt(d[0])} ${fmt(d[1])} Z`
}

function offset_pt(pt: Point, dx: number, dy: number): Point {
  return [pt[0] + dx, pt[1] + dy]
}

function resolve_upright_kind(
  planeOrientation: IsoPlane | undefined,
  mat: _Matrix2D,
): 'xz' | 'yz' {
  if (planeOrientation === 'xz' || planeOrientation === 'yz') {
    return planeOrientation
  }
  return mat[1] >= 0 ? 'xz' : 'yz'
}

function render_upright_extrusion(
  part: PlannedPart,
  plane: string,
  depthPx: number,
  prefix: string | undefined,
): string {
  const mat = parse_plane_matrix(plane)
  const kind = resolve_upright_kind(part.planeOrientation, mat)
  const dx = (kind === 'xz' ? COS : -COS) * depthPx
  const dy = -SIN * depthPx
  const { x, y, w, h } = part.rect
  const tl = project_point(mat, x, y)
  const tr = project_point(mat, x + w, y)
  const br = project_point(mat, x + w, y + h)
  const bl = project_point(mat, x, y + h)
  const topD = quad_path(
    tl,
    tr,
    offset_pt(tr, dx, dy),
    offset_pt(tl, dx, dy),
  )
  const sideD =
    kind === 'xz'
      ? quad_path(tr, br, offset_pt(br, dx, dy), offset_pt(tr, dx, dy))
      : quad_path(tl, bl, offset_pt(bl, dx, dy), offset_pt(tl, dx, dy))
  const dots =
    part.wall === 'dots' && prefix
      ? render_dots_wall_overlay(topD, sideD, prefix)
      : ''
  return `<path class="lf-slab-wall is-wall-left" d="${topD}" /><path class="lf-slab-wall is-wall-right" d="${sideD}" />${dots}<path class="lf-slab-edge" d="${topD} ${sideD}" />`
}

/**
 * Renders a unified, tangent-continuous 2.5D isometric extrusion for any
 * rounded rectangle on `spec.plane` — either downward (`dropY > 0` for
 * plates and elevated boxes) or upward (`liftY > 0` for volumetric child
 * shapes such as `store` drums sitting on top of a plate).
 */
export function renderIsoExtrusion(spec: IsoExtrusionSpec): string {
  const span = extrusion_span(spec)
  if (!span) return ''
  const { rect, plane } = spec
  const r = Math.min(spec.radius, rect.w / 2, rect.h / 2)
  const mat = parse_plane_matrix(plane)
  const { left, right } = iso_tangents(rect, mat, r)
  const bottom = render_plane_rect(rect, plane, r, span.bottomDy, 'lf-slab')
  const wall = render_extrusion_wall(
    spec,
    mat,
    r,
    left,
    right,
    span.topDy,
    span.bottomDy,
  )
  const edges = `<path class="lf-slab-edge" d="${iso_edge_lines_path(left, right, span.topDy, span.bottomDy)}" />`
  return `${bottom}${wall}${edges}`
}

/**
 * Returns the matched isometric corner radius (in plane pixels) for a
 * {@link PlannedPart} — honoring explicit `radius` overrides (`sharp`,
 * `pill`, or numeric px), stadium/drum rounding for `store`, and crisp slab
 * rounding for all other isometric shapes.
 */
export function isoCornerRadius(part: PlannedPart): number {
  const halfMin = Math.min(part.rect.w, part.rect.h) / 2
  if (part.radius === 'sharp') return 0
  if (part.radius === 'pill') return halfMin
  if (typeof part.radius === 'number') {
    return Math.max(0, Math.min(part.radius, halfMin))
  }
  const maxR =
    part.shape === 'store' ? ISO_STORE_MAX_RADIUS : ISO_SLAB_RADIUS
  return Math.min(maxR, halfMin)
}

/**
 * Returns the upward screen-space 2.5D lift (in pixels) for an isometric
 * part sitting on top of a plane (`10px` for `store`, `0` otherwise).
 */
export function isoPartLiftPx(part: PlannedPart): number {
  return part.plane && part.shape === 'store' ? ISO_STORE_LIFT_PX : 0
}

/**
 * Wraps plane-local SVG content inside its unified isometric affine
 * transform (plus optional vertical upward lift for volumetric child
 * shapes).
 */
export function wrapIsoPlane(
  content: string,
  plane: string | undefined,
  liftY = 0,
): string {
  if (!plane) return content
  const projected = `<g transform="${escapeXml(plane)}">${content}</g>`
  return liftY > 0
    ? `<g transform="translate(0 ${fmt(-liftY)})">${projected}</g>`
    : projected
}

function resolve_xy_drop_px(part: PlannedPart): number {
  if (part.drop !== undefined && part.drop > 0) return part.drop
  if (part.depth !== undefined && part.depth > 0) return part.depth * UNIT
  return 0
}

function iso_shadow_paint(
  shadow: 'dots' | 'soft',
  prefix: string,
): { readonly cls: string; readonly paint: string } {
  return shadow === 'dots'
    ? { cls: 'lf-shadow is-dots', paint: ` fill="url(#${prefix}-dots)"` }
    : {
        cls: 'lf-shadow is-soft',
        paint: ` filter="url(#${prefix}-shadow-soft)"`,
      }
}

function iso_shadow_drop(part: PlannedPart): number {
  return isUprightIsoPlane(part.planeOrientation, part.plane)
    ? 0
    : resolve_xy_drop_px(part)
}

/**
 * Renders an isometric elevation shadow (`shadow=dots|soft`) beneath a part
 * carrying `part.plane`.
 */
export function renderIsoShadow(part: PlannedPart, prefix: string): string {
  if (!part.plane || !part.shadow || part.shadow === 'none') return ''
  const dy = iso_shadow_drop(part) + 6
  const { x, y, w, h } = part.rect
  const r = isoCornerRadius(part)
  const { cls, paint } = iso_shadow_paint(part.shadow, prefix)
  const rectEl = `<rect class="${cls}" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(r)}"${paint} />`
  return `<g transform="translate(4 ${fmt(dy)})" aria-hidden="true">${wrapIsoPlane(rectEl, part.plane)}</g>`
}

function render_upright_slab(
  part: PlannedPart,
  plane: string,
  prefix: string | undefined,
): string {
  const depthPx = part.depth && part.depth > 0 ? part.depth * UNIT : 0
  return depthPx > 0
    ? render_upright_extrusion(part, plane, depthPx, prefix)
    : ''
}

function render_xy_slab(
  part: PlannedPart,
  plane: string,
  prefix: string | undefined,
): string {
  const dropY = resolve_xy_drop_px(part)
  if (dropY <= 0) return ''
  return renderIsoExtrusion({
    rect: part.rect,
    plane,
    radius: isoCornerRadius(part),
    dropY,
    wall: part.wall,
    threeFace: part.depth !== undefined || part.wall !== undefined,
    prefix,
  })
}

/**
 * Renders the 2.5D extruded side walls for any isometric {@link PlannedPart}
 * carrying `part.plane` — upward drum walls with a mid-wall ring band for
 * `store`, thin back-extruded edge walls for upright `xz`/`yz` planes with
 * `depth`, and downward slab or 3-face/textured walls for `xy` plates and
 * elevated boxes.
 */
export function renderIsoSlab(part: PlannedPart, prefix?: string): string {
  if (!part.plane) return ''
  if (isUprightIsoPlane(part.planeOrientation, part.plane)) {
    return render_upright_slab(part, part.plane, prefix)
  }
  if (part.shape === 'store') {
    return renderIsoExtrusion({
      rect: part.rect,
      plane: part.plane,
      radius: isoCornerRadius(part),
      liftY: ISO_STORE_LIFT_PX,
      doubleBand: true,
      wall: part.wall,
      prefix,
    })
  }
  return render_xy_slab(part, part.plane, prefix)
}
