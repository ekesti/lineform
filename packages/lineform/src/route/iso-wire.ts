/**
 * Non-riser isometric wire planner for same-floor and different-elevation
 * non-overlapping parts (including upright `xz`/`yz` screens, raised 3D
 * `lift` volumes, and elevated-to-ground 3D drop-elbows).
 *
 * Every wire attaches cleanly to both endpoints' visible isometric
 * perimeters, routes orthogonally along the isometric `x`/`y` axes avoiding
 * intermediate obstacles, performs vertical `z` transitions only in open
 * space or onto unoccluded back-top rims, and places label pills clear of
 * projected part bodies and sibling pills.
 */

import type {
  EndpointRef,
  PlannedPart,
  PlannedWire,
  Point,
  Rect,
  ResolvedWire,
  Side,
} from '#src/ir'

import {
  UNIT,
  distance,
  facing,
  inflateRect,
  isoExtrusionOffset,
  isoPartLiftPx,
  isoPoint,
  lerp,
  optional,
  parsePlaneAffine,
  projectAffinePt,
  rectCenter,
  rectsOverlap,
  roundedPath,
  segmentIntersectsRect,
  segmentsMidpoint,
  sidePoint,
  wirePillRect,
} from './geom'
import type { EndpointPosition, ResolvedWireEnds } from './ports'

/**
 * Inputs required to plan a non-riser isometric wire.
 */
export interface PlanIsoWireInput {
  readonly wire: ResolvedWire
  readonly fromPart: PlannedPart
  readonly toPart: PlannedPart
  readonly ends: ResolvedWireEnds | undefined
  readonly parts: readonly PlannedPart[]
  readonly ancestors: ReadonlyMap<string, ReadonlySet<string>>
  readonly origin: Point
  readonly placedPills?: readonly Rect[]
  readonly placedSegments?: readonly (readonly [Point, Point])[]
  readonly routeOrtho: (
    start: Point,
    startSide: Side,
    end: Point,
    endSide: Side,
    obstacles: readonly Rect[],
    via?: readonly Point[],
    label?: string,
  ) => Point[]
  readonly pickLabel: (points: readonly Point[]) => Point | undefined
}

const MIN_DIRECT_DROP_Z = 1.0
const SAME_FLOOR_Z_EPS = 0.16
const MIN_VISIBLE_FLOOR_RUN_PX = 24
const FRONT_SHIFT_ALONG = 0.78

/* ---------- Shared 2D Convex Hull, SAT & Isometric Screen Polygons ------- */

function cross_2d(o: Point, a: Point, b: Point): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
}

function cmp_points(a: Point, b: Point): number {
  return a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]
}

function build_hull_chain(sorted: readonly Point[]): Point[] {
  const hull: Point[] = []
  for (const p of sorted) {
    while (
      hull.length >= 2 &&
      cross_2d(hull[hull.length - 2]!, hull[hull.length - 1]!, p) <= 0
    ) {
      hull.pop()
    }
    hull.push(p)
  }
  return hull
}

/**
 * Computes the convex hull of a 2D point cloud via Andrew's monotone chain.
 */
export function convexHull2d(pts: readonly Point[]): Point[] {
  if (pts.length <= 3) return [...pts]
  const sorted = [...pts].sort(cmp_points)
  const lower = build_hull_chain(sorted)
  const upper = build_hull_chain([...sorted].reverse())
  lower.pop()
  upper.pop()
  return [...lower, ...upper]
}

