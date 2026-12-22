/**
 * Smart isometric vertical riser planner and collision auditor:
 *
 * - Projects every isometric part's true label rectangle (front-left exposed
 *   edge for plates and stacked `box` slabs, centered top-face for nested
 *   leaf shapes) into screen-space parallelograms and guarantees vertical
 *   riser shafts and landing pins clear every underlying label.
 * - Minimizes upper-plate slab occlusion (`t_max = min(x1 - u, y1 - v)`) by
 *   preferring unoccluded front-right / front-left rim lanes for slabs and
 *   text-free back/wing landing spots for nested leaf targets.
 * - Nudges even explicit `at=[x, y]` risers minimally when they would land on
 *   a slab or child label, while preserving clear `at` anchors verbatim.
 * - Tracks already-placed risers in the scene so concurrent risers with
 *   overlapping Z intervals separate into parallel screen-X lanes while
 *   adjacent chain links align cleanly.
 * - Places riser label pills at the midpoint of the unoccluded visible shaft.
 */

import type {
  PlannedPart,
  PlannedWire,
  Point,
  Rect,
  ResolvedWire,
} from '#src/ir'

import {
  UNIT,
  estimateTextWidthPx,
  formatPoint,
  invertAffinePt,
  isoPartLiftPx,
  isoPoint,
  optional,
  parsePlaneAffine,
  rectsOverlap,
  segmentsMidpoint,
} from './geom'

/**
 * Spatial record of a previously placed isometric riser used to separate
 * concurrent or vertically adjacent risers across parallel screen-X lanes.
 */
export interface PlacedRiser {
  readonly screenX: number
  readonly syTop: number
  readonly syBot: number
  readonly zLo: number
  readonly zHi: number
  readonly at: Point
}

/**
 * Per-riser collision audit entry returned by {@link auditIsoRisers}.
 */
export interface RiserCollisionAudit {
  readonly wireIndex: number
  readonly wireId: string
  readonly textHits: number
  readonly riserHits: number
  readonly anchorHits: number
  readonly severity: number
}

type _Quad = readonly [Point, Point, Point, Point]
type _Projector = (uPx: number, vPx: number) => Point

const PLATE_RIM_INSET_U = 0.55
const MIN_RISER_SX_GAP = 26
const RISER_PIN_Y_GAP = 12
const AUDIT_RISER_SX_GAP = 16
const AUDIT_RISER_PIN_Y_GAP = 10
const MIN_RISER_OVERLAP_PX = 0.5 * UNIT
const RISER_TEXT_PAD_X = 5
const RISER_TEXT_PAD_Y = 5
const MIN_VISIBLE_SHAFT_PX = 12

const WEIGHT_TEXT_COLLISION = 200_000
const WEIGHT_RISER_COLLISION = 90_000
const WEIGHT_BURIED_SHAFT = 60_000
const WEIGHT_OCCLUSION_U = 500
const WEIGHT_FALLBACK_REGION = 20_000
const WEIGHT_SLOT_ORDER = 25
const WEIGHT_EXPLICIT_DRIFT = 600
const WEIGHT_RISER_AUDIT = 60_000

const FRONT_RIGHT_FYS: readonly number[] = [
  0.5, 0.27, 0.05, 0.73, 0.38, 0.62, 0.16,
]
const INNER_RIGHT_COLS: readonly (readonly [number, readonly number[]])[] =
  [
    [0.72, [0.1, 0.34, 0.56, 0.7]],
    [0.54, [0.1, 0.34, 0.56, 0.7]],
  ]
const FRONT_LEFT_FXS: readonly number[] = [0.78, 0.56, 0.34, 0.16]
const LEAF_CANDIDATE_FRACS: readonly Point[] = [
  [0.88, 0.14],
  [0.14, 0.14],
  [0.5, 0.12],
  [0.92, 0.36],
  [0.08, 0.36],
  [0.92, 0.64],
  [0.08, 0.64],
  [0.32, 0.12],
  [0.68, 0.12],
  [0.9, 0.88],
  [0.12, 0.88],
]
const EXPLICIT_V_NUDGES: readonly number[] = [-0.4, -0.7, -1.0, -1.4, -1.8]
const EXPLICIT_U_NUDGES: readonly number[] = [0.6, 1.1, 1.6, 2.2, 2.8, -0.6]

const PLANE_MATRIX_RE =
  /translate\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)\s*matrix\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)/

/* ---------- Slab vs Nested-Leaf Classification --------------------------- */

