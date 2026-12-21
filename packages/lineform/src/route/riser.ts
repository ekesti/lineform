/**
 * Smart isometric vertical riser planner:
 *
 * - Minimizes upper-plate slab occlusion (`t_max = min(x1 - u, y1 - v)`) by
 *   preferring unoccluded front-right / front-left rim lanes.
 * - Avoids front-left plate title zones and centered nested leaf labels.
 * - Tracks already-placed risers in the scene so concurrent risers with
 *   overlapping Z intervals (multi-tier fanouts, skip-layer drops, or
 *   bidirectional risers) automatically separate into parallel screen-X
 *   lanes while adjacent chain links align into a crisp vertical cascade.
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
  ISO_STORE_LIFT,
  SLAB_DROP,
  UNIT,
  estimateTextWidthPx,
  formatPoint,
  isoPoint,
  optional,
  pointInRect,
} from './geom'

/**
 * Spatial record of a previously placed isometric riser used to separate
 * concurrent risers with overlapping Z intervals.
 */
export interface PlacedRiser {
  readonly screenX: number
  readonly zLo: number
  readonly zHi: number
  readonly at: Point
}

const PLATE_RIM_INSET_U = 0.75
const MIN_RISER_SX_GAP = 26
const WEIGHT_PLATE_LABEL = 100_000
const WEIGHT_RISER_COLLISION = 90_000
const WEIGHT_CHILD_LABEL = 80_000
const WEIGHT_OCCLUSION_U = 500
const WEIGHT_SLOT_ORDER = 25

const FRONT_RIGHT_FYS: readonly number[] = [0.55, 0.3, 0.8, 0.14]
const FRONT_LEFT_FXS: readonly number[] = [0.76, 0.54, 0.32]
const LEAF_CANDIDATE_FRACS: readonly Point[] = [
  [0.84, 0.86],
  [0.84, 0.18],
  [0.18, 0.86],
  [0.18, 0.18],
  [0.5, 0.88],
  [0.5, 0.16],
]

function is_leaf_iso_target(part: PlannedPart): boolean {
  return part.shape !== 'plate'
}

function overlap_rect(a: Rect, b: Rect): Rect | undefined {
  const x0 = Math.max(a.x, b.x)
  const y0 = Math.max(a.y, b.y)
  const x1 = Math.min(a.x + a.w, b.x + b.w)
  const y1 = Math.min(a.y + a.h, b.y + b.h)
  return x1 > x0 && y1 > y0
    ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
    : undefined
}

function lower_part_lift(part: PlannedPart): number {
  return part.shape === 'store' && Boolean(part.plane) ? ISO_STORE_LIFT : 0
}

function pick_upper_part(a: PlannedPart, b: PlannedPart): PlannedPart {
  return (a.z ?? 0) >= (b.z ?? 0) ? a : b
}

function part_riser_z(part: PlannedPart, upper: PlannedPart): number {
  const z = part.z ?? 0
  if (part === upper) return part.drop ? z - SLAB_DROP : z
  return z + lower_part_lift(part)
}

function find_enclosing_plate(
  part: PlannedPart,
  parts: readonly PlannedPart[],
): PlannedPart {
  if (part.shape === 'plate') return part
  const z = part.z ?? 0
  const host = parts.find(
    (p) => p.shape === 'plate' && (p.z ?? 0) === z && p.plane !== undefined,
  )
  return host ?? part
}

function plate_label_zone(plate: PlannedPart): Rect | undefined {
  if (plate.shape !== 'plate' || !plate.label) return undefined
  const labelW = estimateTextWidthPx(plate.label, 13.5, false) * 1.08 + 16
  const blockH = plate.note ? 34 : 22
  return {
    x: plate.rect.x + 6,
    y: plate.rect.y + plate.rect.h - blockH - 6,
    w: Math.min(plate.rect.w - 8, labelW),
    h: blockH + 8,
  }
}

function child_label_zone(part: PlannedPart): Rect {
  const estW = part.label
    ? estimateTextWidthPx(part.label, 13.5, false) * 1.1 + 8
    : part.rect.w * 0.64
  const w = Math.min(part.rect.w - 6, estW)
  const h = Math.min(part.rect.h * 0.52, part.note ? 32 : 22)
  return {
    x: part.rect.x + (part.rect.w - w) / 2,
    y: part.rect.y + (part.rect.h - h) / 2,
    w,
    h,
  }
}

function in_z_band(z: number, zLo: number, zHi: number): boolean {
  return z >= zLo - 0.01 && z <= zHi + 0.01
}

function part_in_plate_band(
  part: PlannedPart,
  zLo: number,
  zHi: number,
): boolean {
  return part.shape === 'plate' && in_z_band(part.z ?? 0, zLo, zHi)
}

function hits_plate_label(
  part: PlannedPart,
  ptPx: Point,
  zLo: number,
  zHi: number,
): boolean {
  if (!part_in_plate_band(part, zLo, zHi)) return false
  const zone = plate_label_zone(part)
  return Boolean(zone && pointInRect(ptPx, zone, 4))
}

function hits_any_plate_label(
  ptPx: Point,
  zLo: number,
  zHi: number,
  parts: readonly PlannedPart[],
): boolean {
  return parts.some((part) => hits_plate_label(part, ptPx, zLo, zHi))
}

function hits_child_label(
  part: PlannedPart,
  ptPx: Point,
  zLo: number,
  zHi: number,
): boolean {
  if (part.shape === 'plate' || !in_z_band(part.z ?? 0, zLo, zHi)) {
    return false
  }
  return pointInRect(ptPx, child_label_zone(part), 2)
}

