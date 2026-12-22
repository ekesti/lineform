/**
 * Exhaustive scene-wide visual collision checks covering:
 *
 * - Part-vs-part overlaps (2D plan rects, isometric same-Z plane rects,
 *   isometric projected 2.5D SAT convex hull overlaps, and upper-plate
 *   occlusion of lower part/child labels),
 * - Non-member part-vs-group and group-vs-group boundary overlaps,
 * - Part label/subtitle overflow & icon-vs-text collisions (both 2D & iso),
 * - Non-riser isometric wire endpoint attachment and pill clearance.
 */

import type { PlannedPart, PlannedWire, Point, Rect } from '#src/ir'

import {
  UNIT,
  estimateTextWidthPx,
  inflateRect,
  isoPartLiftPx,
  isoPoint,
  parsePlaneAffine,
  projectAffinePt,
  rectsOverlap,
  segmentIntersectsRect,
  wirePillRect,
} from './geom'
import {
  convexHull2d,
  isUprightIsoPart,
  isoPartScreenPolygon,
  polygonsOverlapSat,
} from './iso-wire'
import { isIsoSlabLabelPart } from './riser'

const WEIGHT_PART_OVERLAP = 80_000
const WEIGHT_GROUP_OVERLAP = 70_000
const WEIGHT_TEXT_OVERLAP = 40_000
const WEIGHT_ISO_WIRE = 60_000

const ISO_SAT_EPS = 1.5
const PLAN_OVERLAP_EPS = 0.5
const TEXT_OVERFLOW_TOLERANCE_PX = 2
const ICON_GAP_PX = 6
const ISO_ENDPOINT_TOLERANCE_PX = 6

/**
 * Part-vs-part collision audit entry.
 */
export interface PartCollisionAudit {
  readonly partA: string
  readonly partB: string
  readonly reason:
    | 'plan-overlap'
    | 'iso-plane-overlap'
    | 'iso-screen-overlap'
    | 'iso-text-occluded'
  readonly severity: number
}

/**
 * Non-member part-vs-group (or group-vs-group) overlap audit entry.
 */
export interface GroupCollisionAudit {
  readonly partId: string
  readonly groupId: string
  readonly severity: number
}

/**
 * Label/subtitle overflow or icon-vs-text overlap audit entry.
 */
export interface TextCollisionAudit {
  readonly partId: string
  readonly reason: 'label-overflow' | 'sub-overflow' | 'icon-text-overlap'
  readonly overflowPx: number
  readonly severity: number
}

/**
 * Non-riser isometric wire attachment / label collision audit entry.
 */
export interface IsoWireCollisionAudit {
  readonly wireIndex: number
  readonly wireId: string
  readonly detachHits: number
  readonly pillHits: number
  readonly severity: number
}

function rect_to_poly(r: Rect): Point[] {
  return [
    [r.x, r.y],
    [r.x + r.w, r.y],
    [r.x + r.w, r.y + r.h],
    [r.x, r.y + r.h],
  ]
}

/* ---------- Isometric Projected Silhouettes & Text Quads ----------------- */

function make_part_projector(
  part: PlannedPart,
  origin: Point,
): (lx: number, ly: number) => Point {
  const affine = parsePlaneAffine(part.plane)
  if (affine) return (lx, ly) => projectAffinePt(lx, ly, affine)
  const z = part.z ?? 0
  return (lx, ly) => isoPoint([lx / UNIT, ly / UNIT], z, origin)
}

function project_rect_corners(
  rect: Rect,
  proj: (lx: number, ly: number) => Point,
  dy = 0,
): Point[] {
  const { x, y, w, h } = rect
  const shift = (pt: Point): Point => [pt[0], pt[1] + dy]
  return [
    shift(proj(x, y)),
    shift(proj(x + w, y)),
    shift(proj(x + w, y + h)),
    shift(proj(x, y + h)),
  ]
}

function max_line_width_px(
  lines: readonly string[],
  fontSize: number,
  mono: boolean,
): number {
  let maxW = 0
  for (const line of lines) {
    maxW = Math.max(maxW, estimateTextWidthPx(line, fontSize, mono))
  }
  return maxW
}

function part_label_lines(part: PlannedPart): readonly string[] {
  if (part.textFit?.labelLines) return part.textFit.labelLines
  return part.label ? part.label.split('\n') : []
}