function project_poly_axis(
  poly: readonly Point[],
  ax: number,
  ay: number,
): readonly [number, number] {
  let lo = Infinity
  let hi = -Infinity
  for (const pt of poly) {
    const v = pt[0] * ax + pt[1] * ay
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  return [lo, hi]
}

function edge_separates_polys(
  p0: Point,
  p1: Point,
  a: readonly Point[],
  b: readonly Point[],
  eps: number,
): boolean {
  const ex = p1[0] - p0[0]
  const ey = p1[1] - p0[1]
  const len = Math.hypot(ex, ey)
  if (len < 1e-6) return false
  const [a0, a1] = project_poly_axis(a, -ey / len, ex / len)
  const [b0, b1] = project_poly_axis(b, -ey / len, ex / len)
  return a1 <= b0 + eps || b1 <= a0 + eps
}

function separated_along_edges(
  src: readonly Point[],
  a: readonly Point[],
  b: readonly Point[],
  eps: number,
): boolean {
  for (let i = 0; i < src.length; i += 1) {
    if (
      edge_separates_polys(src[i]!, src[(i + 1) % src.length]!, a, b, eps)
    ) {
      return true
    }
  }
  return false
}

/**
 * Tests whether two 2D convex polygons overlap by more than `eps` pixels
 * using the Separating Axis Theorem (SAT).
 */
export function polygonsOverlapSat(
  a: readonly Point[],
  b: readonly Point[],
  eps = 1.5,
): boolean {
  if (a.length < 3 || b.length < 3) return false
  if (separated_along_edges(a, a, b, eps)) return false
  return !separated_along_edges(b, a, b, eps)
}

function rect_to_poly(r: Rect): Point[] {
  return [
    [r.x, r.y],
    [r.x + r.w, r.y],
    [r.x + r.w, r.y + r.h],
    [r.x, r.y + r.h],
  ]
}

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

function upright_screen_polygon(
  part: PlannedPart,
  base: readonly Point[],
): Point[] {
  const ext = isoExtrusionOffset(
    part.planeOrientation,
    (part.depth ?? 0) * UNIT,
  )
  if (!ext) return convexHull2d(base)
  const back = base.map(([x, y]): Point => [x + ext[0], y + ext[1]])
  return convexHull2d([...base, ...back])
}

function flat_screen_polygon(
  part: PlannedPart,
  base: readonly Point[],
  proj: (lx: number, ly: number) => Point,
): Point[] {
  const liftPx = isoPartLiftPx(part)
  const dropPx = part.drop ?? 0
  const top =
    liftPx > 0 ? project_rect_corners(part.rect, proj, -liftPx) : base
  const bot =
    dropPx > 0 ? project_rect_corners(part.rect, proj, dropPx) : base
  return convexHull2d([...top, ...bot])
}

/**
 * Computes the exact projected 2D screen-space convex silhouette polygon of
 * an isometric part (including upward `lift`, downward `drop`, or upright
 * `xz`/`yz` back-extrusion).
 */
export function isoPartScreenPolygon(
  part: PlannedPart,
  origin: Point,
): Point[] {
  if (!part.plane) return rect_to_poly(part.rect)
  const proj = make_part_projector(part, origin)
  const base = project_rect_corners(part.rect, proj)
  return isUprightIsoPart(part)
    ? upright_screen_polygon(part, base)
    : flat_screen_polygon(part, base, proj)
}

/**
 * Returns `true` when `part` stands upright on an `xz` or `yz` isometric
 * wall plane.
 */
export function isUprightIsoPart(part: PlannedPart): boolean {
  return part.planeOrientation === 'xz' || part.planeOrientation === 'yz'
}

function iso_part_footprint(part: PlannedPart): Rect {
  const { x, y, w } = part.rect
  if (part.planeOrientation === 'xz') {
    return { x, y: y - 2, w, h: 4 }
  }
  if (part.planeOrientation === 'yz') {
    return { x: x - 2, y: y - w, w: 4, h: w }
  }
  return part.rect
}

function is_dropping_onto_raised(
  baseFrom: number,
  baseTo: number,
  toPart: PlannedPart,
): boolean {
  return baseFrom > baseTo + 0.01 && !isUprightIsoPart(toPart)
}

function resolve_iso_attach_zs(
  fromPart: PlannedPart,
  toPart: PlannedPart,
): readonly [number, number] {
  const baseFrom = fromPart.z ?? 0
  const baseTo = toPart.z ?? 0
  const zTo = is_dropping_onto_raised(baseFrom, baseTo, toPart)
    ? baseTo + isoPartLiftPx(toPart) / UNIT
    : baseTo
  return [baseFrom, zTo]
}

function upright_xz_end(
  part: PlannedPart,
  peerFoot: Rect,
  ref: EndpointRef,
): EndpointPosition {
  const along = ref.along ?? 0.5
  const [, py] = rectCenter(peerFoot)
  const side: Side = py >= part.rect.y ? 's' : 'n'
  return {
    at: [part.rect.x + part.rect.w * along, part.rect.y],
    side,
    along,
  }
}

function upright_yz_end(
  part: PlannedPart,
  peerFoot: Rect,
  ref: EndpointRef,
): EndpointPosition {
  const along = ref.along ?? 0.5
  const [px] = rectCenter(peerFoot)
  const side: Side = px >= part.rect.x ? 'e' : 'w'
  return {
    at: [part.rect.x, part.rect.y - part.rect.w * along],
    side,
    along,
  }
}

function horizontal_iso_end(
  part: PlannedPart,
  peerFoot: Rect,
  ref: EndpointRef,
  fallback: EndpointPosition | undefined,
  recomputeFacing: boolean,
): EndpointPosition {
  if (fallback && !recomputeFacing) return fallback
  const side = ref.side ?? facing(part.rect, peerFoot)
  const along = ref.along ?? 0.5
  return { at: sidePoint(part.rect, side, along), side, along }
}

function resolve_iso_end(
  part: PlannedPart,
  peer: PlannedPart,
  ref: EndpointRef,
  fallback: EndpointPosition | undefined,
): EndpointPosition {
  const peerFoot = iso_part_footprint(peer)
  if (part.planeOrientation === 'xz') {
    return upright_xz_end(part, peerFoot, ref)
  }
  if (part.planeOrientation === 'yz') {
    return upright_yz_end(part, peerFoot, ref)
  }
  return horizontal_iso_end(
    part,
    peerFoot,
    ref,
    fallback,
    isUprightIsoPart(peer),
  )
}

function part_z_span(part: PlannedPart): readonly [number, number] {
  const z = part.z ?? 0
  if (isUprightIsoPart(part)) return [z, z + part.rect.h / UNIT]
  const lo = z - (part.drop ?? 0) / UNIT
  const hi = z + isoPartLiftPx(part) / UNIT
  return [lo, hi]
}

function z_hits_level(lo: number, hi: number, level: number): boolean {
  return level >= lo - 0.1 && level <= hi + 0.1
}

function is_iso_ancestor(
  id: string,
  fromId: string,
  toId: string,
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  return Boolean(
    ancestors.get(fromId)?.has(id) ?? ancestors.get(toId)?.has(id),
  )
}

function is_blocking_iso_part(
  part: PlannedPart,
  fromPart: PlannedPart,
  toPart: PlannedPart,
  zFrom: number,
  zTo: number,
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  if (part === fromPart || part === toPart) return false
  if (
    is_iso_ancestor(
      part.scopedId,
      fromPart.scopedId,
      toPart.scopedId,
      ancestors,
    )
  ) {
    return false
  }
  const [lo, hi] = part_z_span(part)
  return z_hits_level(lo, hi, zFrom) || z_hits_level(lo, hi, zTo)
}

function collect_iso_local_obstacles(
  fromPart: PlannedPart,
  toPart: PlannedPart,
  zFrom: number,
  zTo: number,
  parts: readonly PlannedPart[],
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): Rect[] {
  const out: Rect[] = []
  for (const part of parts) {
    if (
      is_blocking_iso_part(part, fromPart, toPart, zFrom, zTo, ancestors)
    ) {
      out.push(iso_part_footprint(part))
    }
  }
  return out
}

function project_pt(pt: Point, z: number, origin: Point): Point {
  return isoPoint([pt[0] / UNIT, pt[1] / UNIT], z, origin)
}

function project_pts(
  pts: readonly Point[],
  z: number,
  origin: Point,
): Point[] {
  return pts.map((pt) => project_pt(pt, z, origin))
}

function polyline_total_len(pts: readonly Point[]): number {
  let total = 0
  for (let i = 0; i < pts.length - 1; i += 1) {
    total += distance(pts[i]!, pts[i + 1]!)
  }
  return total
}

function split_polyline_at_half(pts: readonly Point[]): {
  readonly first: Point[]
  readonly split: Point
  readonly second: Point[]
} {
  const half = polyline_total_len(pts) / 2
  let acc = 0
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i]!
    const b = pts[i + 1]!
    const seg = distance(a, b)
    if (acc + seg >= half && seg > 1e-4) {
      const split = lerp(a, b, (half - acc) / seg)
      return {
        first: [...pts.slice(0, i + 1), split],
        split,
        second: [split, ...pts.slice(i + 1)],
      }
    }
    acc += seg
  }
  const mid = lerp(pts[0]!, pts.at(-1)!, 0.5)
  return { first: [pts[0]!, mid], split: mid, second: [mid, pts.at(-1)!] }
}