function is_same_z(a: number | undefined, b: number | undefined): boolean {
  return Math.abs((a ?? 0) - (b ?? 0)) < 0.01
}

function is_plate_host_for(other: PlannedPart, part: PlannedPart): boolean {
  return (
    other !== part &&
    other.shape === 'plate' &&
    Boolean(other.plane) &&
    is_same_z(other.z, part.z) &&
    rectsOverlap(part.rect, other.rect, 0)
  )
}

function is_slab_shape(shape: PlannedPart['shape']): boolean {
  return shape === 'box' || shape === 'plate'
}

function is_stacked_slab_peer(
  other: PlannedPart,
  part: PlannedPart,
): boolean {
  if (other === part || !other.plane || !is_slab_shape(other.shape)) {
    return false
  }
  return (
    !is_same_z(other.z, part.z) && rectsOverlap(part.rect, other.rect, 0)
  )
}

/**
 * Returns `true` when an isometric part should place its label along its
 * exposed front-left edge (matching `plate` defaults) rather than centered
 * on its top face: true for every isometric `plate` and for any stacked
 * isometric `box` slab not hosted inside a `plate`.
 */
function is_horizontal_iso_plane(part: PlannedPart): boolean {
  return (
    Boolean(part.plane) &&
    part.planeOrientation !== 'xz' &&
    part.planeOrientation !== 'yz'
  )
}

export function isIsoSlabLabelPart(
  part: PlannedPart,
  parts: readonly PlannedPart[],
): boolean {
  if (!is_horizontal_iso_plane(part)) return false
  if (part.shape === 'plate') return true
  if (part.shape !== 'box') return false
  if (parts.some((other) => is_plate_host_for(other, part))) return false
  return parts.some((other) => is_stacked_slab_peer(other, part))
}

function is_leaf_iso_target(
  part: PlannedPart,
  parts: readonly PlannedPart[],
): boolean {
  return !isIsoSlabLabelPart(part, parts)
}

/* ---------- Plane Projection & Text Parallelograms ----------------------- */

function lower_part_lift(part: PlannedPart): number {
  return isoPartLiftPx(part) / UNIT
}

function make_plane_projector(
  part: PlannedPart,
  fallbackOrigin?: Point,
): _Projector | undefined {
  const liftPx = lower_part_lift(part) * UNIT
  const match = part.plane ? PLANE_MATRIX_RE.exec(part.plane) : null
  if (match) {
    const tx = Number(match[1])
    const ty = Number(match[2])
    const a = Number(match[3])
    const b = Number(match[4])
    const c = Number(match[5])
    const d = Number(match[6])
    return (uPx, vPx) => [
      tx + a * uPx + c * vPx,
      ty + b * uPx + d * vPx - liftPx,
    ]
  }
  if (!fallbackOrigin) return undefined
  const z = (part.z ?? 0) + lower_part_lift(part)
  return (uPx, vPx) => isoPoint([uPx / UNIT, vPx / UNIT], z, fallbackOrigin)
}

function project_rect_quad(rect: Rect, project: _Projector): _Quad {
  const x0 = rect.x
  const y0 = rect.y
  const x1 = rect.x + rect.w
  const y1 = rect.y + rect.h
  return [
    project(x0, y0),
    project(x1, y0),
    project(x1, y1),
    project(x0, y1),
  ]
}

function max_line_width_px(
  text: string | undefined,
  fontSize: number,
): number {
  if (!text) return 0
  let maxW = 0
  for (const line of text.split('\n')) {
    maxW = Math.max(maxW, estimateTextWidthPx(line, fontSize, false))
  }
  return maxW
}

function slab_label_local_rect(part: PlannedPart, maxW: number): Rect {
  const blockH = part.sub ? 30 : 18
  const y = part.rect.y + part.rect.h - blockH - 4
  const availW = Math.max(16, part.rect.w - 20)
  const w = Math.min(availW, maxW)
  return {
    x: part.rect.x + 12,
    y: y - 2,
    w: w + 4,
    h: blockH + 4,
  }
}

function count_lines(text: string | undefined): number {
  return text ? text.split('\n').length : 0
}

function leaf_text_height_px(part: PlannedPart): number {
  const labelLines = count_lines(part.label)
  const subLines = count_lines(part.sub)
  const hasBoth = labelLines > 0 && subLines > 0
  if (hasBoth && part.rect.h <= 42) {
    return labelLines * 13 + subLines * 11 + 2
  }
  return labelLines * 16 + subLines * 13 + (hasBoth ? 2 : 0)
}

