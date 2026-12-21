/**
 * Unified 2.5D isometric projection and extrusion pipeline for Blueprint.
 *
 * Every shape carrying `part.plane` renders strictly through its isometric
 * affine transform matrix — zero screen-space 0° bypasses — with shared
 * tangent-continuous downward slab (`dropY`) and upward raised drum/block
 * (`liftY`) 2.5D extrusion walls and optional mid-wall ring bands.
 */

import type { PlannedPart, Point, Rect } from '../ir'
import { ISO_STORE_LIFT, UNIT } from '../route/geom'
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

function render_extrusion_wall(
  spec: IsoExtrusionSpec,
  r: number,
  left: Point,
  right: Point,
  topDy: number,
  bottomDy: number,
): string {
  if (!spec.doubleBand) {
    return `<path class="bp-slab-wall" d="${iso_wall_quad_path(left, right, topDy, bottomDy)}" />`
  }
  const midDy = (topDy + bottomDy) / 2
  const lower = `<path class="bp-slab-wall" d="${iso_wall_quad_path(left, right, midDy, bottomDy)}" />`
  const band = render_plane_rect(
    spec.rect,
    spec.plane,
    r,
    midDy,
    'bp-slab bp-iso-band',
  )
  const upper = `<path class="bp-slab-wall" d="${iso_wall_quad_path(left, right, topDy, midDy)}" />`
  return `${lower}${band}${upper}`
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
  const { left, right } = iso_tangents(rect, parse_plane_matrix(plane), r)
  const bottom = render_plane_rect(rect, plane, r, span.bottomDy, 'bp-slab')
  const wall = render_extrusion_wall(
    spec,
    r,
    left,
    right,
    span.topDy,
    span.bottomDy,
  )
  const edges = `<path class="bp-slab-edge" d="${iso_edge_lines_path(left, right, span.topDy, span.bottomDy)}" />`
  return `${bottom}${wall}${edges}`
}

/**
 * Returns the matched isometric corner radius (in plane pixels) for a
 * {@link PlannedPart} — stadium/drum rounding for `store` and crisp slab
 * rounding for all other isometric shapes.
 */
export function isoCornerRadius(part: PlannedPart): number {
  const maxR =
    part.shape === 'store' ? ISO_STORE_MAX_RADIUS : ISO_SLAB_RADIUS
  return Math.min(maxR, part.rect.w / 2, part.rect.h / 2)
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

/**
 * Renders the 2.5D extruded side walls for any isometric {@link PlannedPart}
 * carrying `part.plane` — upward drum walls with a mid-wall ring band for
 * `store`, and downward slab walls for plates and elevated boxes with
 * `part.drop`.
 */
export function renderIsoSlab(part: PlannedPart): string {
  if (!part.plane) return ''
  if (part.shape === 'store') {
    return renderIsoExtrusion({
      rect: part.rect,
      plane: part.plane,
      radius: isoCornerRadius(part),
      liftY: ISO_STORE_LIFT_PX,
      doubleBand: true,
    })
  }
  if (!part.drop) return ''
  return renderIsoExtrusion({
    rect: part.rect,
    plane: part.plane,
    radius: isoCornerRadius(part),
    dropY: part.drop,
  })
}
