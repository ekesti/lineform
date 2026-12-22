/**
 * Post-routing horizontal & vertical corridor alignment for orthogonal wire
 * label pills. Computes exact obstacle-, group-header/badge/border-, and
 * wire-crossing-free intervals for each labeled segment, aligns sibling
 * horizontal corridor pills onto one shared vertical X axis and sibling
 * vertical corridor pills onto one shared horizontal Y baseline, and shifts
 * any obstructed pill cleanly away from obstacles and crossings.
 */

import type { PlannedPart, PlannedWire, Point, Rect } from '#src/ir'

import { sampleWireSegments } from './curves'
import {
  groupLabelObstacles,
  inflateRect,
  pointInRect,
  rectsOverlap,
  round,
  wirePillRect,
  wirePillWidthPx,
} from './geom'

const PILL_HALF_H = 8
const PILL_ROW_MIN_SEP = 18
const PILL_COL_MIN_GAP = 6
const BUNDLE_MAX_Y_GAP = 160
const BUNDLE_MAX_X_GAP = 280
const CORNER_MARGIN_PX = 6
const END_MARGIN_PX = 2
const PART_PAD_PX = 2
const WIRE_CLEARANCE_PX = 3

type _Axis = 'h' | 'v'
type _Span = readonly [number, number]

interface _WireSegment {
  readonly wireIndex: number
  readonly segIndex: number
  readonly a: Point
  readonly b: Point
}

interface _CorridorSlot {
  readonly axis: _Axis
  readonly wireIndex: number
  readonly fixed: number
  readonly lo: number
  readonly hi: number
  readonly halfW: number
  readonly outsideGroups: boolean
}

interface _SlotContext {
  readonly wireIndex: number
  readonly label: string
  readonly partRects: readonly Rect[]
  readonly groups: readonly PlannedPart[]
  readonly groupObstacles: readonly Rect[]
  readonly allSegments: readonly _WireSegment[]
}

interface _CorridorBundle {
  readonly axis: _Axis
  readonly members: _CorridorSlot[]
  intLo: number
  intHi: number
  readonly outsideGroups: boolean
}

function is_orthogonal_plan_wire(wire: PlannedWire): boolean {
  return wire.curve !== 'smooth' && !wire.under && wire.points.length >= 2
}

function is_alignable_wire(wire: PlannedWire): boolean {
  if (!wire.label || !wire.labelAt) return false
  return is_orthogonal_plan_wire(wire) && wire.ends[0] !== wire.ends[1]
}

function is_vertical_segment(
  a: Point | undefined,
  b: Point | undefined,
): boolean {
  if (!a || !b) return false
  return Math.abs(a[0] - b[0]) <= 0.5 && Math.abs(b[1] - a[1]) >= 1
}

function is_horizontal_segment(
  a: Point | undefined,
  b: Point | undefined,
): boolean {
  if (!a || !b) return false
  return Math.abs(a[1] - b[1]) <= 0.5 && Math.abs(b[0] - a[0]) >= 1
}

function is_vertical_flow_wire(wire: PlannedWire): boolean {
  const { points } = wire
  if (points.length < 2) return false
  return (
    is_vertical_segment(points[0], points[1]) ||
    is_vertical_segment(points.at(-2), points.at(-1))
  )
}

function push_segment_if_valid(
  a: Point | undefined,
  b: Point | undefined,
  wireIndex: number,
  segIndex: number,
  out: _WireSegment[],
): void {
  if (a && b) out.push({ wireIndex, segIndex, a, b })
}

function collect_wire_segments(
  wire: PlannedWire,
  wireIndex: number,
  out: _WireSegment[],
): void {
  const segs = sampleWireSegments(wire)
  for (let i = 0; i < segs.length; i += 1) {
    const seg = segs[i]
    if (seg) push_segment_if_valid(seg[0], seg[1], wireIndex, i, out)
  }
}

function collect_all_segments(
  wires: readonly PlannedWire[],
): _WireSegment[] {
  const out: _WireSegment[] = []
  for (let i = 0; i < wires.length; i += 1) {
    const wire = wires[i]
    if (wire) collect_wire_segments(wire, i, out)
  }
  return out
}