function leaf_label_local_rect(part: PlannedPart, maxW: number): Rect {
  const w = Math.min(Math.max(10, part.rect.w - 4), maxW + 4)
  const h = Math.min(
    Math.max(10, part.rect.h - 4),
    leaf_text_height_px(part) + 4,
  )
  return {
    x: part.rect.x + (part.rect.w - w) / 2,
    y: part.rect.y + (part.rect.h - h) / 2,
    w,
    h,
  }
}

function part_label_local_rect(
  part: PlannedPart,
  parts: readonly PlannedPart[],
): Rect | undefined {
  if (!part.label && !part.sub) return undefined
  const maxW =
    Math.max(
      max_line_width_px(part.label, 13.5),
      max_line_width_px(part.sub, 11),
    ) * 1.08
  return isIsoSlabLabelPart(part, parts)
    ? slab_label_local_rect(part, maxW)
    : leaf_label_local_rect(part, maxW)
}

interface _TextPolyTarget {
  readonly z: number
  readonly poly: _Quad
}

function build_text_poly_target(
  part: PlannedPart,
  parts: readonly PlannedPart[],
  fallbackOrigin?: Point,
): _TextPolyTarget | undefined {
  if (!part.plane) return undefined
  const local = part_label_local_rect(part, parts)
  if (!local) return undefined
  const project = make_plane_projector(part, fallbackOrigin)
  if (!project) return undefined
  return { z: part.z ?? 0, poly: project_rect_quad(local, project) }
}

function collect_under_text_polys(
  parts: readonly PlannedPart[],
  zHi: number,
  fallbackOrigin?: Point,
): _TextPolyTarget[] {
  const out: _TextPolyTarget[] = []
  for (const part of parts) {
    if ((part.z ?? 0) >= zHi - 0.01) continue
    const target = build_text_poly_target(part, parts, fallbackOrigin)
    if (target) out.push(target)
  }
  return out
}

/* ---------- Exact Vertical-Strip vs Convex Quad Intersection ------------- */

function push_edge_x_crossing(
  a: Point,
  b: Point,
  qx: number,
  ys: number[],
): void {
  const lo = Math.min(a[0], b[0])
  const hi = Math.max(a[0], b[0])
  if (qx < lo || qx > hi) return
  const dx = b[0] - a[0]
  if (Math.abs(dx) < 1e-6) {
    ys.push(a[1], b[1])
    return
  }
  ys.push(a[1] + ((qx - a[0]) / dx) * (b[1] - a[1]))
}

function collect_edge_crossings(
  poly: _Quad,
  qx: number,
  ys: number[],
): void {
  for (let i = 0; i < 4; i += 1) {
    push_edge_x_crossing(poly[i]!, poly[(i + 1) % 4]!, qx, ys)
  }
}

function collect_strip_vertices(
  poly: _Quad,
  xLo: number,
  xHi: number,
  ys: number[],
): void {
  for (const pt of poly) {
    if (pt[0] >= xLo && pt[0] <= xHi) ys.push(pt[1])
  }
}

function poly_y_range_in_strip(
  poly: _Quad,
  sx: number,
  padX: number,
): readonly [number, number] | undefined {
  const xLo = sx - padX
  const xHi = sx + padX
  const ys: number[] = []
  collect_strip_vertices(poly, xLo, xHi, ys)
  collect_edge_crossings(poly, xLo, ys)
  collect_edge_crossings(poly, xHi, ys)
  if (padX > 0) collect_edge_crossings(poly, sx, ys)
  if (ys.length === 0) return undefined
  return [Math.min(...ys), Math.max(...ys)]
}

function riser_hits_poly(
  sx: number,
  yTop: number,
  yBot: number,
  poly: _Quad,
): boolean {
  const range = poly_y_range_in_strip(poly, sx, RISER_TEXT_PAD_X)
  if (!range) return false
  return (
    yBot + RISER_TEXT_PAD_Y >= range[0] &&
    yTop - RISER_TEXT_PAD_Y <= range[1]
  )
}

function count_text_poly_hits(
  sx: number,
  yTop: number,
  yBot: number,
  polys: readonly _TextPolyTarget[],
): number {
  let hits = 0
  for (const item of polys) {
    if (riser_hits_poly(sx, yTop, yBot, item.poly)) hits += 1
  }
  return hits
}

/* ---------- Geometry & Occlusion Helpers --------------------------------- */

function overlap_rect(a: Rect, b: Rect): Rect | undefined {
  const x0 = Math.max(a.x, b.x)
  const y0 = Math.max(a.y, b.y)
  const x1 = Math.min(a.x + a.w, b.x + b.w)
  const y1 = Math.min(a.y + a.h, b.y + b.h)
  return x1 > x0 && y1 > y0
    ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
    : undefined
}