function can_direct_drop_on_target(
  zFrom: number,
  zTo: number,
  endSide: Side,
  toPart: PlannedPart,
): boolean {
  if (isUprightIsoPart(toPart)) return false
  if (zFrom - zTo < MIN_DIRECT_DROP_Z) return false
  return endSide === 'n' || endSide === 'w'
}

function dedupe_screen_points(pts: readonly Point[]): Point[] {
  const out: Point[] = []
  for (const pt of pts) {
    const prev = out.at(-1)
    if (!prev || distance(prev, pt) > 0.25) out.push(pt)
  }
  return out
}

function project_near_same_z(
  localPts: readonly Point[],
  zFrom: number,
  zTo: number,
  origin: Point,
): Point[] {
  const projected = project_pts(localPts, zFrom, origin)
  if (Math.abs(zFrom - zTo) >= 0.01 && projected.length >= 2) {
    projected[projected.length - 1] = project_pt(
      localPts.at(-1)!,
      zTo,
      origin,
    )
  }
  return dedupe_screen_points(projected)
}

function project_iso_3d_polyline(
  localPts: readonly Point[],
  zFrom: number,
  zTo: number,
  endSide: Side,
  toPart: PlannedPart,
  origin: Point,
): Point[] {
  if (Math.abs(zFrom - zTo) <= SAME_FLOOR_Z_EPS) {
    return project_near_same_z(localPts, zFrom, zTo, origin)
  }
  if (can_direct_drop_on_target(zFrom, zTo, endSide, toPart)) {
    const endLocal = localPts.at(-1)!
    return dedupe_screen_points([
      ...project_pts(localPts, zFrom, origin),
      project_pt(endLocal, zTo, origin),
    ])
  }
  const { first, second } = split_polyline_at_half(localPts)
  return dedupe_screen_points([
    ...project_pts(first, zFrom, origin),
    ...project_pts(second, zTo, origin),
  ])
}