function subtract_single_span(
  span: _Span,
  forbid: _Span,
  out: _Span[],
): void {
  const [lo, hi] = span
  const [fLo, fHi] = forbid
  if (fHi <= lo || fLo >= hi) {
    out.push(span)
    return
  }
  if (fLo > lo) out.push([lo, fLo])
  if (fHi < hi) out.push([fHi, hi])
}

function subtract_interval(
  intervals: readonly _Span[],
  forbid: _Span,
): _Span[] {
  const out: _Span[] = []
  for (const span of intervals) {
    subtract_single_span(span, forbid, out)
  }
  return out
}

function y_overlaps_band(
  minY: number,
  maxY: number,
  y: number,
  pad: number,
): boolean {
  return maxY > y - PILL_HALF_H - pad && minY < y + PILL_HALF_H + pad
}

function x_overlaps_band(
  minX: number,
  maxX: number,
  x: number,
  halfW: number,
  pad: number,
): boolean {
  return maxX > x - halfW - pad && minX < x + halfW + pad
}

function subtract_rect_blockers_x(
  intervals: _Span[],
  rects: readonly Rect[],
  y: number,
  halfW: number,
  pad: number,
): _Span[] {
  let curr = intervals
  for (const rect of rects) {
    if (!y_overlaps_band(rect.y, rect.y + rect.h, y, pad)) continue
    curr = subtract_interval(curr, [
      rect.x - pad - halfW,
      rect.x + rect.w + pad + halfW,
    ])
  }
  return curr
}

function subtract_rect_blockers_y(
  intervals: _Span[],
  rects: readonly Rect[],
  x: number,
  halfW: number,
  pad: number,
): _Span[] {
  let curr = intervals
  for (const rect of rects) {
    if (!x_overlaps_band(rect.x, rect.x + rect.w, x, halfW, pad)) continue
    curr = subtract_interval(curr, [
      rect.y - pad - PILL_HALF_H,
      rect.y + rect.h + pad + PILL_HALF_H,
    ])
  }
  return curr
}

function is_same_host_segment(
  seg: _WireSegment,
  wireIndex: number,
  segIndex: number,
): boolean {
  return seg.wireIndex === wireIndex && seg.segIndex === segIndex
}

function subtract_segment_blockers_x(
  intervals: _Span[],
  segments: readonly _WireSegment[],
  wireIndex: number,
  segIndex: number,
  y: number,
  halfW: number,
): _Span[] {
  let curr = intervals
  for (const seg of segments) {
    if (is_same_host_segment(seg, wireIndex, segIndex)) continue
    const minY = Math.min(seg.a[1], seg.b[1])
    const maxY = Math.max(seg.a[1], seg.b[1])
    if (!y_overlaps_band(minY, maxY, y, WIRE_CLEARANCE_PX)) continue
    const minX = Math.min(seg.a[0], seg.b[0])
    const maxX = Math.max(seg.a[0], seg.b[0])
    curr = subtract_interval(curr, [
      minX - WIRE_CLEARANCE_PX - halfW,
      maxX + WIRE_CLEARANCE_PX + halfW,
    ])
  }
  return curr
}

function subtract_segment_blockers_y(
  intervals: _Span[],
  segments: readonly _WireSegment[],
  wireIndex: number,
  segIndex: number,
  x: number,
  halfW: number,
): _Span[] {
  let curr = intervals
  for (const seg of segments) {
    if (is_same_host_segment(seg, wireIndex, segIndex)) continue
    const minX = Math.min(seg.a[0], seg.b[0])
    const maxX = Math.max(seg.a[0], seg.b[0])
    if (!x_overlaps_band(minX, maxX, x, halfW, WIRE_CLEARANCE_PX)) continue
    const minY = Math.min(seg.a[1], seg.b[1])
    const maxY = Math.max(seg.a[1], seg.b[1])
    curr = subtract_interval(curr, [
      minY - WIRE_CLEARANCE_PX - PILL_HALF_H,
      maxY + WIRE_CLEARANCE_PX + PILL_HALF_H,
    ])
  }
  return curr
}

function point_outside_all_groups(
  pt: Point,
  groups: readonly PlannedPart[],
): boolean {
  for (const g of groups) {
    if (pointInRect(pt, g.rect, 0)) return false
  }
  return true
}

function segment_end_margin(
  isLowEnd: boolean,
  segIndex: number,
  segCount: number,
  forward: boolean,
): number {
  const isStartEnd = isLowEnd ? forward : !forward
  const isInterior = isStartEnd ? segIndex > 0 : segIndex < segCount - 1
  return isInterior ? CORNER_MARGIN_PX : END_MARGIN_PX
}