function pick_upper_part(a: PlannedPart, b: PlannedPart): PlannedPart {
  return (a.z ?? 0) >= (b.z ?? 0) ? a : b
}

function part_riser_z(part: PlannedPart, upper: PlannedPart): number {
  const z = part.z ?? 0
  if (part === upper) return part.drop ? z - part.drop / UNIT : z
  return z + lower_part_lift(part)
}

function find_enclosing_plate(
  part: PlannedPart,
  parts: readonly PlannedPart[],
): PlannedPart {
  if (part.shape === 'plate') return part
  const host = parts.find(
    (p) =>
      p.shape === 'plate' &&
      p.plane !== undefined &&
      is_same_z(p.z, part.z),
  )
  return host ?? part
}

function z_intervals_overlap(
  aLo: number,
  aHi: number,
  bLo: number,
  bHi: number,
): boolean {
  return aLo < bHi - 0.01 && bLo < aHi - 0.01
}

/**
 * Returns `true` when two horizontal isometric parts genuinely overlap in
 * `(x, y)` plane footprint by at least `0.5u x 0.5u` and can be connected
 * via a vertical riser without creating a floating mid-air arrow.
 */
export function hasRiserFootprintOverlap(
  a: PlannedPart,
  b: PlannedPart,
): boolean {
  if (!is_horizontal_iso_plane(a) || !is_horizontal_iso_plane(b)) {
    return false
  }
  const shared = overlap_rect(a.rect, b.rect)
  return Boolean(
    shared &&
    shared.w >= MIN_RISER_OVERLAP_PX &&
    shared.h >= MIN_RISER_OVERLAP_PX,
  )
}

function screen_y_spans_close(
  aTop: number,
  aBot: number,
  bTop: number,
  bBot: number,
  gap: number,
): boolean {
  return aTop < bBot + gap && bTop < aBot + gap
}

function riser_pair_conflicts(
  screenX: number,
  syTop: number,
  syBot: number,
  zLo: number,
  zHi: number,
  prev: PlacedRiser,
): boolean {
  if (Math.abs(screenX - prev.screenX) >= MIN_RISER_SX_GAP) return false
  return (
    z_intervals_overlap(zLo, zHi, prev.zLo, prev.zHi) ||
    screen_y_spans_close(
      syTop,
      syBot,
      prev.syTop,
      prev.syBot,
      RISER_PIN_Y_GAP,
    )
  )
}

function count_riser_conflicts(
  screenX: number,
  syTop: number,
  syBot: number,
  zLo: number,
  zHi: number,
  placed: readonly PlacedRiser[],
): number {
  let hits = 0
  for (const prev of placed) {
    if (riser_pair_conflicts(screenX, syTop, syBot, zLo, zHi, prev)) {
      hits += 1
    }
  }
  return hits
}

function occluded_units(
  u: number,
  v: number,
  upperPlate: PlannedPart,
): number {
  const r = upperPlate.rect
  const dx = r.x + r.w - u * UNIT
  const dy = r.y + r.h - v * UNIT
  return Math.max(0, Math.min(dx, dy)) / UNIT
}

function upper_slab_vis_top(
  sx: number,
  syTop: number,
  syBot: number,
  upperPlate: PlannedPart | undefined,
  fallbackOrigin?: Point,
): number {
  if (!upperPlate) return syTop
  const project = make_plane_projector(upperPlate, fallbackOrigin)
  if (!project) return syTop
  const quad = project_rect_quad(upperPlate.rect, project)
  const range = poly_y_range_in_strip(quad, sx, 0)
  if (!range) return syTop
  const coverBot = range[1] + (upperPlate.drop ?? 0)
  return Math.max(syTop, Math.min(syBot, coverBot))
}

/* ---------- Candidate Builders ------------------------------------------- */

interface _RiserCandidate {
  readonly at: Point
  readonly penalty: number
}

function push_inner_right_candidates(
  region: Rect,
  out: _RiserCandidate[],
): void {
  for (const [fx, fys] of INNER_RIGHT_COLS) {
    const u = (region.x + region.w * fx) / UNIT
    for (const fy of fys) {
      out.push({ at: [u, (region.y + region.h * fy) / UNIT], penalty: 12 })
    }
  }
}