function part_sub_lines(part: PlannedPart): readonly string[] {
  return part.sub ? part.sub.split('\n') : []
}

function part_label_font_size(part: PlannedPart): number {
  return part.textFit?.fontSize ?? 13.5
}

function iso_slab_local_rect(part: PlannedPart, w: number): Rect {
  const h = part.sub ? 28 : 16
  return { x: part.rect.x + 12, y: part.rect.y + part.rect.h - h - 4, w, h }
}

function iso_leaf_local_rect(
  part: PlannedPart,
  w: number,
  lineCount: number,
): Rect {
  const h = Math.min(
    Math.max(12, part.rect.h - 6),
    lineCount * 14 + (part.sub ? 14 : 2),
  )
  return {
    x: part.rect.x + (part.rect.w - w) / 2,
    y: part.rect.y + (part.rect.h - h) / 2,
    w,
    h,
  }
}

function local_iso_label_rect(
  part: PlannedPart,
  parts: readonly PlannedPart[],
): Rect | undefined {
  if (!part.label && !part.sub) return undefined
  const lines = part_label_lines(part)
  const rawW = Math.max(
    max_line_width_px(
      lines,
      part_label_font_size(part),
      Boolean(part.mono),
    ),
    max_line_width_px(part_sub_lines(part), 11, false),
  )
  const w = Math.min(
    Math.max(12, part.rect.w - 10),
    rawW + (part.icon ? 20 : 4),
  )
  return isIsoSlabLabelPart(part, parts)
    ? iso_slab_local_rect(part, w)
    : iso_leaf_local_rect(part, w, lines.length)
}

function iso_part_text_polygon(
  part: PlannedPart,
  parts: readonly PlannedPart[],
  origin: Point,
): Point[] | undefined {
  const local = local_iso_label_rect(part, parts)
  if (!local) return undefined
  const proj = make_part_projector(part, origin)
  return convexHull2d(
    project_rect_corners(local, proj, -isoPartLiftPx(part)),
  )
}

/* ---------- Class 1: Part-vs-Part Overlaps ------------------------------- */

function is_ancestor_of(
  child: PlannedPart,
  ancestor: PlannedPart,
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  const hasAnc =
    ancestors.get(child.scopedId)?.has(ancestor.scopedId) ?? false
  return hasAnc || child.parentId === ancestor.scopedId
}

function is_related(
  a: PlannedPart,
  b: PlannedPart,
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  return is_ancestor_of(a, b, ancestors) || is_ancestor_of(b, a, ancestors)
}

function is_same_z(a: PlannedPart, b: PlannedPart): boolean {
  return Math.abs((a.z ?? 0) - (b.z ?? 0)) < 0.01
}

function is_stacked_pair(a: PlannedPart, b: PlannedPart): boolean {
  if (isUprightIsoPart(a) || isUprightIsoPart(b)) return false
  if (is_same_z(a, b)) return false
  return rectsOverlap(a.rect, b.rect, PLAN_OVERLAP_EPS)
}

function part_is_nested_in_plate(
  part: PlannedPart,
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
  partMap: ReadonlyMap<string, PlannedPart>,
): boolean {
  const anc = ancestors.get(part.scopedId)
  if (!anc) return false
  for (const id of anc) {
    if (partMap.get(id)?.shape === 'plate') return true
  }
  return false
}

interface _StackedOrder {
  readonly upper: PlannedPart
  readonly lower: PlannedPart
  readonly upperPoly: readonly Point[]
  readonly lowerPoly: readonly Point[]
}

function order_stacked_pair(
  a: PlannedPart,
  b: PlannedPart,
  polyA: readonly Point[],
  polyB: readonly Point[],
): _StackedOrder {
  const aHigher = (a.z ?? 0) >= (b.z ?? 0)
  return aHigher
    ? { upper: a, lower: b, upperPoly: polyA, lowerPoly: polyB }
    : { upper: b, lower: a, upperPoly: polyB, lowerPoly: polyA }
}