const ISO_PILL_OFFSETS: readonly Point[] = [
  [0, 0],
  [0, 14],
  [0, -14],
  [0, 24],
  [0, -24],
  [-18, 16],
  [18, 16],
  [-18, -16],
  [18, -16],
  [0, 36],
  [0, -36],
  [-28, 22],
  [28, 22],
  [-28, -22],
  [28, -22],
  [-34, 0],
  [34, 0],
  [0, 48],
  [0, -48],
  [-36, 34],
  [36, 34],
]

function sample_iso_anchors(pts: readonly Point[]): Point[] {
  const anchors: Point[] = []
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i]!
    const b = pts[i + 1]!
    if (distance(a, b) < 12) continue
    anchors.push(lerp(a, b, 0.5), lerp(a, b, 0.35), lerp(a, b, 0.65))
  }
  for (let i = 1; i < pts.length - 1; i += 1) anchors.push(pts[i]!)
  return anchors.length > 0 ? anchors : [lerp(pts[0]!, pts.at(-1)!, 0.5)]
}

function count_poly_pill_hits(
  pillPoly: readonly Point[],
  partPolys: readonly (readonly Point[])[],
): number {
  let hits = 0
  for (const poly of partPolys) {
    if (polygonsOverlapSat(pillPoly, poly, 0.5)) hits += 1
  }
  return hits
}

function count_peer_pill_hits(
  pill: Rect,
  placedPills: readonly Rect[],
): number {
  let hits = 0
  for (const peer of placedPills) {
    if (rectsOverlap(pill, peer, 1)) hits += 1
  }
  return hits
}

function count_peer_seg_hits(
  pill: Rect,
  placedSegments: readonly (readonly [Point, Point])[],
): number {
  const padded = inflateRect(pill, 4)
  let hits = 0
  for (const [a, b] of placedSegments) {
    if (segmentIntersectsRect(a, b, padded, 0.5)) hits += 1
  }
  return hits
}

function count_mid_marker_hit(
  pill: Rect,
  midAt: Point | undefined,
): number {
  if (!midAt) return 0
  const midBox: Rect = { x: midAt[0] - 8, y: midAt[1] - 8, w: 16, h: 16 }
  return rectsOverlap(pill, midBox, 2) ? 1 : 0
}