function hits_any_child_label(
  ptPx: Point,
  zLo: number,
  zHi: number,
  parts: readonly PlannedPart[],
): boolean {
  return parts.some((part) => hits_child_label(part, ptPx, zLo, zHi))
}

function z_intervals_overlap(
  aLo: number,
  aHi: number,
  bLo: number,
  bHi: number,
): boolean {
  return aLo < bHi - 0.01 && bLo < aHi - 0.01
}

function count_riser_conflicts(
  screenX: number,
  zLo: number,
  zHi: number,
  placed: readonly PlacedRiser[],
): number {
  let hits = 0
  for (const prev of placed) {
    if (
      z_intervals_overlap(zLo, zHi, prev.zLo, prev.zHi) &&
      Math.abs(screenX - prev.screenX) < MIN_RISER_SX_GAP
    ) {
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

function build_plate_rim_candidates(region: Rect): Point[] {
  const insetX = Math.min(PLATE_RIM_INSET_U * UNIT, region.w * 0.22)
  const insetY = Math.min(PLATE_RIM_INSET_U * UNIT, region.h * 0.22)
  const rightX = region.x + region.w - insetX
  const frontY = region.y + region.h - insetY
  const out: Point[] = []
  for (const fy of FRONT_RIGHT_FYS) {
    out.push([rightX / UNIT, (region.y + region.h * fy) / UNIT])
  }
  for (const fx of FRONT_LEFT_FXS) {
    out.push([(region.x + region.w * fx) / UNIT, frontY / UNIT])
  }
  return out
}

function is_usable_overlap(rect: Rect | undefined): rect is Rect {
  return Boolean(rect && rect.w >= 14 && rect.h >= 14)
}

function resolve_leaf_region(a: PlannedPart, b: PlannedPart): Rect {
  const target = is_leaf_iso_target(b) ? b : a
  const other = target === b ? a : b
  if (!is_leaf_iso_target(other)) return target.rect
  const shared = overlap_rect(a.rect, b.rect)
  return is_usable_overlap(shared) ? shared : target.rect
}

function build_leaf_candidates(a: PlannedPart, b: PlannedPart): Point[] {
  const region = resolve_leaf_region(a, b)
  return LEAF_CANDIDATE_FRACS.map(([fx, fy]) => [
    (region.x + region.w * fx) / UNIT,
    (region.y + region.h * fy) / UNIT,
  ])
}

function build_riser_candidates(a: PlannedPart, b: PlannedPart): Point[] {
  if (is_leaf_iso_target(a) || is_leaf_iso_target(b)) {
    return build_leaf_candidates(a, b)
  }
  const region = overlap_rect(a.rect, b.rect) ?? a.rect
  return build_plate_rim_candidates(region)
}

interface _RiserScoreEnv {
  readonly zLo: number
  readonly zHi: number
  readonly upperPlate: PlannedPart
  readonly origin: Point
  readonly parts: readonly PlannedPart[]
  readonly placed: readonly PlacedRiser[]
}

function candidate_screen_x(at: Point, origin: Point): number {
  return isoPoint(at, 0, origin)[0]
}

function score_riser_candidate(
  at: Point,
  slotIndex: number,
  env: _RiserScoreEnv,
): number {
  const ptPx: Point = [at[0] * UNIT, at[1] * UNIT]
  const sx = candidate_screen_x(at, env.origin)
  let score =
    occluded_units(at[0], at[1], env.upperPlate) * WEIGHT_OCCLUSION_U +
    slotIndex * WEIGHT_SLOT_ORDER
  if (hits_any_plate_label(ptPx, env.zLo, env.zHi, env.parts)) {
    score += WEIGHT_PLATE_LABEL
  }
  if (hits_any_child_label(ptPx, env.zLo, env.zHi, env.parts)) {
    score += WEIGHT_CHILD_LABEL
  }
  score +=
    count_riser_conflicts(sx, env.zLo, env.zHi, env.placed) *
    WEIGHT_RISER_COLLISION
  return score
}

function pick_best_riser_at(
  a: PlannedPart,
  b: PlannedPart,
  env: _RiserScoreEnv,
): Point {
  const candidates = build_riser_candidates(a, b)
  let best = candidates[0] ?? [0.85, 0.55]
  let bestScore = Infinity
  for (let i = 0; i < candidates.length; i += 1) {
    const cand = candidates[i]!
    const score = score_riser_candidate(cand, i, env)
    if (score < bestScore) {
      bestScore = score
      best = cand
    }
  }
  return best
}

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
  screenX: number,
  zLo: number,
  zHi: number,
  at: Point,
): void {
  placedRisers?.push({ screenX, zLo, zHi, at })
}

/**
 * Plans an isometric vertical riser dropping between two elevated plates or
 * nested parts through the unified `isoPoint(at, z + lift, origin)`
 * projection, preferring unoccluded front-rim lanes, avoiding plate/child
 * labels, separating concurrent overlapping-Z risers, and centering any
 * label pill on the visible unoccluded shaft.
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
  const at =
    wire.at ??
    pick_best_riser_at(fromPart, toPart, {
      zLo,
      zHi,
      upperPlate,
      origin,
      parts,
      placed: placedRisers ?? [],
    })
  const start = isoPoint(at, part_riser_z(fromPart, upper), origin)
  const end = isoPoint(at, part_riser_z(toPart, upper), origin)
  record_placed_riser(placedRisers, start[0], zLo, zHi, at)
  const labelAt = compute_visible_label_at(start, end, at, upperPlate)
  return build_riser_wire(
    wire,
    start,
    end,
    underId ?? upper.scopedId,
    labelAt,
  )
}

export { pick_upper_part }
