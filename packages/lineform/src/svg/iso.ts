/**
 * Unified 2.5D isometric projection, true isometric-matrix-projected 3-face
 * extrusions (`wall=solid|dots|layered`), tangent-continuous upright
 * `xz`/`yz` back-extrusions, and upward volumetric lift for Lineform.
 */

import type { IsoPlane, PlannedPart, Point, Rect, WallStyle } from '../ir'
import { COS, ISO_STORE_LIFT, SIN, UNIT, round } from '../route/geom'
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
  readonly wall?: WallStyle
  readonly threeFace?: boolean
  readonly prefix?: string
  readonly clipKey?: string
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

/* ---------- Generalized Exact Affine Tangent Silhouette ------------------ */

/**
 * Computes the unit plane-local gradient `g = M^T · (-ey, ex)` whose two
 * extreme points on any rounded rectangle have screen-space tangents
 * parallel to the extrusion vector `(ex, ey)`.
 */
function extrusion_normal_gradient(
  mat: _Matrix2D,
  ex: number,
  ey: number,
): Point {
  const gu = mat[1] * ex - mat[0] * ey
  const gv = mat[3] * ex - mat[2] * ey
  const len = Math.hypot(gu, gv)
  return len > 1e-6 ? [gu / len, gv / len] : [1, 0]
}

function extreme_corner(
  rect: Rect,
  r: number,
  signU: number,
  signV: number,
): Point {
  const uc = signU >= 0 ? rect.x + rect.w - r : rect.x + r
  const vc = signV >= 0 ? rect.y + rect.h - r : rect.y + r
  return [uc, vc]
}

/**
 * Exact quadratic Bezier control point for a circular corner arc between
 * unit outward normals `u = (ux, uy)` and `v = (vx, vy)` centered at `(cx,
 * cy)` with radius `r`.
 */
function arc_ctrl(
  cx: number,
  cy: number,
  r: number,
  ux: number,
  uy: number,
  vx: number,
  vy: number,
): Point {
  const scale = r / (1 + ux * vx + uy * vy)
  return [cx + scale * (ux + vx), cy + scale * (uy + vy)]
}