function build_plate_rim_candidates(region: Rect): _RiserCandidate[] {
  const insetX = Math.min(PLATE_RIM_INSET_U * UNIT, region.w * 0.16)
  const insetY = Math.min(PLATE_RIM_INSET_U * UNIT, region.h * 0.16)
  const rightX = region.x + region.w - insetX
  const frontY = region.y + region.h - insetY
  const out: _RiserCandidate[] = []
  for (const fy of FRONT_RIGHT_FYS) {
    const vy = Math.max(
      region.y + 6,
      Math.min(region.y + region.h - 6, region.y + region.h * fy),
    )
    out.push({ at: [rightX / UNIT, vy / UNIT], penalty: 0 })
  }
  push_inner_right_candidates(region, out)
  for (const fx of FRONT_LEFT_FXS) {
    out.push({
      at: [(region.x + region.w * fx) / UNIT, frontY / UNIT],
      penalty: 6,
    })
  }
  return out
}

function is_usable_overlap(rect: Rect | undefined): rect is Rect {
  return Boolean(rect && rect.w >= 14 && rect.h >= 14)
}

function map_region_fracs(
  region: Rect,
  penalty: number,
): _RiserCandidate[] {
  return LEAF_CANDIDATE_FRACS.map(([fx, fy]) => ({
    at: [
      (region.x + region.w * fx) / UNIT,
      (region.y + region.h * fy) / UNIT,
    ],
    penalty,
  }))
}

function pick_leaf_target(
  a: PlannedPart,
  b: PlannedPart,
  parts: readonly PlannedPart[],
): PlannedPart {
  const lower = (a.z ?? 0) <= (b.z ?? 0) ? a : b
  return is_leaf_iso_target(lower, parts) ? lower : b
}

function build_leaf_candidates(
  a: PlannedPart,
  b: PlannedPart,
  parts: readonly PlannedPart[],
): _RiserCandidate[] {
  const target = pick_leaf_target(a, b, parts)
  const shared = overlap_rect(a.rect, b.rect)
  if (!is_usable_overlap(shared)) {
    return map_region_fracs(target.rect, 0)
  }
  return [
    ...map_region_fracs(shared, 0),
    ...map_region_fracs(target.rect, WEIGHT_FALLBACK_REGION),
  ]
}

function build_riser_candidates(
  a: PlannedPart,
  b: PlannedPart,
  parts: readonly PlannedPart[],
): _RiserCandidate[] {
  if (is_leaf_iso_target(a, parts) || is_leaf_iso_target(b, parts)) {
    return build_leaf_candidates(a, b, parts)
  }
  const region = overlap_rect(a.rect, b.rect) ?? a.rect
  return build_plate_rim_candidates(region)
}

/* ---------- Candidate Scoring & Selection -------------------------------- */

interface _RiserScoreEnv {
  readonly fromPart: PlannedPart
  readonly toPart: PlannedPart
  readonly upper: PlannedPart
  readonly zLo: number
  readonly zHi: number
  readonly upperPlate: PlannedPart
  readonly origin: Point
  readonly textPolys: readonly _TextPolyTarget[]
  readonly placed: readonly PlacedRiser[]
}

function candidate_shaft(
  at: Point,
  env: _RiserScoreEnv,
): {
  readonly sx: number
  readonly syTop: number
  readonly visTop: number
  readonly syBot: number
} {
  const start = isoPoint(
    at,
    part_riser_z(env.fromPart, env.upper),
    env.origin,
  )
  const end = isoPoint(at, part_riser_z(env.toPart, env.upper), env.origin)
  const syTop = Math.min(start[1], end[1])
  const syBot = Math.max(start[1], end[1])
  const occPx = occluded_units(at[0], at[1], env.upperPlate) * UNIT
  const visTop = Math.min(syBot, syTop + occPx)
  return { sx: start[0], syTop, visTop, syBot }
}

function score_riser_candidate(
  cand: _RiserCandidate,
  slotIndex: number,
  env: _RiserScoreEnv,
): number {
  const { sx, syTop, visTop, syBot } = candidate_shaft(cand.at, env)
  const textHits = count_text_poly_hits(sx, visTop, syBot, env.textPolys)
  const riserHits = count_riser_conflicts(
    sx,
    syTop,
    syBot,
    env.zLo,
    env.zHi,
    env.placed,
  )
  const buried =
    syBot - visTop < MIN_VISIBLE_SHAFT_PX ? WEIGHT_BURIED_SHAFT : 0
  return (
    textHits * WEIGHT_TEXT_COLLISION +
    riserHits * WEIGHT_RISER_COLLISION +
    buried +
    occluded_units(cand.at[0], cand.at[1], env.upperPlate) *
      WEIGHT_OCCLUSION_U +
    cand.penalty +
    slotIndex * WEIGHT_SLOT_ORDER
  )
}