function upper_occludes_lower(
  ord: _StackedOrder,
  parts: readonly PlannedPart[],
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
  partMap: ReadonlyMap<string, PlannedPart>,
  origin: Point,
): boolean {
  const lowerText = iso_part_text_polygon(ord.lower, parts, origin)
  if (lowerText && polygonsOverlapSat(ord.upperPoly, lowerText, 1)) {
    return true
  }
  if (!part_is_nested_in_plate(ord.lower, ancestors, partMap)) return false
  return polygonsOverlapSat(ord.upperPoly, ord.lowerPoly, 2)
}

function audit_stacked_iso_pair(
  a: PlannedPart,
  b: PlannedPart,
  polyA: readonly Point[],
  polyB: readonly Point[],
  parts: readonly PlannedPart[],
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
  partMap: ReadonlyMap<string, PlannedPart>,
  origin: Point,
): PartCollisionAudit | undefined {
  const ord = order_stacked_pair(a, b, polyA, polyB)
  if (!upper_occludes_lower(ord, parts, ancestors, partMap, origin)) {
    return undefined
  }
  return {
    partA: ord.upper.scopedId,
    partB: ord.lower.scopedId,
    reason: 'iso-text-occluded',
    severity: WEIGHT_PART_OVERLAP,
  }
}

function same_z_plane_overlaps(a: PlannedPart, b: PlannedPart): boolean {
  if (isUprightIsoPart(a) || isUprightIsoPart(b)) return false
  return is_same_z(a, b) && rectsOverlap(a.rect, b.rect, PLAN_OVERLAP_EPS)
}

function audit_iso_part_pair(
  a: PlannedPart,
  b: PlannedPart,
  polyA: readonly Point[],
  polyB: readonly Point[],
  parts: readonly PlannedPart[],
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
  partMap: ReadonlyMap<string, PlannedPart>,
  origin: Point,
): PartCollisionAudit | undefined {
  if (same_z_plane_overlaps(a, b)) {
    return {
      partA: a.scopedId,
      partB: b.scopedId,
      reason: 'iso-plane-overlap',
      severity: WEIGHT_PART_OVERLAP,
    }
  }
  if (is_stacked_pair(a, b)) {
    return audit_stacked_iso_pair(
      a,
      b,
      polyA,
      polyB,
      parts,
      ancestors,
      partMap,
      origin,
    )
  }
  if (!polygonsOverlapSat(polyA, polyB, ISO_SAT_EPS)) return undefined
  return {
    partA: a.scopedId,
    partB: b.scopedId,
    reason: 'iso-screen-overlap',
    severity: WEIGHT_PART_OVERLAP,
  }
}

function audit_plan_part_pair(
  a: PlannedPart,
  b: PlannedPart,
): PartCollisionAudit | undefined {
  if (!rectsOverlap(a.rect, b.rect, PLAN_OVERLAP_EPS)) return undefined
  return {
    partA: a.scopedId,
    partB: b.scopedId,
    reason: 'plan-overlap',
    severity: WEIGHT_PART_OVERLAP,
  }
}

interface _PartAuditEnv {
  readonly parts: readonly PlannedPart[]
  readonly ancestors: ReadonlyMap<string, ReadonlySet<string>>
  readonly partMap: ReadonlyMap<string, PlannedPart>
  readonly polys: readonly (readonly Point[])[]
  readonly iso: boolean
  readonly origin: Point
}

function audit_part_pair_at(
  i: number,
  j: number,
  env: _PartAuditEnv,
): PartCollisionAudit | undefined {
  const a = env.parts[i]!
  const b = env.parts[j]!
  if (is_related(a, b, env.ancestors)) return undefined
  if (!env.iso) return audit_plan_part_pair(a, b)
  return audit_iso_part_pair(
    a,
    b,
    env.polys[i]!,
    env.polys[j]!,
    env.parts,
    env.ancestors,
    env.partMap,
    env.origin,
  )
}

function scan_part_pairs_from(
  i: number,
  env: _PartAuditEnv,
  out: PartCollisionAudit[],
): void {
  for (let j = i + 1; j < env.parts.length; j += 1) {
    const hit = audit_part_pair_at(i, j, env)
    if (hit) out.push(hit)
  }
}

/**
 * Audits all non-ancestor/descendant part pairs for 2D plan overlap,
 * isometric same-Z plane overlap, isometric projected 2.5D silhouette
 * overlap, and upper-plate occlusion of lower labels or nested children.
 */
