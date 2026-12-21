/**
 * Post-routing horizontal corridor alignment for orthogonal wire label
 * pills. Computes exact obstacle-, border-, and wire-crossing-free center-X
 * intervals for each labeled horizontal segment, aligns sibling corridor
 * pills onto one shared vertical column axis, and shifts any obstructed
 * pill cleanly away from sibling vertical routing segments.
 */

import type { PlannedPart, PlannedWire, Point, Rect } from '#src/ir'

import {
  inflateRect,
  pointInRect,
  rectsOverlap,
  round,
  wirePillRect,
  wirePillWidthPx,
} from './geom'

const PILL_HALF_H = 8
const PILL_ROW_MIN_SEP = 18
const BUNDLE_MAX_Y_GAP = 160
const CORNER_MARGIN_PX = 6
const END_MARGIN_PX = 2
const PART_PAD_PX = 2
const GROUP_BORDER_PAD_PX = 3
const WIRE_CLEARANCE_PX = 3

type _Span = readonly [number, number]

interface _WireSegment {
  readonly wireIndex: number
  readonly segIndex: number
  readonly a: Point
  readonly b: Point
}

interface _CorridorSlot {
  readonly wireIndex: number
  readonly y: number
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
  readonly allSegments: readonly _WireSegment[]
}

function is_orthogonal_plan_wire(wire: PlannedWire): boolean {
  return wire.curve !== 'smooth' && !wire.under && wire.points.length >= 2
}