function score_iso_pill_pt(
  pt: Point,
  offsetDist: number,
  label: string,
  partPolys: readonly (readonly Point[])[],
  placedPills: readonly Rect[],
  placedSegments: readonly (readonly [Point, Point])[],
  midAt: Point | undefined,
): number {
  const pill = wirePillRect(pt, label)
  const polyHits = count_poly_pill_hits(rect_to_poly(pill), partPolys)
  const peerHits = count_peer_pill_hits(pill, placedPills)
  const segHits = count_peer_seg_hits(pill, placedSegments)
  const midHit = count_mid_marker_hit(pill, midAt)
  return (polyHits + peerHits + segHits + midHit) * 50_000 + offsetDist
}

function pick_iso_wire_label(
  screenPts: readonly Point[],
  label: string,
  parts: readonly PlannedPart[],
  placedPills: readonly Rect[],
  placedSegments: readonly (readonly [Point, Point])[],
  midAt: Point | undefined,
  origin: Point,
): Point {
  const partPolys = parts.map((p) => isoPartScreenPolygon(p, origin))
  const anchors = sample_iso_anchors(screenPts)
  let best = anchors[0]!
  let bestScore = Infinity
  for (const [dx, dy] of ISO_PILL_OFFSETS) {
    const offDist = Math.hypot(dx, dy)
    for (const anchor of anchors) {
      const cand: Point = [anchor[0] + dx, anchor[1] + dy]
      const score = score_iso_pill_pt(
        cand,
        offDist,
        label,
        partPolys,
        placedPills,
        placedSegments,
        midAt,
      )
      if (score < bestScore) {
        bestScore = score
        best = cand
      }
    }
    if (bestScore < 50_000) return best
  }
  return best
}

function point_inside_convex_poly(
  pt: Point,
  poly: readonly Point[],
): boolean {
  const probe: Point[] = [
    [pt[0] - 0.5, pt[1] - 0.5],
    [pt[0] + 0.5, pt[1] - 0.5],
    [pt[0] + 0.5, pt[1] + 0.5],
    [pt[0] - 0.5, pt[1] + 0.5],
  ]
  return polygonsOverlapSat(probe, poly, 0)
}

function bisect_poly_boundary(
  a: Point,
  b: Point,
  poly: readonly Point[],
  startInside: boolean,
): Point {
  let lo = 0
  let hi = 1
  for (let iter = 0; iter < 12; iter += 1) {
    const mid = (lo + hi) / 2
    const inside = point_inside_convex_poly(lerp(a, b, mid), poly)
    if (inside === startInside) lo = mid
    else hi = mid
  }
  return lerp(a, b, startInside ? hi : lo)
}

function find_seg_poly_exit(
  a: Point,
  b: Point,
  poly: readonly Point[],
): Point | undefined {
  for (let k = 1; k <= 16; k += 1) {
    const pt = lerp(a, b, k / 16)
    if (!point_inside_convex_poly(pt, poly)) {
      return bisect_poly_boundary(lerp(a, b, (k - 1) / 16), pt, poly, true)
    }
  }
  return undefined
}

function find_seg_poly_entry(
  a: Point,
  b: Point,
  poly: readonly Point[],
): Point | undefined {
  for (let k = 1; k <= 16; k += 1) {
    const pt = lerp(a, b, k / 16)
    if (point_inside_convex_poly(pt, poly)) {
      return bisect_poly_boundary(lerp(a, b, (k - 1) / 16), pt, poly, false)
    }
  }
  return undefined
}

function trim_polyline_start_from_poly(
  pts: readonly Point[],
  poly: readonly Point[],
): Point[] {
  if (pts.length < 2 || !point_inside_convex_poly(pts[0]!, poly)) {
    return [...pts]
  }
  for (let i = 0; i < pts.length - 1; i += 1) {
    const exit = find_seg_poly_exit(pts[i]!, pts[i + 1]!, poly)
    if (exit) return dedupe_screen_points([exit, ...pts.slice(i + 1)])
  }
  return [...pts]
}

function trim_polyline_end_at_poly(
  pts: readonly Point[],
  poly: readonly Point[],
): Point[] {
  if (pts.length < 2 || !point_inside_convex_poly(pts.at(-1)!, poly)) {
    return [...pts]
  }
  for (let i = 0; i < pts.length - 1; i += 1) {
    const entry = find_seg_poly_entry(pts[i]!, pts[i + 1]!, poly)
    if (entry) return dedupe_screen_points([...pts.slice(0, i + 1), entry])
  }
  return [...pts]
}