function pick_best_from(
  candidates: readonly _RiserCandidate[],
  env: _RiserScoreEnv,
  fallback: Point,
): Point {
  let best = candidates[0]?.at ?? fallback
  let bestScore = Infinity
  for (let i = 0; i < candidates.length; i += 1) {
    const cand = candidates[i]!
    const score = score_riser_candidate(cand, i, env)
    if (score < bestScore) {
      bestScore = score
      best = cand.at
    }
  }
  return best
}

function clamp_inside_rect(pt: Point, rect: Rect): Point | undefined {
  const margin = 0.25
  const uMin = rect.x / UNIT + margin
  const uMax = (rect.x + rect.w) / UNIT - margin
  const vMin = rect.y / UNIT + margin
  const vMax = (rect.y + rect.h) / UNIT - margin
  if (pt[0] < uMin || pt[0] > uMax || pt[1] < vMin || pt[1] > vMax) {
    return undefined
  }
  return pt
}

function build_explicit_nudges(
  originAt: Point,
  region: Rect,
): _RiserCandidate[] {
  const out: _RiserCandidate[] = []
  for (const dv of EXPLICIT_V_NUDGES) {
    const pt = clamp_inside_rect([originAt[0], originAt[1] + dv], region)
    if (pt) {
      out.push({ at: pt, penalty: Math.abs(dv) * WEIGHT_EXPLICIT_DRIFT })
    }
  }
  for (const du of EXPLICIT_U_NUDGES) {
    const pt = clamp_inside_rect([originAt[0] + du, originAt[1]], region)
    if (pt) {
      out.push({ at: pt, penalty: Math.abs(du) * WEIGHT_EXPLICIT_DRIFT })
    }
  }
  return out
}

function resolve_explicit_riser_at(
  authored: Point,
  fromPart: PlannedPart,
  toPart: PlannedPart,
  parts: readonly PlannedPart[],
  env: _RiserScoreEnv,
): Point {
  const { sx, syTop, visTop, syBot } = candidate_shaft(authored, env)
  const textOk =
    count_text_poly_hits(sx, visTop, syBot, env.textPolys) === 0
  const riserOk =
    count_riser_conflicts(
      sx,
      syTop,
      syBot,
      env.zLo,
      env.zHi,
      env.placed,
    ) === 0
  if (textOk && riserOk) return authored
  const region = overlap_rect(fromPart.rect, toPart.rect) ?? toPart.rect
  const candidates = [
    ...build_explicit_nudges(authored, region),
    ...build_riser_candidates(fromPart, toPart, parts).map((c) => ({
      at: c.at,
      penalty: c.penalty + WEIGHT_EXPLICIT_DRIFT * 4,
    })),
  ]
  return pick_best_from(candidates, env, authored)
}

function resolve_riser_at(
  wire: ResolvedWire,
  fromPart: PlannedPart,
  toPart: PlannedPart,
  parts: readonly PlannedPart[],
  env: _RiserScoreEnv,
): Point {
  if (wire.at) {
    return resolve_explicit_riser_at(wire.at, fromPart, toPart, parts, env)
  }
  return pick_best_from(
    build_riser_candidates(fromPart, toPart, parts),
    env,
    [0.85, 0.55],
  )
}

/* ---------- Wire Assembly & Audit ---------------------------------------- */

function compute_visible_label_at(
  start: Point,
  end: Point,
  at: Point,
  upperPlate: PlannedPart,
): Point {
  const syTop = Math.min(start[1], end[1])
  const syBot = Math.max(start[1], end[1])
  const occPx = occluded_units(at[0], at[1], upperPlate) * UNIT
  const visibleTop = Math.min(syBot - 8, syTop + occPx)
  return [start[0], (visibleTop + syBot) / 2]
}

function riser_mid_fields(
  wire: ResolvedWire,
  start: Point,
  end: Point,
): Pick<PlannedWire, 'mid' | 'midAt' | 'midAngle'> {
  if (!wire.mid) return {}
  const mid = segmentsMidpoint([[start, end]])
  return {
    mid: wire.mid,
    ...optional('midAt', mid?.at),
    ...optional('midAngle', mid?.angle),
  }
}