function iso_tangents(
  rect: Rect,
  mat: _Matrix2D,
  r: number,
): { readonly left: Point; readonly right: Point } {
  const [gx, gy] = extrusion_normal_gradient(mat, 0, 1)
  const [leftUc, leftVc] = extreme_corner(rect, r, gx, gy)
  const [rightUc, rightVc] = extreme_corner(rect, r, -gx, -gy)
  return {
    left: project_point(mat, leftUc + r * gx, leftVc + r * gy),
    right: project_point(mat, rightUc - r * gx, rightVc - r * gy),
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

/* ---------- Unified 2-Face Rim Curve Geometry (`xy`, `xz`, `yz`) --------- */

interface _RimCurvePoints {
  readonly start: Point
  readonly c1Ctrl: Point
  readonly c1End: Point
  readonly m1Start: Point
  readonly m1Ctrl: Point
  readonly ridge: Point
  readonly m2Ctrl: Point
  readonly m2End: Point
  readonly c2Start: Point
  readonly c2Ctrl: Point
  readonly end: Point
}

function pt_shift(pt: Point, dx: number, dy: number): string {
  return `${fmt(pt[0] + dx)} ${fmt(pt[1] + dy)}`
}

function project_local(mat: _Matrix2D, pt: Point): Point {
  return project_point(mat, pt[0], pt[1])
}

function build_xy_rim(
  rect: Rect,
  mat: _Matrix2D,
  r: number,
): _RimCurvePoints {
  const [gx, gy] = extrusion_normal_gradient(mat, 0, 1)
  const { x, y, w, h } = rect
  const x2 = x + w
  const y2 = y + h
  const d = r * Math.SQRT1_2
  const blC: Point = [x + r, y2 - r]
  const flC: Point = [x2 - r, y2 - r]
  const trC: Point = [x2 - r, y + r]
  return {
    start: project_point(mat, blC[0] + r * gx, blC[1] + r * gy),
    c1Ctrl: project_local(mat, arc_ctrl(blC[0], blC[1], r, gx, gy, 0, 1)),
    c1End: project_point(mat, x + r, y2),
    m1Start: project_point(mat, x2 - r, y2),
    m1Ctrl: project_local(
      mat,
      arc_ctrl(flC[0], flC[1], r, 0, 1, Math.SQRT1_2, Math.SQRT1_2),
    ),
    ridge: project_point(mat, flC[0] + d, flC[1] + d),
    m2Ctrl: project_local(
      mat,
      arc_ctrl(flC[0], flC[1], r, Math.SQRT1_2, Math.SQRT1_2, 1, 0),
    ),
    m2End: project_point(mat, x2, y2 - r),
    c2Start: project_point(mat, x2, y + r),
    c2Ctrl: project_local(mat, arc_ctrl(trC[0], trC[1], r, 1, 0, -gx, -gy)),
    end: project_point(mat, trC[0] - r * gx, trC[1] - r * gy),
  }
}

function build_xz_rim(
  rect: Rect,
  mat: _Matrix2D,
  r: number,
  ex: number,
  ey: number,
): _RimCurvePoints {
  const [rawGx, rawGy] = extrusion_normal_gradient(mat, ex, ey)
  const gx = Math.abs(rawGx)
  const gy = Math.abs(rawGy)
  const { x, y, w, h } = rect
  const x2 = x + w
  const y2 = y + h
  const d = r * Math.SQRT1_2
  const tlC: Point = [x + r, y + r]
  const trC: Point = [x2 - r, y + r]
  const brC: Point = [x2 - r, y2 - r]
  return {
    start: project_point(mat, tlC[0] - r * gx, tlC[1] - r * gy),
    c1Ctrl: project_local(
      mat,
      arc_ctrl(tlC[0], tlC[1], r, -gx, -gy, 0, -1),
    ),
    c1End: project_point(mat, x + r, y),
    m1Start: project_point(mat, x2 - r, y),
    m1Ctrl: project_local(
      mat,
      arc_ctrl(trC[0], trC[1], r, 0, -1, Math.SQRT1_2, -Math.SQRT1_2),
    ),
    ridge: project_point(mat, trC[0] + d, trC[1] - d),
    m2Ctrl: project_local(
      mat,
      arc_ctrl(trC[0], trC[1], r, Math.SQRT1_2, -Math.SQRT1_2, 1, 0),
    ),
    m2End: project_point(mat, x2, y + r),
    c2Start: project_point(mat, x2, y2 - r),
    c2Ctrl: project_local(mat, arc_ctrl(brC[0], brC[1], r, 1, 0, gx, gy)),
    end: project_point(mat, brC[0] + r * gx, brC[1] + r * gy),
  }
}

function build_yz_rim(
  rect: Rect,
  mat: _Matrix2D,
  r: number,
  ex: number,
  ey: number,
): _RimCurvePoints {
  const [rawGx, rawGy] = extrusion_normal_gradient(mat, ex, ey)
  const gx = Math.abs(rawGx)
  const gy = -Math.abs(rawGy)
  const { x, y, w, h } = rect
  const x2 = x + w
  const y2 = y + h
  const d = r * Math.SQRT1_2
  const trC: Point = [x2 - r, y + r]
  const tlC: Point = [x + r, y + r]
  const blC: Point = [x + r, y2 - r]
  return {
    start: project_point(mat, trC[0] + r * gx, trC[1] + r * gy),
    c1Ctrl: project_local(mat, arc_ctrl(trC[0], trC[1], r, gx, gy, 0, -1)),
    c1End: project_point(mat, x2 - r, y),
    m1Start: project_point(mat, x + r, y),
    m1Ctrl: project_local(
      mat,
      arc_ctrl(tlC[0], tlC[1], r, 0, -1, -Math.SQRT1_2, -Math.SQRT1_2),
    ),
    ridge: project_point(mat, tlC[0] - d, tlC[1] - d),
    m2Ctrl: project_local(
      mat,
      arc_ctrl(tlC[0], tlC[1], r, -Math.SQRT1_2, -Math.SQRT1_2, -1, 0),
    ),
    m2End: project_point(mat, x, y + r),
    c2Start: project_point(mat, x, y2 - r),
    c2Ctrl: project_local(
      mat,
      arc_ctrl(blC[0], blC[1], r, -1, 0, -gx, -gy),
    ),
    end: project_point(mat, blC[0] - r * gx, blC[1] - r * gy),
  }
}

function first_curve_segs(
  pts: _RimCurvePoints,
  r: number,
  dx: number,
  dy: number,
  reverse: boolean,
): string {
  if (r <= 0.5) {
    return reverse
      ? `L ${pt_shift(pts.start, dx, dy)}`
      : `L ${pt_shift(pts.ridge, dx, dy)}`
  }
  if (reverse) {
    return `Q ${pt_shift(pts.m1Ctrl, dx, dy)} ${pt_shift(pts.m1Start, dx, dy)} L ${pt_shift(pts.c1End, dx, dy)} Q ${pt_shift(pts.c1Ctrl, dx, dy)} ${pt_shift(pts.start, dx, dy)}`
  }
  return `Q ${pt_shift(pts.c1Ctrl, dx, dy)} ${pt_shift(pts.c1End, dx, dy)} L ${pt_shift(pts.m1Start, dx, dy)} Q ${pt_shift(pts.m1Ctrl, dx, dy)} ${pt_shift(pts.ridge, dx, dy)}`
}

function second_curve_segs(
  pts: _RimCurvePoints,
  r: number,
  dx: number,
  dy: number,
  reverse: boolean,
): string {
  if (r <= 0.5) {
    return reverse
      ? `L ${pt_shift(pts.ridge, dx, dy)}`
      : `L ${pt_shift(pts.end, dx, dy)}`
  }
  if (reverse) {
    return `Q ${pt_shift(pts.c2Ctrl, dx, dy)} ${pt_shift(pts.c2Start, dx, dy)} L ${pt_shift(pts.m2End, dx, dy)} Q ${pt_shift(pts.m2Ctrl, dx, dy)} ${pt_shift(pts.ridge, dx, dy)}`
  }
  return `Q ${pt_shift(pts.m2Ctrl, dx, dy)} ${pt_shift(pts.m2End, dx, dy)} L ${pt_shift(pts.c2Start, dx, dy)} Q ${pt_shift(pts.c2Ctrl, dx, dy)} ${pt_shift(pts.end, dx, dy)}`
}

function build_face1_path(
  pts: _RimCurvePoints,
  r: number,
  dx0: number,
  dy0: number,
  dx1: number,
  dy1: number,
): string {
  return [
    `M ${pt_shift(pts.start, dx0, dy0)}`,
    first_curve_segs(pts, r, dx0, dy0, false),
    `L ${pt_shift(pts.ridge, dx1, dy1)}`,
    first_curve_segs(pts, r, dx1, dy1, true),
    'Z',
  ].join(' ')
}

function build_face2_path(
  pts: _RimCurvePoints,
  r: number,
  dx0: number,
  dy0: number,
  dx1: number,
  dy1: number,
): string {
  return [
    `M ${pt_shift(pts.ridge, dx0, dy0)}`,
    second_curve_segs(pts, r, dx0, dy0, false),
    `L ${pt_shift(pts.end, dx1, dy1)}`,
    second_curve_segs(pts, r, dx1, dy1, true),
    'Z',
  ].join(' ')
}

function build_rim_curve_path(
  pts: _RimCurvePoints,
  r: number,
  dx: number,
  dy: number,
): string {
  return [
    `M ${pt_shift(pts.start, dx, dy)}`,
    first_curve_segs(pts, r, dx, dy, false),
    second_curve_segs(pts, r, dx, dy, false),
  ].join(' ')
}

function build_upright_edge_path(
  pts: _RimCurvePoints,
  r: number,
  ex: number,
  ey: number,
): string {
  return [
    `M ${pt_shift(pts.start, 0, 0)}`,
    `L ${pt_shift(pts.start, ex, ey)}`,
    first_curve_segs(pts, r, ex, ey, false),
    second_curve_segs(pts, r, ex, ey, false),
    `L ${pt_shift(pts.end, 0, 0)}`,
  ].join(' ')
}

function render_strata_curves(
  pts: _RimCurvePoints,
  r: number,
  dx0: number,
  dy0: number,
  ex: number,
  ey: number,
  spanPx: number,
): string {
  if (spanPx < 8) return ''
  const count = Math.max(2, Math.min(8, Math.floor(spanPx / 7)))
  const paths: string[] = []
  for (let i = 1; i <= count; i += 1) {
    const t = i / (count + 1)
    paths.push(build_rim_curve_path(pts, r, dx0 + ex * t, dy0 + ey * t))
  }
  return `<path class="lf-slab-layer-line" d="${paths.join(' ')}" />`
}

/* ---------- Isometric-Matrix-Projected Wall Dots (`wall=dots`) ----------- */

function sanitize_clip_token(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '-')
}

function resolve_wall_clip_base(
  prefix: string,
  clipKey: string | undefined,
  rect: Rect,
  tag: string,
): string {
  if (clipKey) return `${prefix}-${sanitize_clip_token(clipKey)}-${tag}`
  const sig = `${Math.round(rect.x)}_${Math.round(rect.y)}_${Math.round(rect.w)}_${Math.round(rect.h)}`
  return `${prefix}-${tag}-${sig}`
}

function render_projected_dot_face(
  clipId: string,
  wallD: string,
  transform: string,
  spanW: number,
  spanH: number,
  r: number,
  prefix: string,
  faceCls: string,
): string {
  const pad = Math.ceil(r) + 2
  const rectEl = `<rect class="lf-wall-dots ${faceCls}" x="${fmt(-pad)}" y="${fmt(-pad)}" width="${fmt(spanW + pad * 2)}" height="${fmt(spanH + pad * 2)}" fill="url(#${prefix}-dots)" />`
  return `<clipPath id="${clipId}"><path d="${wallD}" /></clipPath><g clip-path="url(#${clipId})"><g transform="${transform}">${rectEl}</g></g>`
}

function render_xy_dots_overlay(
  spec: IsoExtrusionSpec,
  mat: _Matrix2D,
  r: number,
  leftD: string,
  rightD: string,
  topDy: number,
  bottomDy: number,
): string {
  if (!spec.prefix) return ''
  const { x, y, w, h } = spec.rect
  const wallH = bottomDy - topDy
  const [lx, ly] = project_point(mat, x, y + h)
  const [rx, ry] = project_point(mat, x + w, y + h)
  const c = round(COS)
  const s = round(SIN)
  const ns = round(-SIN)
  const leftMat = `translate(${fmt(lx)} ${fmt(ly + topDy)}) matrix(${c} ${s} 0 1 0 0)`
  const rightMat = `translate(${fmt(rx)} ${fmt(ry + topDy)}) matrix(${c} ${ns} 0 1 0 0)`
  const base = resolve_wall_clip_base(
    spec.prefix,
    spec.clipKey,
    spec.rect,
    'xy',
  )
  const leftFace = render_projected_dot_face(
    `${base}-wl`,
    leftD,
    leftMat,
    w,
    wallH,
    r,
    spec.prefix,
    'is-wall-left',
  )
  const rightFace = render_projected_dot_face(
    `${base}-wr`,
    rightD,
    rightMat,
    h,
    wallH,
    r,
    spec.prefix,
    'is-wall-right',
  )
  return `${leftFace}${rightFace}`
}

function upright_dots_transforms(
  kind: 'xz' | 'yz',
  rect: Rect,
  mat: _Matrix2D,
): { readonly topMat: string; readonly sideMat: string } {
  const c = round(COS)
  const nc = round(-COS)
  const s = round(SIN)
  const ns = round(-SIN)
  const tl = project_point(mat, rect.x, rect.y)
  if (kind === 'xz') {
    const tr = project_point(mat, rect.x + rect.w, rect.y)
    return {
      topMat: `translate(${fmt(tl[0])} ${fmt(tl[1])}) matrix(${c} ${s} ${c} ${ns} 0 0)`,
      sideMat: `translate(${fmt(tr[0])} ${fmt(tr[1])}) matrix(${c} ${ns} 0 1 0 0)`,
    }
  }
  return {
    topMat: `translate(${fmt(tl[0])} ${fmt(tl[1])}) matrix(${c} ${ns} ${nc} ${ns} 0 0)`,
    sideMat: `translate(${fmt(tl[0])} ${fmt(tl[1])}) matrix(${nc} ${ns} 0 1 0 0)`,
  }
}

function render_upright_dots_overlay(
  part: PlannedPart,
  kind: 'xz' | 'yz',
  mat: _Matrix2D,
  r: number,
  depthPx: number,
  topD: string,
  sideD: string,
  prefix: string | undefined,
): string {
  if (!prefix) return ''
  const { topMat, sideMat } = upright_dots_transforms(kind, part.rect, mat)
  const base = resolve_wall_clip_base(prefix, part.key, part.rect, kind)
  const topFace = render_projected_dot_face(
    `${base}-wt`,
    topD,
    topMat,
    part.rect.w,
    depthPx,
    r,
    prefix,
    'is-wall-left',
  )
  const sideFace = render_projected_dot_face(
    `${base}-ws`,
    sideD,
    sideMat,
    depthPx,
    part.rect.h,
    r,
    prefix,
    'is-wall-right',
  )
  return `${topFace}${sideFace}`
}

/* ---------- 3-Face & Textured XY Wall Assembly --------------------------- */

function render_xy_wall_finish(
  spec: IsoExtrusionSpec,
  mat: _Matrix2D,
  pts: _RimCurvePoints,
  r: number,
  leftD: string,
  rightD: string,
  topDy: number,
  bottomDy: number,
): string {
  if (spec.wall === 'dots') {
    return render_xy_dots_overlay(
      spec,
      mat,
      r,
      leftD,
      rightD,
      topDy,
      bottomDy,
    )
  }
  if (spec.wall === 'layered') {
    return render_strata_curves(
      pts,
      r,
      0,
      topDy,
      0,
      bottomDy - topDy,
      bottomDy - topDy,
    )
  }
  return ''
}

function render_three_face_walls(
  spec: IsoExtrusionSpec,
  mat: _Matrix2D,
  r: number,
  topDy: number,
  bottomDy: number,
): string {
  const pts = build_xy_rim(spec.rect, mat, r)
  const leftD = build_face1_path(pts, r, 0, topDy, 0, bottomDy)
  const rightD = build_face2_path(pts, r, 0, topDy, 0, bottomDy)
  const base = `<path class="lf-slab-wall is-wall-left" d="${leftD}" /><path class="lf-slab-wall is-wall-right" d="${rightD}" />`
  const finish = render_xy_wall_finish(
    spec,
    mat,
    pts,
    r,
    leftD,
    rightD,
    topDy,
    bottomDy,
  )
  const crease =
    r <= 8
      ? `<path class="lf-slab-crease" d="M ${pt_shift(pts.ridge, 0, topDy)} V ${fmt(pts.ridge[1] + bottomDy)}" />`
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

/* ---------- Tangent-Continuous Upright XZ / YZ Back-Extrusion ------------ */

function resolve_upright_kind(
  planeOrientation: IsoPlane | undefined,
  mat: _Matrix2D,
): 'xz' | 'yz' {
  if (planeOrientation === 'xz' || planeOrientation === 'yz') {
    return planeOrientation
  }
  return mat[1] >= 0 ? 'xz' : 'yz'
}

function render_upright_finish(
  part: PlannedPart,
  kind: 'xz' | 'yz',
  mat: _Matrix2D,
  pts: _RimCurvePoints,
  r: number,
  depthPx: number,
  ex: number,
  ey: number,
  topD: string,
  sideD: string,
  prefix: string | undefined,
): string {
  if (part.wall === 'dots') {
    return render_upright_dots_overlay(
      part,
      kind,
      mat,
      r,
      depthPx,
      topD,
      sideD,
      prefix,
    )
  }
  if (part.wall === 'layered') {
    return render_strata_curves(pts, r, 0, 0, ex, ey, depthPx)
  }
  return ''
}

function render_upright_extrusion(
  part: PlannedPart,
  plane: string,
  depthPx: number,
  prefix: string | undefined,
): string {
  const mat = parse_plane_matrix(plane)
  const kind = resolve_upright_kind(part.planeOrientation, mat)
  const ex = (kind === 'xz' ? COS : -COS) * depthPx
  const ey = -SIN * depthPx
  const r = isoCornerRadius(part)
  const pts =
    kind === 'xz'
      ? build_xz_rim(part.rect, mat, r, ex, ey)
      : build_yz_rim(part.rect, mat, r, ex, ey)
  const topD = build_face1_path(pts, r, 0, 0, ex, ey)
  const sideD = build_face2_path(pts, r, 0, 0, ex, ey)
  const finish = render_upright_finish(
    part,
    kind,
    mat,
    pts,
    r,
    depthPx,
    ex,
    ey,
    topD,
    sideD,
    prefix,
  )
  const crease =
    r <= 8
      ? `<path class="lf-slab-crease" d="M ${pt_shift(pts.ridge, 0, 0)} L ${pt_shift(pts.ridge, ex, ey)}" />`
      : ''
  const edgeD = build_upright_edge_path(pts, r, ex, ey)
  return `<path class="lf-slab-wall is-wall-left" d="${topD}" /><path class="lf-slab-wall is-wall-right" d="${sideD}" />${finish}${crease}<path class="lf-slab-edge" d="${edgeD}" />`
}

function build_xy_silhouette_edge_path(
  pts: _RimCurvePoints,
  r: number,
  topDy: number,
  bottomDy: number,
): string {
  return [
    `M ${pt_shift(pts.start, 0, topDy)}`,
    `V ${fmt(pts.start[1] + bottomDy)}`,
    first_curve_segs(pts, r, 0, bottomDy, false),
    second_curve_segs(pts, r, 0, bottomDy, false),
    `V ${fmt(pts.end[1] + topDy)}`,
  ].join(' ')
}

function render_xy_edges(
  spec: IsoExtrusionSpec,
  mat: _Matrix2D,
  r: number,
  left: Point,
  right: Point,
  topDy: number,
  bottomDy: number,
): string {
  const d =
    spec.wall !== undefined || spec.threeFace
      ? build_xy_silhouette_edge_path(
          build_xy_rim(spec.rect, mat, r),
          r,
          topDy,
          bottomDy,
        )
      : iso_edge_lines_path(left, right, topDy, bottomDy)
  return `<path class="lf-slab-edge" d="${d}" />`
}

/**
 * Renders a unified, tangent-continuous 2.5D isometric extrusion for any
 * rounded rectangle on `spec.plane` — either downward (`dropY > 0` for
 * plates and thin slabs) or upward (`liftY > 0` for raised 3D volumes such
 * as `store` drums and `depth`/`wall` blocks sitting on floor `z`).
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
  const edges = render_xy_edges(
    spec,
    mat,
    r,
    left,
    right,
    span.topDy,
    span.bottomDy,
  )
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

function positive_num(value: number | undefined): number {
  return value !== undefined && value > 0 ? value : 0
}

function fallback_box_lift_px(part: PlannedPart): number {
  const depth = positive_num(part.depth)
  if (depth > 0) return depth * UNIT
  return part.wall !== undefined ? ISO_STORE_LIFT_PX : 0
}

function fallback_xy_lift_px(part: PlannedPart): number {
  if (positive_num(part.drop) > 0 || part.shape === 'plate') return 0
  if (part.shape === 'store') return ISO_STORE_LIFT_PX
  return fallback_box_lift_px(part)
}

/**
 * Returns the upward screen-space 2.5D lift (in pixels) for an isometric
 * part resting on floor `z` (`part.lift` when explicitly set, `10px` for
 * `store`, or `depth * UNIT` for volumetric `xy` boxes without `drop`).
 */
export function isoPartLiftPx(part: PlannedPart): number {
  if (!part.plane || isUprightIsoPlane(part.planeOrientation, part.plane)) {
    return 0
  }
  if (part.lift !== undefined) return Math.max(0, part.lift)
  return fallback_xy_lift_px(part)
}

/**
 * Wraps plane-local SVG content inside its unified isometric affine
 * transform (plus optional vertical upward lift for volumetric 3D shapes).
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
  const drop = positive_num(part.drop)
  if (drop > 0) return drop
  const depth = positive_num(part.depth)
  return part.shape === 'plate' ? depth * UNIT : 0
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

function render_lifted_xy_volume(
  part: PlannedPart,
  plane: string,
  liftY: number,
  prefix: string | undefined,
): string {
  const isStore = part.shape === 'store'
  const threeFace =
    part.wall !== undefined ||
    (!isStore && (part.depth !== undefined || liftY > 0))
  return renderIsoExtrusion({
    rect: part.rect,
    plane,
    radius: isoCornerRadius(part),
    liftY,
    doubleBand: isStore && part.wall === undefined,
    wall: part.wall,
    threeFace,
    prefix,
    clipKey: part.key,
  })
}

function render_xy_slab(
  part: PlannedPart,
  plane: string,
  prefix: string | undefined,
): string {
  const liftY = isoPartLiftPx(part)
  if (liftY > 0) return render_lifted_xy_volume(part, plane, liftY, prefix)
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
    clipKey: part.key,
  })
}

/**
 * Renders the 2.5D extruded side walls for any isometric {@link PlannedPart}
 * carrying `part.plane` — upward 3-face volumes for lifted `box` blocks and
 * `store` drums, tangent-continuous back-extruded edge walls for upright
 * `xz`/`yz` planes with `depth`, and downward slab or 3-face/textured walls
 * for `xy` plates.
 */
export function renderIsoSlab(part: PlannedPart, prefix?: string): string {
  if (!part.plane) return ''
  if (isUprightIsoPlane(part.planeOrientation, part.plane)) {
    return render_upright_slab(part, part.plane, prefix)
  }
  return render_xy_slab(part, part.plane, prefix)
}