function should_trim_base_poly(
  part: PlannedPart,
  attachZ: number,
): boolean {
  return (
    !isUprightIsoPart(part) &&
    isoPartLiftPx(part) > 0 &&
    attachZ <= (part.z ?? 0) + 0.01
  )
}

function apply_valid_trim(current: Point[], candidate: Point[]): Point[] {
  return candidate.length >= 2 && polyline_total_len(candidate) >= 4
    ? candidate
    : current
}

function trim_screen_pts_to_silhouettes(
  screenPts: readonly Point[],
  fromPart: PlannedPart,
  toPart: PlannedPart,
  zFrom: number,
  zTo: number,
  origin: Point,
): Point[] {
  let out = [...screenPts]
  if (should_trim_base_poly(fromPart, zFrom)) {
    out = apply_valid_trim(
      out,
      trim_polyline_start_from_poly(
        out,
        isoPartScreenPolygon(fromPart, origin),
      ),
    )
  }
  if (should_trim_base_poly(toPart, zTo)) {
    out = apply_valid_trim(
      out,
      trim_polyline_end_at_poly(out, isoPartScreenPolygon(toPart, origin)),
    )
  }
  return out
}

function has_explicit_wire_layout(wire: ResolvedWire): boolean {
  return (
    wire.from.along !== undefined ||
    wire.to.along !== undefined ||
    Boolean(wire.via?.length)
  )
}

function can_shift_front_along(
  wire: ResolvedWire,
  fromPart: PlannedPart,
  toPart: PlannedPart,
  zFrom: number,
  zTo: number,
): boolean {
  if (Math.abs(zFrom - zTo) > 0.01 || has_explicit_wire_layout(wire)) {
    return false
  }
  return (
    should_trim_base_poly(toPart, zTo) ||
    should_trim_base_poly(fromPart, zFrom)
  )
}

function shift_end_along(
  part: PlannedPart,
  end: EndpointPosition,
  along: number,
): EndpointPosition {
  if (isUprightIsoPart(part)) return end
  return {
    at: sidePoint(part.rect, end.side, along),
    side: end.side,
    along,
  }
}

function route_and_project_iso_wire(
  input: PlanIsoWireInput,
  startEnd: EndpointPosition,
  targetEnd: EndpointPosition,
  zFrom: number,
  zTo: number,
  localObs: readonly Rect[],
): Point[] {
  const localVia = input.wire.via?.map(([x, y]): Point => [
    x * UNIT,
    y * UNIT,
  ])
  const localPts = input.routeOrtho(
    startEnd.at,
    startEnd.side,
    targetEnd.at,
    targetEnd.side,
    localObs,
    localVia,
    input.wire.label,
  )
  const rawScreen = project_iso_3d_polyline(
    localPts,
    zFrom,
    zTo,
    targetEnd.side,
    input.toPart,
    input.origin,
  )
  return trim_screen_pts_to_silhouettes(
    rawScreen,
    input.fromPart,
    input.toPart,
    zFrom,
    zTo,
    input.origin,
  )
}

function shared_axis_alongs(
  a0: number,
  aLen: number,
  b0: number,
  bLen: number,
  frac: number,
): readonly [number, number] | undefined {
  const lo = Math.max(a0, b0)
  const hi = Math.min(a0 + aLen, b0 + bLen)
  if (hi - lo < 8) return undefined
  const coord = lo + (hi - lo) * frac
  return [(coord - a0) / aLen, (coord - b0) / bLen]
}

function is_opposing_horiz(sSide: Side, eSide: Side): boolean {
  return (
    (sSide === 'e' && eSide === 'w') || (sSide === 'w' && eSide === 'e')
  )
}

function is_opposing_vert(sSide: Side, eSide: Side): boolean {
  return (
    (sSide === 's' && eSide === 'n') || (sSide === 'n' && eSide === 's')
  )
}

function aligned_front_alongs(
  fromRect: Rect,
  toRect: Rect,
  sSide: Side,
  eSide: Side,
): readonly [number, number] {
  if (is_opposing_horiz(sSide, eSide)) {
    const pair = shared_axis_alongs(
      fromRect.y,
      fromRect.h,
      toRect.y,
      toRect.h,
      FRONT_SHIFT_ALONG,
    )
    if (pair) return pair
  }
  if (is_opposing_vert(sSide, eSide)) {
    const pair = shared_axis_alongs(
      fromRect.x,
      fromRect.w,
      toRect.x,
      toRect.w,
      FRONT_SHIFT_ALONG,
    )
    if (pair) return pair
  }
  return [FRONT_SHIFT_ALONG, FRONT_SHIFT_ALONG]
}