function build_riser_wire(
  wire: ResolvedWire,
  start: Point,
  end: Point,
  underId: string,
  labelAt: Point,
): PlannedWire {
  const points: readonly Point[] = [start, end]
  const base: PlannedWire = {
    id: wire.id,
    points,
    d: `M ${formatPoint(start)} L ${formatPoint(end)}`,
    style: wire.style,
    arrow: wire.arrow,
    ends: [wire.from.nodeId, wire.to.nodeId],
    under: underId,
    accent: wire.accent,
  }
  return {
    ...base,
    ...riser_mid_fields(wire, start, end),
    ...optional('start', wire.start),
    ...optional('end', wire.end),
    ...optional('curve', wire.curve),
    ...optional('color', wire.color),
    ...optional('label', wire.label),
    ...optional('labelAt', wire.label ? labelAt : undefined),
    ...optional('layer', wire.layer),
    ...optional('span', wire.span),
  }
}

function riser_z_range(
  fromPart: PlannedPart,
  toPart: PlannedPart,
): readonly [number, number] {
  const a = fromPart.z ?? 0
  const b = toPart.z ?? 0
  return [Math.min(a, b), Math.max(a, b)]
}

function record_placed_riser(
  placedRisers: PlacedRiser[] | undefined,
  start: Point,
  end: Point,
  zLo: number,
  zHi: number,
  at: Point,
): void {
  placedRisers?.push({
    screenX: start[0],
    syTop: Math.min(start[1], end[1]),
    syBot: Math.max(start[1], end[1]),
    zLo,
    zHi,
    at,
  })
}

/**
 * Plans an isometric vertical riser dropping between two elevated plates,
 * stacked boxes, or nested parts through `isoPoint(at, z + lift, origin)`,
 * strictly clearing every projected underlying text label parallelogram,
 * separating concurrent overlapping-Z risers, and centering any label pill
 * on the visible unoccluded shaft.
 */
export function planRiser(
  wire: ResolvedWire,
  fromPart: PlannedPart,
  toPart: PlannedPart,
  origin: Point,
  underId?: string,
  parts: readonly PlannedPart[] = [],
  placedRisers?: PlacedRiser[],
): PlannedWire {
  const upper = pick_upper_part(fromPart, toPart)
  const upperPlate = find_enclosing_plate(upper, parts)
  const [zLo, zHi] = riser_z_range(fromPart, toPart)
  const sceneParts = parts.length > 0 ? parts : [fromPart, toPart]
  const env: _RiserScoreEnv = {
    fromPart,
    toPart,
    upper,
    zLo,
    zHi,
    upperPlate,
    origin,
    textPolys: collect_under_text_polys(sceneParts, zHi, origin),
    placed: placedRisers ?? [],
  }
  const at = resolve_riser_at(wire, fromPart, toPart, sceneParts, env)
  const start = isoPoint(at, part_riser_z(fromPart, upper), origin)
  const end = isoPoint(at, part_riser_z(toPart, upper), origin)
  record_placed_riser(placedRisers, start, end, zLo, zHi, at)
  const labelAt = compute_visible_label_at(start, end, at, upperPlate)
  return build_riser_wire(
    wire,
    start,
    end,
    underId ?? upper.scopedId,
    labelAt,
  )
}

function part_z_or(
  part: PlannedPart | undefined,
  fallback: number,
): number {
  return part?.z ?? fallback
}

function fallback_upper_plate(
  fromPart: PlannedPart | undefined,
  toPart: PlannedPart | undefined,
  parts: readonly PlannedPart[],
): PlannedPart | undefined {
  if (!fromPart || !toPart) return undefined
  return find_enclosing_plate(pick_upper_part(fromPart, toPart), parts)
}

function resolve_wire_upper_plate(
  wire: PlannedWire,
  partMap: ReadonlyMap<string, PlannedPart>,
  parts: readonly PlannedPart[],
): { readonly upperPlate?: PlannedPart; readonly zHi: number } {
  const fromPart = partMap.get(wire.ends[0])
  const toPart = partMap.get(wire.ends[1])
  const underPart = wire.under ? partMap.get(wire.under) : undefined
  const zHi = Math.max(
    part_z_or(fromPart, 0),
    part_z_or(toPart, 0),
    part_z_or(underPart, -Infinity),
  )
  const upperPlate =
    underPart ?? fallback_upper_plate(fromPart, toPart, parts)
  return { ...optional('upperPlate', upperPlate), zHi }
}

interface _RiserSpan {
  readonly index: number
  readonly sx: number
  readonly syTop: number
  readonly syBot: number
}

function riser_span_of(
  wire: PlannedWire,
  index: number,
): _RiserSpan | undefined {
  if (!wire.under || wire.points.length < 2) return undefined
  const start = wire.points[0]!
  const end = wire.points.at(-1)!
  return {
    index,
    sx: (start[0] + end[0]) / 2,
    syTop: Math.min(start[1], end[1]),
    syBot: Math.max(start[1], end[1]),
  }
}