function segment_base_span_1d(
  c0: number,
  c1: number,
  segIndex: number,
  segCount: number,
  halfExtent: number,
): _Span | undefined {
  const forward = c1 >= c0
  const loPad = segment_end_margin(true, segIndex, segCount, forward)
  const hiPad = segment_end_margin(false, segIndex, segCount, forward)
  const lo = Math.min(c0, c1) + loPad + halfExtent
  const hi = Math.max(c0, c1) - hiPad - halfExtent
  return lo <= hi ? [lo, hi] : undefined
}

function slot_point(slot: _CorridorSlot, coord: number): Point {
  return slot.axis === 'h'
    ? [round(coord), round(slot.fixed)]
    : [round(slot.fixed), round(coord)]
}

function to_corridor_slot(
  axis: _Axis,
  span: _Span,
  fixed: number,
  halfW: number,
  wireIndex: number,
  groups: readonly PlannedPart[],
): _CorridorSlot {
  const mid = (span[0] + span[1]) / 2
  const pt: Point = axis === 'h' ? [mid, fixed] : [fixed, mid]
  return {
    axis,
    wireIndex,
    fixed,
    lo: span[0],
    hi: span[1],
    halfW,
    outsideGroups: point_outside_all_groups(pt, groups),
  }
}

function collect_horiz_segment_slots(
  a: Point,
  b: Point,
  segIndex: number,
  segCount: number,
  ctx: _SlotContext,
): _CorridorSlot[] {
  if (!is_horizontal_segment(a, b)) return []
  const halfW = wirePillWidthPx(ctx.label) / 2
  const base = segment_base_span_1d(a[0], b[0], segIndex, segCount, halfW)
  if (!base) return []
  const [, y] = a
  let valid: _Span[] = [base]
  valid = subtract_rect_blockers_x(
    valid,
    ctx.partRects,
    y,
    halfW,
    PART_PAD_PX,
  )
  valid = subtract_rect_blockers_x(valid, ctx.groupObstacles, y, halfW, 0)
  valid = subtract_segment_blockers_x(
    valid,
    ctx.allSegments,
    ctx.wireIndex,
    segIndex,
    y,
    halfW,
  )
  return valid.map((span) =>
    to_corridor_slot('h', span, y, halfW, ctx.wireIndex, ctx.groups),
  )
}

function collect_vert_segment_slots(
  a: Point,
  b: Point,
  segIndex: number,
  segCount: number,
  ctx: _SlotContext,
): _CorridorSlot[] {
  if (!is_vertical_segment(a, b)) return []
  const halfW = wirePillWidthPx(ctx.label) / 2
  const base = segment_base_span_1d(
    a[1],
    b[1],
    segIndex,
    segCount,
    PILL_HALF_H,
  )
  if (!base) return []
  const [x] = a
  let valid: _Span[] = [base]
  valid = subtract_rect_blockers_y(
    valid,
    ctx.partRects,
    x,
    halfW,
    PART_PAD_PX,
  )
  valid = subtract_rect_blockers_y(valid, ctx.groupObstacles, x, halfW, 0)
  valid = subtract_segment_blockers_y(
    valid,
    ctx.allSegments,
    ctx.wireIndex,
    segIndex,
    x,
    halfW,
  )
  return valid.map((span) =>
    to_corridor_slot('v', span, x, halfW, ctx.wireIndex, ctx.groups),
  )
}

function prefer_outside_slots(
  slots: readonly _CorridorSlot[],
): readonly _CorridorSlot[] {
  const outside = slots.filter((s) => s.outsideGroups)
  return outside.length > 0 ? outside : slots
}

function push_axis_segment_slots(
  axis: _Axis,
  a: Point | undefined,
  b: Point | undefined,
  segIndex: number,
  segCount: number,
  ctx: _SlotContext,
  out: _CorridorSlot[],
): void {
  if (!a || !b) return
  const next =
    axis === 'h'
      ? collect_horiz_segment_slots(a, b, segIndex, segCount, ctx)
      : collect_vert_segment_slots(a, b, segIndex, segCount, ctx)
  out.push(...next)
}