function is_alignable_wire(wire: PlannedWire): boolean {
  if (!wire.label || !wire.labelAt) return false
  return is_orthogonal_plan_wire(wire) && wire.ends[0] !== wire.ends[1]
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
  if (wire.curve === 'smooth') return
  for (let i = 0; i < wire.points.length - 1; i += 1) {
    push_segment_if_valid(
      wire.points[i],
      wire.points[i + 1],
      wireIndex,
      i,
      out,
    )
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

function subtract_rect_blockers(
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

function group_header_rect(group: PlannedPart): Rect | undefined {
  if (!group.label) return undefined
  return {
    x: group.rect.x + 10,
    y: group.rect.y - 6,
    w: Math.max(24, group.label.length * 7),
    h: 12,
  }
}

function subtract_single_group(
  intervals: _Span[],
  group: PlannedPart,
  y: number,
  halfW: number,
): _Span[] {
  const { x, y: gy, w, h } = group.rect
  let curr = intervals
  if (y_overlaps_band(gy, gy + h, y, 1)) {
    curr = subtract_interval(curr, [
      x - GROUP_BORDER_PAD_PX - halfW,
      x + GROUP_BORDER_PAD_PX + halfW,
    ])
    curr = subtract_interval(curr, [
      x + w - GROUP_BORDER_PAD_PX - halfW,
      x + w + GROUP_BORDER_PAD_PX + halfW,
    ])
  }
  const topHit = Math.abs(gy - y) < PILL_HALF_H + GROUP_BORDER_PAD_PX
  const botHit = Math.abs(gy + h - y) < PILL_HALF_H + GROUP_BORDER_PAD_PX
  if (topHit || botHit) {
    curr = subtract_interval(curr, [x - 1 - halfW, x + w + 1 + halfW])
  }
  const header = group_header_rect(group)
  return header ? subtract_rect_blockers(curr, [header], y, halfW, 1) : curr
}

function subtract_group_blockers(
  intervals: _Span[],
  groups: readonly PlannedPart[],
  y: number,
  halfW: number,
): _Span[] {
  let curr = intervals
  for (const group of groups) {
    curr = subtract_single_group(curr, group, y, halfW)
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

function subtract_segment_blockers(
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
  isLeftEnd: boolean,
  segIndex: number,
  segCount: number,
  forward: boolean,
): number {
  const isStartEnd = isLeftEnd ? forward : !forward
  const isInterior = isStartEnd ? segIndex > 0 : segIndex < segCount - 1
  return isInterior ? CORNER_MARGIN_PX : END_MARGIN_PX
}

function segment_base_span(
  a: Point,
  b: Point,
  segIndex: number,
  segCount: number,
  halfW: number,
): _Span | undefined {
  const forward = b[0] >= a[0]
  const xLo = Math.min(a[0], b[0])
  const xHi = Math.max(a[0], b[0])
  const leftPad = segment_end_margin(true, segIndex, segCount, forward)
  const rightPad = segment_end_margin(false, segIndex, segCount, forward)
  const lo = xLo + leftPad + halfW
  const hi = xHi - rightPad - halfW
  return lo <= hi ? [lo, hi] : undefined
}

function to_corridor_slot(
  span: _Span,
  y: number,
  halfW: number,
  wireIndex: number,
  groups: readonly PlannedPart[],
): _CorridorSlot {
  const midX = (span[0] + span[1]) / 2
  return {
    wireIndex,
    y,
    lo: span[0],
    hi: span[1],
    halfW,
    outsideGroups: point_outside_all_groups([midX, y], groups),
  }
}

function collect_segment_slots(
  a: Point,
  b: Point,
  segIndex: number,
  segCount: number,
  ctx: _SlotContext,
): _CorridorSlot[] {
  if (Math.abs(a[1] - b[1]) > 0.5 || Math.abs(b[0] - a[0]) < 1) return []
  const halfW = wirePillWidthPx(ctx.label) / 2
  const base = segment_base_span(a, b, segIndex, segCount, halfW)
  if (!base) return []
  const [, y] = a
  let valid: _Span[] = [base]
  valid = subtract_rect_blockers(
    valid,
    ctx.partRects,
    y,
    halfW,
    PART_PAD_PX,
  )
  valid = subtract_group_blockers(valid, ctx.groups, y, halfW)
  valid = subtract_segment_blockers(
    valid,
    ctx.allSegments,
    ctx.wireIndex,
    segIndex,
    y,
    halfW,
  )
  return valid.map((span) =>
    to_corridor_slot(span, y, halfW, ctx.wireIndex, ctx.groups),
  )
}

function prefer_outside_slots(
  slots: readonly _CorridorSlot[],
): readonly _CorridorSlot[] {
  const outside = slots.filter((s) => s.outsideGroups)
  return outside.length > 0 ? outside : slots
}

function push_wire_segment_slots(
  a: Point | undefined,
  b: Point | undefined,
  segIndex: number,
  segCount: number,
  ctx: _SlotContext,
  out: _CorridorSlot[],
): void {
  if (a && b) {
    out.push(...collect_segment_slots(a, b, segIndex, segCount, ctx))
  }
}

function collect_wire_slots(
  wire: PlannedWire,
  wireIndex: number,
  partRects: readonly Rect[],
  groups: readonly PlannedPart[],
  allSegments: readonly _WireSegment[],
): readonly _CorridorSlot[] {
  if (!is_alignable_wire(wire) || !wire.label) return []
  const ctx: _SlotContext = {
    wireIndex,
    label: wire.label,
    partRects,
    groups,
    allSegments,
  }
  const segCount = wire.points.length - 1
  const out: _CorridorSlot[] = []
  for (let i = 0; i < segCount; i += 1) {
    push_wire_segment_slots(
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

function slot_matches_bundle_y(
  slot: _CorridorSlot,
  bundle: readonly _CorridorSlot[],
): boolean {
  let minGap = Infinity
  for (const member of bundle) {
    const gap = Math.abs(slot.y - member.y)
    if (gap < PILL_ROW_MIN_SEP) return false
    minGap = Math.min(minGap, gap)
  }
  return minGap <= BUNDLE_MAX_Y_GAP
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
  return slot_matches_bundle_y(slot, bundle)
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

interface _CorridorBundle {
  readonly members: _CorridorSlot[]
  intLo: number
  intHi: number
  readonly outsideGroups: boolean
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
    members: [seed],
    intLo: seed.lo,
    intHi: seed.hi,
    outsideGroups: seed.outsideGroups,
  }
  while (try_grow_bundle(bundle, orderedWires, slotsByWire, assigned)) {
    // keep expanding while vertically chained corridor siblings match
  }
  return bundle
}

function compare_by_span_width(a: _CorridorSlot, b: _CorridorSlot): number {
  return a.hi - a.lo - (b.hi - b.lo)
}

function is_point_inside_any_slot(
  pt: Point,
  slots: readonly _CorridorSlot[],
): boolean {
  return slots.some(
    (s) => Math.abs(pt[1] - s.y) < 0.5 && pt[0] >= s.lo && pt[0] <= s.hi,
  )
}

function pill_hits_placed(pill: Rect, placed: readonly Rect[]): boolean {
  return placed.some((other) =>
    rectsOverlap(pill, inflateRect(other, 2), 0),
  )
}

function pick_non_overlapping_x(
  slot: _CorridorSlot,
  preferredX: number,
  label: string,
  placed: readonly Rect[],
): number {
  const candidates = [preferredX, (slot.lo + slot.hi) / 2, slot.lo, slot.hi]
  for (const cx of candidates) {
    const clamped = Math.min(Math.max(cx, slot.lo), slot.hi)
    if (!pill_hits_placed(wirePillRect([clamped, slot.y], label), placed)) {
      return round(clamped)
    }
  }
  return round(preferredX)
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
  targetX: number,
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
  const cx = pick_non_overlapping_x(slot, targetX, label, placed)
  const nextLabelAt: Point = [cx, round(slot.y)]
  wires[slot.wireIndex] = { ...wire, labelAt: nextLabelAt }
  placed.push(wirePillRect(nextLabelAt, label))
}

function apply_single_slot_label(
  slot: _CorridorSlot,
  targetX: number,
  isMulti: boolean,
  wires: PlannedWire[],
  slotsByWire: ReadonlyMap<number, readonly _CorridorSlot[]>,
  placed: Rect[],
): void {
  const wire = wires[slot.wireIndex]
  if (!wire?.label || !wire.labelAt) return
  const slots = slotsByWire.get(slot.wireIndex) ?? []
  commit_slot_label(wire, slot, targetX, isMulti, slots, wires, placed)
}

function apply_bundle_labels(
  bundle: _CorridorBundle,
  wires: PlannedWire[],
  slotsByWire: ReadonlyMap<number, readonly _CorridorSlot[]>,
  placed: Rect[],
): void {
  const targetX = round((bundle.intLo + bundle.intHi) / 2)
  const isMulti = bundle.members.length >= 2
  for (const slot of bundle.members) {
    apply_single_slot_label(
      slot,
      targetX,
      isMulti,
      wires,
      slotsByWire,
      placed,
    )
  }
}

function collect_primary_slots(
  wires: readonly PlannedWire[],
  partRects: readonly Rect[],
  groups: readonly PlannedPart[],
  allSegments: readonly _WireSegment[],
): {
  readonly slotsByWire: Map<number, readonly _CorridorSlot[]>
  readonly primaries: _CorridorSlot[]
} {
  const slotsByWire = new Map<number, readonly _CorridorSlot[]>()
  const primaries: _CorridorSlot[] = []
  for (let i = 0; i < wires.length; i += 1) {
    const wire = wires[i]
    if (!wire) continue
    const slots = collect_wire_slots(
      wire,
      i,
      partRects,
      groups,
      allSegments,
    )
    if (slots.length === 0) continue
    slotsByWire.set(i, slots)
    const primary = widest_slot(slots)
    if (primary) primaries.push(primary)
  }
  primaries.sort(compare_by_span_width)
  return { slotsByWire, primaries }
}

/**
 * Aligns horizontal wire label pills traversing shared inter-column or
 * inter-group corridors onto unified vertical column axes while keeping
 * every pill strictly clear of parts, group borders, sibling pills, and
 * sibling vertical wire crossings.
 */
export function alignCorridorLabels(
  wires: readonly PlannedWire[],
  partRects: readonly Rect[],
  groups: readonly PlannedPart[],
): PlannedWire[] {
  const out = [...wires]
  const allSegments = collect_all_segments(out)
  const { slotsByWire, primaries } = collect_primary_slots(
    out,
    partRects,
    groups,
    allSegments,
  )
  const orderedWires = primaries.map((s) => s.wireIndex)
  const assigned = new Set<number>()
  const placed: Rect[] = []
  for (const seed of primaries) {
    if (assigned.has(seed.wireIndex)) continue
    const bundle = build_bundle_from_seed(
      seed,
      orderedWires,
      slotsByWire,
      assigned,
    )
    apply_bundle_labels(bundle, out, slotsByWire, placed)
  }
  return out
}