function choose_iso_screen_pts(
  input: PlanIsoWireInput,
  startEnd: EndpointPosition,
  targetEnd: EndpointPosition,
  zFrom: number,
  zTo: number,
  localObs: readonly Rect[],
): Point[] {
  const basePts = route_and_project_iso_wire(
    input,
    startEnd,
    targetEnd,
    zFrom,
    zTo,
    localObs,
  )
  if (
    polyline_total_len(basePts) >= MIN_VISIBLE_FLOOR_RUN_PX ||
    !can_shift_front_along(
      input.wire,
      input.fromPart,
      input.toPart,
      zFrom,
      zTo,
    )
  ) {
    return basePts
  }
  const [fAlong, tAlong] = aligned_front_alongs(
    input.fromPart.rect,
    input.toPart.rect,
    startEnd.side,
    targetEnd.side,
  )
  const shiftedPts = route_and_project_iso_wire(
    input,
    shift_end_along(input.fromPart, startEnd, fAlong),
    shift_end_along(input.toPart, targetEnd, tAlong),
    zFrom,
    zTo,
    localObs,
  )
  return polyline_total_len(shiftedPts) > polyline_total_len(basePts) + 6
    ? shiftedPts
    : basePts
}

function polyline_segments(
  points: readonly Point[],
): (readonly [Point, Point])[] {
  const segs: (readonly [Point, Point])[] = []
  for (let i = 0; i < points.length - 1; i += 1) {
    segs.push([points[i]!, points[i + 1]!])
  }
  return segs
}

function build_iso_mid_fields(
  wire: ResolvedWire,
  points: readonly Point[],
): Pick<PlannedWire, 'mid' | 'midAt' | 'midAngle'> {
  if (!wire.mid || points.length < 2) return {}
  const mid = segmentsMidpoint(polyline_segments(points))
  return {
    mid: wire.mid,
    ...optional('midAt', mid?.at),
    ...optional('midAngle', mid?.angle),
  }
}

function resolve_iso_wire_label(
  screenPts: readonly Point[],
  midAt: Point | undefined,
  input: PlanIsoWireInput,
): Point | undefined {
  if (!input.wire.label) return undefined
  return pick_iso_wire_label(
    screenPts,
    input.wire.label,
    input.parts,
    input.placedPills ?? [],
    input.placedSegments ?? [],
    midAt,
    input.origin,
  )
}

/**
 * Plans a non-riser isometric wire (same-floor orthogonal or cross-Z 3D
 * drop-elbow / stepped connector) cleanly attached at both ends.
 */
export function planNonRiserIsoWire(input: PlanIsoWireInput): PlannedWire {
  const { wire, fromPart, toPart, ends } = input
  const [zFrom, zTo] = resolve_iso_attach_zs(fromPart, toPart)
  const startEnd = resolve_iso_end(fromPart, toPart, wire.from, ends?.from)
  const targetEnd = resolve_iso_end(toPart, fromPart, wire.to, ends?.to)
  const localObs = collect_iso_local_obstacles(
    fromPart,
    toPart,
    zFrom,
    zTo,
    input.parts,
    input.ancestors,
  )
  const screenPts = choose_iso_screen_pts(
    input,
    startEnd,
    targetEnd,
    zFrom,
    zTo,
    localObs,
  )
  const midFields = build_iso_mid_fields(wire, screenPts)
  const labelAt = resolve_iso_wire_label(screenPts, midFields.midAt, input)
  return {
    id: wire.id,
    points: screenPts,
    d: roundedPath(screenPts),
    style: wire.style,
    arrow: wire.arrow,
    ends: [wire.from.nodeId, wire.to.nodeId],
    accent: wire.accent,
    ...midFields,
    ...optional('start', wire.start),
    ...optional('end', wire.end),
    ...optional('curve', wire.curve),
    ...optional('color', wire.color),
    ...optional('label', wire.label),
    ...optional('labelAt', labelAt),
    ...optional('layer', wire.layer),
    ...optional('span', wire.span),
  }
}