function collect_wire_slots(
  axis: _Axis,
  wire: PlannedWire,
  wireIndex: number,
  partRects: readonly Rect[],
  groups: readonly PlannedPart[],
  groupObstacles: readonly Rect[],
  allSegments: readonly _WireSegment[],
): readonly _CorridorSlot[] {
  if (!is_alignable_wire(wire) || !wire.label) return []
  const ctx: _SlotContext = {
    wireIndex,
    label: wire.label,
    partRects,
    groups,
    groupObstacles,
    allSegments,
  }
  const segCount = wire.points.length - 1
  const out: _CorridorSlot[] = []
  for (let i = 0; i < segCount; i += 1) {
    push_axis_segment_slots(
      axis,
      wire.points[i],
      wire.points[i + 1],
      i,
      segCount,
      ctx,
      out,
    )
  }
  return prefer_outside_slots(out)
}

function widest_slot(
  slots: readonly _CorridorSlot[],
): _CorridorSlot | undefined {
  let best: _CorridorSlot | undefined
  for (const slot of slots) {
    if (!best || slot.hi - slot.lo > best.hi - best.lo) best = slot
  }
  return best
}

function min_fixed_sep(a: _CorridorSlot, b: _CorridorSlot): number {
  return a.axis === 'h'
    ? PILL_ROW_MIN_SEP
    : a.halfW + b.halfW + PILL_COL_MIN_GAP
}

function max_bundle_gap(axis: _Axis): number {
  return axis === 'h' ? BUNDLE_MAX_Y_GAP : BUNDLE_MAX_X_GAP
}

function slot_matches_bundle_fixed(
  slot: _CorridorSlot,
  bundle: readonly _CorridorSlot[],
): boolean {
  let minGap = Infinity
  for (const member of bundle) {
    const gap = Math.abs(slot.fixed - member.fixed)
    if (gap < min_fixed_sep(slot, member)) return false
    minGap = Math.min(minGap, gap)
  }
  return minGap <= max_bundle_gap(slot.axis)
}

function slot_can_join_bundle(
  slot: _CorridorSlot,
  intLo: number,
  intHi: number,
  outsideGroups: boolean,
  bundle: readonly _CorridorSlot[],
): boolean {
  if (slot.outsideGroups !== outsideGroups) return false
  if (Math.max(intLo, slot.lo) > Math.min(intHi, slot.hi)) return false
  return slot_matches_bundle_fixed(slot, bundle)
}

function find_joinable_slot(
  slots: readonly _CorridorSlot[],
  intLo: number,
  intHi: number,
  outsideGroups: boolean,
  bundle: readonly _CorridorSlot[],
): _CorridorSlot | undefined {
  return slots.find((slot) =>
    slot_can_join_bundle(slot, intLo, intHi, outsideGroups, bundle),
  )
}

function try_grow_bundle(
  bundle: _CorridorBundle,
  orderedWires: readonly number[],
  slotsByWire: ReadonlyMap<number, readonly _CorridorSlot[]>,
  assigned: Set<number>,
): boolean {
  let added = false
  for (const wireIdx of orderedWires) {
    if (assigned.has(wireIdx)) continue
    const slots = slotsByWire.get(wireIdx) ?? []
    const match = find_joinable_slot(
      slots,
      bundle.intLo,
      bundle.intHi,
      bundle.outsideGroups,
      bundle.members,
    )
    if (!match) continue
    assigned.add(wireIdx)
    bundle.members.push(match)
    bundle.intLo = Math.max(bundle.intLo, match.lo)
    bundle.intHi = Math.min(bundle.intHi, match.hi)
    added = true
  }
  return added
}

function build_bundle_from_seed(
  seed: _CorridorSlot,
  orderedWires: readonly number[],
  slotsByWire: ReadonlyMap<number, readonly _CorridorSlot[]>,
  assigned: Set<number>,
): _CorridorBundle {
  assigned.add(seed.wireIndex)
  const bundle: _CorridorBundle = {
    axis: seed.axis,
    members: [seed],
    intLo: seed.lo,
    intHi: seed.hi,
    outsideGroups: seed.outsideGroups,
  }
  while (try_grow_bundle(bundle, orderedWires, slotsByWire, assigned)) {
    // keep expanding while chained corridor siblings match
  }
  return bundle
}

function compare_by_span_width(a: _CorridorSlot, b: _CorridorSlot): number {
  return a.hi - a.lo - (b.hi - b.lo)
}