export function auditPartCollisions(
  parts: readonly PlannedPart[],
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
  iso: boolean,
  origin: Point = [0, 0],
): PartCollisionAudit[] {
  const env: _PartAuditEnv = {
    parts,
    ancestors,
    partMap: new Map(parts.map((p) => [p.scopedId, p])),
    polys: iso ? parts.map((p) => isoPartScreenPolygon(p, origin)) : [],
    iso,
    origin,
  }
  const out: PartCollisionAudit[] = []
  for (let i = 0; i < parts.length; i += 1) {
    scan_part_pairs_from(i, env, out)
  }
  return out
}

/* ---------- Class 2: Part-vs-Group & Group-vs-Group Overlaps ------------- */

function part_belongs_to_group(
  part: PlannedPart,
  group: PlannedPart,
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  if (is_ancestor_of(part, group, ancestors)) return true
  return part.scopedId.startsWith(`${group.scopedId}.`)
}

function group_has_any_member(
  group: PlannedPart,
  parts: readonly PlannedPart[],
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  return parts.some((p) => part_belongs_to_group(p, group, ancestors))
}

function is_lane_overlay_group(
  group: PlannedPart,
  parts: readonly PlannedPart[],
  hasLaneHeaders: boolean,
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  return hasLaneHeaders && !group_has_any_member(group, parts, ancestors)
}

function audit_single_group_vs_parts(
  group: PlannedPart,
  parts: readonly PlannedPart[],
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
  out: GroupCollisionAudit[],
): void {
  for (const part of parts) {
    if (part_belongs_to_group(part, group, ancestors)) continue
    if (!rectsOverlap(part.rect, group.rect, PLAN_OVERLAP_EPS)) continue
    out.push({
      partId: part.scopedId,
      groupId: group.scopedId,
      severity: WEIGHT_GROUP_OVERLAP,
    })
  }
}

function audit_group_pairs(
  structural: readonly PlannedPart[],
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
  out: GroupCollisionAudit[],
): void {
  for (let i = 0; i < structural.length; i += 1) {
    const a = structural[i]!
    for (let j = i + 1; j < structural.length; j += 1) {
      const b = structural[j]!
      if (is_related(a, b, ancestors)) continue
      if (rectsOverlap(a.rect, b.rect, PLAN_OVERLAP_EPS)) {
        out.push({
          partId: a.scopedId,
          groupId: b.scopedId,
          severity: WEIGHT_GROUP_OVERLAP,
        })
      }
    }
  }
}

/**
 * Audits every structural group border against all non-member parts and
 * non-ancestor sibling groups.
 */
export function auditGroupCollisions(
  parts: readonly PlannedPart[],
  groups: readonly PlannedPart[],
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): GroupCollisionAudit[] {
  if (groups.length === 0) return []
  const hasLaneHeaders = parts.some((p) => p.scopedId.endsWith('-header'))
  const structural = groups.filter(
    (g) => !is_lane_overlay_group(g, parts, hasLaneHeaders, ancestors),
  )
  const out: GroupCollisionAudit[] = []
  for (const g of structural) {
    audit_single_group_vs_parts(g, parts, ancestors, out)
  }
  audit_group_pairs(structural, ancestors, out)
  return out
}

/* ---------- Class 3: Text Overflow & Icon-vs-Text Overlap ---------------- */

const TEXT_SKIP_SHAPES = new Set<PlannedPart['shape']>([
  'label',
  'record',
  'packet',
  'axis',
])

function is_non_text_shape(part: PlannedPart): boolean {
  if (part.isGroup || TEXT_SKIP_SHAPES.has(part.shape)) return true
  return part.shape === 'circle' && part.state !== undefined
}

function should_audit_part_text(part: PlannedPart): boolean {
  if (is_non_text_shape(part) || part.textFit?.external) return false
  return Boolean(part.label ?? part.sub)
}

const SHAPE_INNER_W: Readonly<
  Partial<Record<PlannedPart['shape'], (r: Rect) => number>>
> = {
  bus: (r) => Math.max(8, r.w - (r.w >= 32 && r.h >= 12 ? 24 : 0) - 8),
  chip: (r) => Math.max(8, r.w - 16),
  diamond: (r) => Math.max(8, r.w * 0.66),
  circle: (r) => Math.max(8, r.w * 0.82),
}