function collect_riser_spans(wires: readonly PlannedWire[]): _RiserSpan[] {
  const out: _RiserSpan[] = []
  for (let i = 0; i < wires.length; i += 1) {
    const span = wires[i] ? riser_span_of(wires[i]!, i) : undefined
    if (span) out.push(span)
  }
  return out
}

function count_peer_riser_hits(
  self: _RiserSpan,
  allSpans: readonly _RiserSpan[],
): number {
  let hits = 0
  for (const other of allSpans) {
    if (other.index === self.index) continue
    if (
      Math.abs(self.sx - other.sx) < AUDIT_RISER_SX_GAP &&
      screen_y_spans_close(
        self.syTop,
        self.syBot,
        other.syTop,
        other.syBot,
        AUDIT_RISER_PIN_Y_GAP,
      )
    ) {
      hits += 1
    }
  }
  return hits
}

function local_pt_inside_rect(pt: Point, rect: Rect, pad: number): boolean {
  return (
    pt[0] >= rect.x - pad &&
    pt[0] <= rect.x + rect.w + pad &&
    pt[1] >= rect.y - pad &&
    pt[1] <= rect.y + rect.h + pad
  )
}

function endpoint_contained_in_part(
  screenPt: Point,
  part: PlannedPart,
  isUpper: boolean,
): boolean {
  const affine = parsePlaneAffine(part.plane)
  if (!affine) return true
  const dyOffset = isUpper ? -(part.drop ?? 0) : isoPartLiftPx(part)
  const local = invertAffinePt(screenPt[0], screenPt[1] + dyOffset, affine)
  return local ? local_pt_inside_rect(local, part.rect, 2) : true
}

function count_riser_anchor_hits(
  wire: PlannedWire,
  partMap: ReadonlyMap<string, PlannedPart>,
): number {
  const fromPart = partMap.get(wire.ends[0])
  const toPart = partMap.get(wire.ends[1])
  if (!fromPart || !toPart) return 0
  const upper = pick_upper_part(fromPart, toPart)
  let hits = 0
  if (
    !endpoint_contained_in_part(
      wire.points[0]!,
      fromPart,
      fromPart === upper,
    )
  ) {
    hits += 1
  }
  if (
    !endpoint_contained_in_part(
      wire.points.at(-1)!,
      toPart,
      toPart === upper,
    )
  ) {
    hits += 1
  }
  return hits
}

function audit_single_riser(
  wire: PlannedWire,
  span: _RiserSpan,
  allSpans: readonly _RiserSpan[],
  partMap: ReadonlyMap<string, PlannedPart>,
  parts: readonly PlannedPart[],
): RiserCollisionAudit | undefined {
  const { upperPlate, zHi } = resolve_wire_upper_plate(wire, partMap, parts)
  const visTop = upper_slab_vis_top(
    span.sx,
    span.syTop,
    span.syBot,
    upperPlate,
  )
  const textPolys = collect_under_text_polys(parts, zHi)
  const textHits = count_text_poly_hits(
    span.sx,
    visTop,
    span.syBot,
    textPolys,
  )
  const riserHits = count_peer_riser_hits(span, allSpans)
  const anchorHits = count_riser_anchor_hits(wire, partMap)
  const total = textHits + riserHits + anchorHits
  if (total === 0) return undefined
  return {
    wireIndex: span.index,
    wireId: wire.id,
    textHits,
    riserHits,
    anchorHits,
    severity: total * WEIGHT_RISER_AUDIT,
  }
}

/**
 * Audits all isometric vertical risers (`wire.under`) against:
 *
 * 1. Projected screen-space text parallelograms of underlying parts,
 * 2. Collinear/overlapping peer vertical risers and landing pins, and
 * 3. Footprint containment of both endpoints on `from` and `to`.
 */
export function auditIsoRisers(
  wires: readonly PlannedWire[],
  parts: readonly PlannedPart[],
): RiserCollisionAudit[] {
  const partMap = new Map(parts.map((p) => [p.scopedId, p]))
  const spans = collect_riser_spans(wires)
  const out: RiserCollisionAudit[] = []
  for (const span of spans) {
    const wire = wires[span.index]
    if (!wire) continue
    const hit = audit_single_riser(wire, span, spans, partMap, parts)
    if (hit) out.push(hit)
  }
  return out
}

export { pick_upper_part }