function point_matches_slot(pt: Point, s: _CorridorSlot): boolean {
  const fixedCoord = s.axis === 'h' ? pt[1] : pt[0]
  const freeCoord = s.axis === 'h' ? pt[0] : pt[1]
  return (
    Math.abs(fixedCoord - s.fixed) < 0.5 &&
    freeCoord >= s.lo &&
    freeCoord <= s.hi
  )
}

function is_point_inside_any_slot(
  pt: Point,
  slots: readonly _CorridorSlot[],
): boolean {
  return slots.some((s) => point_matches_slot(pt, s))
}

function pill_hits_placed(pill: Rect, placed: readonly Rect[]): boolean {
  return placed.some((other) =>
    rectsOverlap(pill, inflateRect(other, 2), 0),
  )
}

function pick_non_overlapping_coord(
  slot: _CorridorSlot,
  preferred: number,
  label: string,
  placed: readonly Rect[],
): number {
  const candidates = [preferred, (slot.lo + slot.hi) / 2, slot.lo, slot.hi]
  for (const c of candidates) {
    const clamped = Math.min(Math.max(c, slot.lo), slot.hi)
    if (
      !pill_hits_placed(
        wirePillRect(slot_point(slot, clamped), label),
        placed,
      )
    ) {
      return round(clamped)
    }
  }
  return round(preferred)
}

function keep_existing_solo_label(
  wire: PlannedWire,
  slots: readonly _CorridorSlot[],
  isMulti: boolean,
  placed: readonly Rect[],
): boolean {
  if (isMulti || !wire.label || !wire.labelAt) return false
  return (
    is_point_inside_any_slot(wire.labelAt, slots) &&
    !pill_hits_placed(wirePillRect(wire.labelAt, wire.label), placed)
  )
}

function commit_slot_label(
  wire: PlannedWire,
  slot: _CorridorSlot,
  targetCoord: number,
  isMulti: boolean,
  slots: readonly _CorridorSlot[],
  wires: PlannedWire[],
  placed: Rect[],
): void {
  const label = wire.label!
  const currentAt = wire.labelAt!
  if (keep_existing_solo_label(wire, slots, isMulti, placed)) {
    placed.push(wirePillRect(currentAt, label))
    return
  }
  const coord = pick_non_overlapping_coord(slot, targetCoord, label, placed)
  const nextLabelAt = slot_point(slot, coord)
  wires[slot.wireIndex] = { ...wire, labelAt: nextLabelAt }
  placed.push(wirePillRect(nextLabelAt, label))
}

function can_apply_slot(
  wire: PlannedWire | undefined,
  wireIndex: number,
  locked: ReadonlySet<number>,
): wire is PlannedWire {
  return !locked.has(wireIndex) && Boolean(wire?.label && wire.labelAt)
}

function apply_single_slot_label(
  slot: _CorridorSlot,
  targetCoord: number,
  isMulti: boolean,
  wires: PlannedWire[],
  slotsByWire: ReadonlyMap<number, readonly _CorridorSlot[]>,
  placed: Rect[],
  locked: Set<number>,
): void {
  const wire = wires[slot.wireIndex]
  if (!can_apply_slot(wire, slot.wireIndex, locked)) return
  const slots = slotsByWire.get(slot.wireIndex) ?? []
  commit_slot_label(wire, slot, targetCoord, isMulti, slots, wires, placed)
  locked.add(slot.wireIndex)
}

function apply_bundle_labels(
  bundle: _CorridorBundle,
  wires: PlannedWire[],
  slotsByWire: ReadonlyMap<number, readonly _CorridorSlot[]>,
  placed: Rect[],
  locked: Set<number>,
): void {
  const target = round((bundle.intLo + bundle.intHi) / 2)
  const isMulti = bundle.members.length >= 2
  for (const slot of bundle.members) {
    apply_single_slot_label(
      slot,
      target,
      isMulti,
      wires,
      slotsByWire,
      placed,
      locked,
    )
  }
}

interface _AxisPass {
  readonly slotsByWire: Map<number, readonly _CorridorSlot[]>
  readonly bundles: _CorridorBundle[]
}