function shape_inner_width(part: PlannedPart, isoSlab: boolean): number {
  if (isoSlab) return Math.max(12, part.rect.w - 20)
  const fn = SHAPE_INNER_W[part.shape]
  return fn ? fn(part.rect) : Math.max(8, part.rect.w - 10)
}

function icon_width_reserve(part: PlannedPart, isoSlab: boolean): number {
  if (!part.icon || !part.label) return 0
  const contentH = Math.max(10, part.rect.h - 12)
  const iconSize = isoSlab ? 14 : Math.min(16, Math.max(12, contentH - 4))
  return iconSize + ICON_GAP_PX
}

function rendered_label_width(part: PlannedPart): number {
  if (!part.label) return 0
  const rawW = max_line_width_px(
    part_label_lines(part),
    part_label_font_size(part),
    Boolean(part.mono),
  )
  const cap = part.textFit?.maxTextWidth
  return cap === undefined ? rawW : Math.min(rawW, cap)
}

function audit_part_sub_overflow(
  part: PlannedPart,
  innerW: number,
): TextCollisionAudit | undefined {
  if (!part.sub) return undefined
  const subW = max_line_width_px(part.sub.split('\n'), 11, false)
  if (subW <= innerW + TEXT_OVERFLOW_TOLERANCE_PX) return undefined
  return {
    partId: part.scopedId,
    reason: 'sub-overflow',
    overflowPx: Math.round((subW - innerW) * 10) / 10,
    severity: WEIGHT_TEXT_OVERLAP,
  }
}

function audit_single_part_text(
  part: PlannedPart,
  parts: readonly PlannedPart[],
): TextCollisionAudit | undefined {
  if (!should_audit_part_text(part)) return undefined
  const isoSlab = isIsoSlabLabelPart(part, parts)
  const innerW = shape_inner_width(part, isoSlab)
  const iconReserve = icon_width_reserve(part, isoSlab)
  const availLabelW = innerW - iconReserve
  const labelW = rendered_label_width(part)
  if (labelW > availLabelW + TEXT_OVERFLOW_TOLERANCE_PX) {
    return {
      partId: part.scopedId,
      reason: iconReserve > 0 ? 'icon-text-overlap' : 'label-overflow',
      overflowPx: Math.round((labelW - availLabelW) * 10) / 10,
      severity: WEIGHT_TEXT_OVERLAP,
    }
  }
  return audit_part_sub_overflow(part, innerW)
}

/**
 * Audits every rendered part's `label`, `sub`, and `icon` against its inner
 * content box (both 2D plan and isometric faces).
 */
export function auditTextCollisions(
  parts: readonly PlannedPart[],
): TextCollisionAudit[] {
  const out: TextCollisionAudit[] = []
  for (const part of parts) {
    const hit = audit_single_part_text(part, parts)
    if (hit) out.push(hit)
  }
  return out
}

/* ---------- Class 7: Non-Riser Isometric Wire Audit ---------------------- */

function point_dist_to_segment(pt: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const lenSq = dx * dx + dy * dy
  if (lenSq < 1e-6) return Math.hypot(pt[0] - a[0], pt[1] - a[1])
  const t = Math.max(
    0,
    Math.min(1, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / lenSq),
  )
  return Math.hypot(pt[0] - (a[0] + t * dx), pt[1] - (a[1] + t * dy))
}

function point_near_convex_poly(
  pt: Point,
  poly: readonly Point[],
  tol: number,
): boolean {
  if (poly.length < 3) return true
  const ptPoly: Point[] = [
    [pt[0] - tol, pt[1] - tol],
    [pt[0] + tol, pt[1] - tol],
    [pt[0] + tol, pt[1] + tol],
    [pt[0] - tol, pt[1] + tol],
  ]
  if (polygonsOverlapSat(ptPoly, poly, 0)) return true
  for (let i = 0; i < poly.length; i += 1) {
    if (
      point_dist_to_segment(pt, poly[i]!, poly[(i + 1) % poly.length]!) <=
      tol
    ) {
      return true
    }
  }
  return false
}