function record_wire_primary_slot(
  wireIndex: number,
  slots: readonly _CorridorSlot[],
  slotsByWire: Map<number, readonly _CorridorSlot[]>,
  primaries: _CorridorSlot[],
): void {
  if (slots.length === 0) return
  slotsByWire.set(wireIndex, slots)
  const primary = widest_slot(slots)
  if (primary) primaries.push(primary)
}

function collect_axis_primaries(
  axis: _Axis,
  wires: readonly PlannedWire[],
  partRects: readonly Rect[],
  groups: readonly PlannedPart[],
  groupObstacles: readonly Rect[],
  allSegments: readonly _WireSegment[],
  includeWire: (wire: PlannedWire, index: number) => boolean,
): {
  readonly slotsByWire: Map<number, readonly _CorridorSlot[]>
  readonly primaries: _CorridorSlot[]
} {
  const slotsByWire = new Map<number, readonly _CorridorSlot[]>()
  const primaries: _CorridorSlot[] = []
  for (let i = 0; i < wires.length; i += 1) {
    const wire = wires[i]
    if (!wire || !includeWire(wire, i)) continue
    const slots = collect_wire_slots(
      axis,
      wire,
      i,
      partRects,
      groups,
      groupObstacles,
      allSegments,
    )
    record_wire_primary_slot(i, slots, slotsByWire, primaries)
  }
  primaries.sort(compare_by_span_width)
  return { slotsByWire, primaries }
}

function build_axis_bundles(
  slotsByWire: Map<number, readonly _CorridorSlot[]>,
  primaries: readonly _CorridorSlot[],
): _AxisPass {
  const orderedWires = primaries.map((s) => s.wireIndex)
  const assigned = new Set<number>()
  const bundles: _CorridorBundle[] = []
  for (const seed of primaries) {
    if (assigned.has(seed.wireIndex)) continue
    bundles.push(
      build_bundle_from_seed(seed, orderedWires, slotsByWire, assigned),
    )
  }
  return { slotsByWire, bundles }
}

function commit_matching_bundles(
  pass: _AxisPass,
  multiOnly: boolean,
  wires: PlannedWire[],
  placed: Rect[],
  locked: Set<number>,
): void {
  for (const bundle of pass.bundles) {
    const isMulti = bundle.members.length >= 2
    if (multiOnly !== isMulti) continue
    apply_bundle_labels(bundle, wires, pass.slotsByWire, placed, locked)
  }
}

function is_vert_candidate(
  wire: PlannedWire,
  index: number,
  locked: ReadonlySet<number>,
  horizSlots: ReadonlyMap<number, readonly _CorridorSlot[]>,
): boolean {
  if (locked.has(index)) return false
  return !horizSlots.has(index) || is_vertical_flow_wire(wire)
}

/**
 * Aligns horizontal wire label pills traversing shared inter-column or
 * inter-group corridors onto unified vertical X axes, and aligns vertical
 * wire label pills traversing shared inter-row corridors onto unified
 * horizontal Y baselines, while keeping every pill strictly clear of parts,
 * group headers/badges/borders, sibling pills, and sibling wire crossings.
 */
export function alignCorridorLabels(
  wires: readonly PlannedWire[],
  partRects: readonly Rect[],
  groups: readonly PlannedPart[],
  extraObstacles: readonly Rect[] = [],
): PlannedWire[] {
  const out = [...wires]
  const allSegments = collect_all_segments(out)
  const groupObstacles = [
    ...groups.flatMap(groupLabelObstacles),
    ...extraObstacles,
  ]
  const horizData = collect_axis_primaries(
    'h',
    out,
    partRects,
    groups,
    groupObstacles,
    allSegments,
    () => true,
  )
  const horizPass = build_axis_bundles(
    horizData.slotsByWire,
    horizData.primaries,
  )
  const placed: Rect[] = []
  const locked = new Set<number>()
  commit_matching_bundles(horizPass, true, out, placed, locked)

  const vertData = collect_axis_primaries(
    'v',
    out,
    partRects,
    groups,
    groupObstacles,
    allSegments,
    (wire, idx) =>
      is_vert_candidate(wire, idx, locked, horizPass.slotsByWire),
  )
  const vertPass = build_axis_bundles(
    vertData.slotsByWire,
    vertData.primaries,
  )
  commit_matching_bundles(vertPass, true, out, placed, locked)
  commit_matching_bundles(horizPass, false, out, placed, locked)
  commit_matching_bundles(vertPass, false, out, placed, locked)
  return out
}