function count_iso_wire_detach_hits(
  wire: PlannedWire,
  polyMap: ReadonlyMap<string, readonly Point[]>,
): number {
  const fromPoly = polyMap.get(wire.ends[0])
  const toPoly = polyMap.get(wire.ends[1])
  let hits = 0
  if (
    fromPoly &&
    !point_near_convex_poly(
      wire.points[0]!,
      fromPoly,
      ISO_ENDPOINT_TOLERANCE_PX,
    )
  ) {
    hits += 1
  }
  if (
    toPoly &&
    !point_near_convex_poly(
      wire.points.at(-1)!,
      toPoly,
      ISO_ENDPOINT_TOLERANCE_PX,
    )
  ) {
    hits += 1
  }
  return hits
}

function count_pill_vs_polys(
  pillPoly: readonly Point[],
  partPolys: readonly (readonly Point[])[],
): number {
  let hits = 0
  for (const poly of partPolys) {
    if (polygonsOverlapSat(pillPoly, poly, 0.5)) hits += 1
  }
  return hits
}

function other_wire_pill(other: PlannedWire | undefined): Rect | undefined {
  return other?.label && other.labelAt
    ? wirePillRect(other.labelAt, other.label)
    : undefined
}

function count_pill_vs_peer_pills(
  pill: Rect,
  wireIdx: number,
  wires: readonly PlannedWire[],
): number {
  let hits = 0
  for (let i = 0; i < wires.length; i += 1) {
    if (i === wireIdx) continue
    const peer = other_wire_pill(wires[i])
    if (peer && rectsOverlap(pill, peer, 0)) hits += 1
  }
  return hits
}

function wire_segs_hit_rect(
  wire: PlannedWire | undefined,
  rect: Rect,
): boolean {
  if (!wire || wire.points.length < 2) return false
  for (let i = 0; i < wire.points.length - 1; i += 1) {
    if (
      segmentIntersectsRect(wire.points[i]!, wire.points[i + 1]!, rect, 0.5)
    ) {
      return true
    }
  }
  return false
}

function count_pill_vs_peer_wires(
  pill: Rect,
  wireIdx: number,
  wires: readonly PlannedWire[],
): number {
  const padded = inflateRect(pill, 2)
  let hits = 0
  for (let i = 0; i < wires.length; i += 1) {
    if (i === wireIdx) continue
    if (wire_segs_hit_rect(wires[i], padded)) hits += 1
  }
  return hits
}

function count_iso_pill_hits(
  wire: PlannedWire,
  wireIdx: number,
  wires: readonly PlannedWire[],
  partPolys: readonly (readonly Point[])[],
): number {
  if (!wire.label || !wire.labelAt) return 0
  const pill = wirePillRect(wire.labelAt, wire.label)
  return (
    count_pill_vs_polys(rect_to_poly(pill), partPolys) +
    count_pill_vs_peer_pills(pill, wireIdx, wires) +
    count_pill_vs_peer_wires(pill, wireIdx, wires)
  )
}

function audit_single_iso_wire(
  wire: PlannedWire | undefined,
  wireIndex: number,
  wires: readonly PlannedWire[],
  polyMap: ReadonlyMap<string, readonly Point[]>,
  polys: readonly (readonly Point[])[],
): IsoWireCollisionAudit | undefined {
  if (!wire || wire.under || wire.points.length < 2) return undefined
  const detachHits = count_iso_wire_detach_hits(wire, polyMap)
  const pillHits = count_iso_pill_hits(wire, wireIndex, wires, polys)
  const total = detachHits + pillHits
  if (total === 0) return undefined
  return {
    wireIndex,
    wireId: wire.id,
    detachHits,
    pillHits,
    severity: total * WEIGHT_ISO_WIRE,
  }
}

/**
 * Audits non-riser isometric wires (`!wire.under`) for endpoint attachment
 * to `from` and `to` projected silhouettes and pill overlap clearance.
 */
export function auditIsoWires(
  wires: readonly PlannedWire[],
  parts: readonly PlannedPart[],
  origin: Point = [0, 0],
): IsoWireCollisionAudit[] {
  const polys = parts.map((p) => isoPartScreenPolygon(p, origin))
  const polyMap = new Map<string, readonly Point[]>()
  for (let i = 0; i < parts.length; i += 1) {
    polyMap.set(parts[i]!.scopedId, polys[i]!)
  }
  const out: IsoWireCollisionAudit[] = []
  for (let i = 0; i < wires.length; i += 1) {
    const hit = audit_single_iso_wire(wires[i], i, wires, polyMap, polys)
    if (hit) out.push(hit)
  }
  return out
}
