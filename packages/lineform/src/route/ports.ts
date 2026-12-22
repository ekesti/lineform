/**
 * Port positioning and automatic multi-wire side fan-out so arrowheads
 * never collide when multiple wires attach to the same face of a part.
 */

import type {
  EndpointRef,
  PlannedPort,
  Point,
  Rect,
  ResolvedNode,
  ResolvedPortSpec,
  ResolvedShapeNode,
  ResolvedWire,
  Side,
} from '#src/ir'

import { resolveAxisPoint } from './axis'
import { UNIT, facing, rectCenter, sidePoint, toPx } from './geom'

const RECORD_HEADER_PX = 1.4 * UNIT
const MIN_ALONG = 0.22
const MAX_ALONG = 0.78
const MAX_CORNER_INSET_PX = 14
const MIN_WIDE_PROJECTION_GAP_PX = 18
const PARALLEL_ALONG_STEP = 0.26

/**
 * Concrete pixel coordinate and side for one end of a wire.
 */
export interface EndpointPosition {
  readonly at: Point
  readonly side: Side
  readonly along: number
}

/**
 * Resolved start and end positions for a wire.
 */
export interface ResolvedWireEnds {
  readonly from: EndpointPosition
  readonly to: EndpointPosition
}

/**
 * Computed ports for all parts and resolved endpoints for all wires.
 */
export interface PortLayoutResult {
  readonly portsByPart: ReadonlyMap<string, readonly PlannedPort[]>
  readonly wireEnds: ReadonlyMap<string, ResolvedWireEnds>
}

interface _PendingAttachment {
  readonly wireId: string
  readonly end: 'from' | 'to'
  readonly partId: string
  readonly side: Side
  readonly sortKey: number
  readonly order: number
}

const DEFAULT_SIDES: readonly Side[] = ['w', 'e', 'n', 's']

function default_side(index: number): Side {
  return DEFAULT_SIDES[index % DEFAULT_SIDES.length] ?? 'w'
}

function is_record_with_fields(
  node: ResolvedNode,
): node is ResolvedShapeNode {
  return (
    node.nodeType === 'shape' &&
    node.shape === 'record' &&
    Boolean(node.parsedFields?.length)
  )
}

function record_field_index(
  node: ResolvedShapeNode,
  portId: string,
): number {
  const fields = node.parsedFields ?? []
  return fields.findIndex((f) => f.name === portId)
}

/**
 * Computes the exact normalized Y `along` (`0..1`) for the center of
 * `fieldIndex` inside a `record` shape's pixel rectangle.
 */
export function recordFieldAlong(
  node: ResolvedShapeNode,
  rect: Rect,
  fieldIndex: number,
): number {
  const count = Math.max(1, node.parsedFields?.length ?? 1)
  const headerPx = node.label
    ? Math.min(RECORD_HEADER_PX, rect.h * 0.45)
    : 0
  const rowH = Math.max(1, (rect.h - headerPx) / count)
  const centerY = headerPx + (fieldIndex + 0.5) * rowH
  return Math.max(0.05, Math.min(0.95, centerY / Math.max(1, rect.h)))
}

function peer_horizontal_side(selfRect: Rect, peerRect: Rect): Side {
  const [sx] = rectCenter(selfRect)
  const [px] = rectCenter(peerRect)
  return px < sx ? 'w' : 'e'
}

function resolve_peer_side(
  selfRect: Rect,
  peerRect: Rect,
  horizontalOnly: boolean,
): Side {
  return horizontalOnly
    ? peer_horizontal_side(selfRect, peerRect)
    : facing(selfRect, peerRect)
}

function lookup_peer_rect(
  partId: string,
  portId: string,
  rects: ReadonlyMap<string, Rect>,
  wires: readonly ResolvedWire[],
): Rect | undefined {
  const peer = find_port_peer(partId, portId, wires)
  return peer ? rects.get(peer) : undefined
}

function infer_port_side(
  partId: string,
  portId: string,
  index: number,
  rects: ReadonlyMap<string, Rect>,
  wires: readonly ResolvedWire[],
  horizontalOnly = false,
): Side {
  const selfRect = rects.get(partId)
  const peerRect = lookup_peer_rect(partId, portId, rects, wires)
  if (selfRect && peerRect) {
    return resolve_peer_side(selfRect, peerRect, horizontalOnly)
  }
  return horizontalOnly ? 'e' : default_side(index)
}

function wire_matches_port(
  ref: EndpointRef,
  partId: string,
  portId: string,
): boolean {
  return ref.nodeId === partId && ref.portId === portId
}

function find_port_peer(
  partId: string,
  portId: string,
  wires: readonly ResolvedWire[],
): string | undefined {
  for (const wire of wires) {
    if (wire_matches_port(wire.from, partId, portId)) return wire.to.nodeId
    if (wire_matches_port(wire.to, partId, portId)) return wire.from.nodeId
  }
  return undefined
}

function wire_end_side_for_port(
  wire: ResolvedWire,
  partId: string,
  portId: string,
): Side | undefined {
  if (wire_matches_port(wire.from, partId, portId)) return wire.from.side
  if (wire_matches_port(wire.to, partId, portId)) return wire.to.side
  return undefined
}

function find_port_peer_side(
  partId: string,
  portId: string,
  wires: readonly ResolvedWire[],
): Side | undefined {
  for (const wire of wires) {
    const side = wire_end_side_for_port(wire, partId, portId)
    if (side) return side
  }
  return undefined
}

function resolve_record_port_side(
  node: ResolvedShapeNode,
  spec: ResolvedPortSpec,
  index: number,
  rects: ReadonlyMap<string, Rect>,
  wires: readonly ResolvedWire[],
): Side {
  return (
    spec.side ??
    find_port_peer_side(node.scopedId, spec.id, wires) ??
    infer_port_side(node.scopedId, spec.id, index, rects, wires, true)
  )
}

function build_record_port(
  node: ResolvedShapeNode,
  rect: Rect,
  spec: ResolvedPortSpec,
  index: number,
  rects: ReadonlyMap<string, Rect>,
  wires: readonly ResolvedWire[],
): PlannedPort {
  const fIdx = record_field_index(node, spec.id)
  const side = resolve_record_port_side(node, spec, index, rects, wires)
  const along =
    fIdx >= 0 ? recordFieldAlong(node, rect, fIdx) : (spec.along ?? 0.5)
  const base: PlannedPort = {
    id: spec.id,
    side,
    at: sidePoint(rect, side, along),
    along,
  }
  return spec.label ? { ...base, label: spec.label } : base
}

function layout_record_ports(
  node: ResolvedShapeNode,
  rect: Rect,
  rects: ReadonlyMap<string, Rect>,
  wires: readonly ResolvedWire[],
): PlannedPort[] {
  return node.ports.map((spec, idx) =>
    build_record_port(node, rect, spec, idx, rects, wires),
  )
}

function group_ports_by_side(
  partId: string,
  specs: readonly ResolvedPortSpec[],
  rects: ReadonlyMap<string, Rect>,
  wires: readonly ResolvedWire[],
): Map<Side, ResolvedPortSpec[]> {
  const bySide = new Map<Side, ResolvedPortSpec[]>()
  for (let i = 0; i < specs.length; i += 1) {
    const spec = specs[i]
    if (!spec) continue
    const side =
      spec.side ?? infer_port_side(partId, spec.id, i, rects, wires, false)
    const list = bySide.get(side) ?? []
    list.push(spec)
    bySide.set(side, list)
  }
  return bySide
}

function fan_out_along(index: number, count: number): number {
  if (count <= 1) return 0.5
  if (count === 2) return 0.25 + index * 0.5
  if (count === 3) return (index + 1) / 4
  return MIN_ALONG + (index / (count - 1)) * (MAX_ALONG - MIN_ALONG)
}

function build_side_ports(
  rect: Rect,
  side: Side,
  specs: readonly ResolvedPortSpec[],
): PlannedPort[] {
  const total = specs.length
  const out: PlannedPort[] = []
  for (let i = 0; i < total; i += 1) {
    const spec = specs[i]
    if (!spec) continue
    const along = spec.along ?? fan_out_along(i, total)
    const base: PlannedPort = {
      id: spec.id,
      side,
      at: sidePoint(rect, side, along),
      along,
    }
    out.push(spec.label ? { ...base, label: spec.label } : base)
  }
  return out
}

function layout_node_ports(
  node: ResolvedNode,
  rects: ReadonlyMap<string, Rect>,
  wires: readonly ResolvedWire[],
): PlannedPort[] {
  const rect = rects.get(node.scopedId)
  if (!rect || node.ports.length === 0) return []
  if (is_record_with_fields(node)) {
    return layout_record_ports(node, rect, rects, wires)
  }
  const bySide = group_ports_by_side(
    node.scopedId,
    node.ports,
    rects,
    wires,
  )
  const out: PlannedPort[] = []
  for (const [side, specs] of bySide) {
    out.push(...build_side_ports(rect, side, specs))
  }
  return out
}

function compute_declared_ports(
  nodes: ReadonlyMap<string, ResolvedNode>,
  rects: ReadonlyMap<string, Rect>,
  wires: readonly ResolvedWire[],
): Map<string, PlannedPort[]> {
  const portsByPart = new Map<string, PlannedPort[]>()
  for (const [id, node] of nodes) {
    const planned = layout_node_ports(node, rects, wires)
    if (planned.length > 0) {
      portsByPart.set(id, planned)
    }
  }
  return portsByPart
}

function find_named_port(
  ports: readonly PlannedPort[] | undefined,
  portId: string | undefined,
): PlannedPort | undefined {
  if (!ports || !portId) return undefined
  return ports.find((port) => port.id === portId)
}

function aim_rect(otherRect: Rect, viaPoint: Point | undefined): Rect {
  if (!viaPoint) return otherRect
  const [vx, vy] = toPx(viaPoint)
  return { x: vx, y: vy, w: 0, h: 0 }
}

function sort_axis_key(side: Side, target: Rect): number {
  const [cx, cy] = rectCenter(target)
  return side === 'n' || side === 's' ? cx : cy
}

interface _ResolveEndContext {
  readonly wire: ResolvedWire
  readonly end: 'from' | 'to'
  readonly order: number
  readonly nodes: ReadonlyMap<string, ResolvedNode>
  readonly rects: ReadonlyMap<string, Rect>
  readonly portsByPart: ReadonlyMap<string, readonly PlannedPort[]>
  readonly pending: Map<string, _PendingAttachment[]>
}

function record_pending(
  ref: EndpointRef,
  side: Side,
  target: Rect,
  ctx: _ResolveEndContext,
): void {
  const key = `${ref.nodeId}:${side}`
  const list = ctx.pending.get(key) ?? []
  list.push({
    wireId: ctx.wire.id,
    end: ctx.end,
    partId: ref.nodeId,
    side,
    sortKey: sort_axis_key(side, target),
    order: ctx.order,
  })
  ctx.pending.set(key, list)
}

function resolve_implicit_end(
  ref: EndpointRef,
  selfRect: Rect,
  otherRect: Rect,
  viaHint: Point | undefined,
  ctx: _ResolveEndContext,
): EndpointPosition {
  const target = aim_rect(otherRect, viaHint)
  const side = ref.side ?? facing(selfRect, target)
  if (ref.along !== undefined) {
    return {
      at: sidePoint(selfRect, side, ref.along),
      side,
      along: ref.along,
    }
  }
  record_pending(ref, side, target, ctx)
  return { at: sidePoint(selfRect, side, 0.5), side, along: 0.5 }
}

function resolve_explicit_port_along(
  ref: EndpointRef,
  named: PlannedPort,
  node: ResolvedNode | undefined,
): number {
  const specAlong = node?.ports.find((p) => p.id === named.id)?.along
  if (ref.along === undefined || ref.along === specAlong) return named.along
  return ref.along
}

function resolve_explicit_port_side(
  ref: EndpointRef,
  named: PlannedPort,
  node: ResolvedNode | undefined,
  selfRect: Rect,
): EndpointPosition | undefined {
  if (!ref.side) return undefined
  const along = resolve_explicit_port_along(ref, named, node)
  return {
    at: sidePoint(selfRect, ref.side, along),
    side: ref.side,
    along,
  }
}

function is_floating_record_port(
  node: ResolvedNode | undefined,
  portId: string,
): boolean {
  if (!node || !is_record_with_fields(node)) return false
  return !node.ports.find((p) => p.id === portId)?.side
}

function resolve_record_field_end(
  ref: EndpointRef,
  named: PlannedPort,
  node: ResolvedNode | undefined,
  selfRect: Rect,
  otherRect: Rect,
): EndpointPosition {
  const explicit = resolve_explicit_port_side(ref, named, node, selfRect)
  if (explicit) return explicit
  if (!is_floating_record_port(node, named.id)) {
    return { at: named.at, side: named.side, along: named.along }
  }
  const side = peer_horizontal_side(selfRect, otherRect)
  return {
    at: sidePoint(selfRect, side, named.along),
    side,
    along: named.along,
  }
}

function axis_approach_side(
  node: ResolvedShapeNode,
  at: Point,
  otherRect: Rect,
  explicitSide: Side | undefined,
): Side {
  if (explicitSide) return explicitSide
  const [ox, oy] = rectCenter(otherRect)
  if (node.dir === 'tb') return ox <= at[0] ? 'w' : 'e'
  return oy <= at[1] ? 'n' : 's'
}

function is_axis_shape(
  node: ResolvedNode | undefined,
): node is ResolvedShapeNode {
  return node?.nodeType === 'shape' && node.shape === 'axis'
}

function resolve_axis_port_end(
  ref: EndpointRef,
  node: ResolvedNode | undefined,
  selfRect: Rect,
  otherRect: Rect,
): EndpointPosition | undefined {
  if (!ref.portId || !is_axis_shape(node)) return undefined
  const hit = resolveAxisPoint(node, selfRect, ref.portId)
  if (!hit) return undefined
  return {
    at: hit.at,
    side: axis_approach_side(node, hit.at, otherRect, ref.side),
    along: hit.along,
  }
}

function resolve_single_end(
  ref: EndpointRef,
  otherRef: EndpointRef,
  viaHint: Point | undefined,
  ctx: _ResolveEndContext,
): EndpointPosition | undefined {
  const selfRect = ctx.rects.get(ref.nodeId)
  const otherRect = ctx.rects.get(otherRef.nodeId)
  if (!selfRect || !otherRect) return undefined
  const node = ctx.nodes.get(ref.nodeId)
  const axisEnd = resolve_axis_port_end(ref, node, selfRect, otherRect)
  if (axisEnd) return axisEnd
  const named = find_named_port(ctx.portsByPart.get(ref.nodeId), ref.portId)
  if (named) {
    return resolve_record_field_end(ref, named, node, selfRect, otherRect)
  }
  return resolve_implicit_end(ref, selfRect, otherRect, viaHint, ctx)
}

function compare_pending(
  a: _PendingAttachment,
  b: _PendingAttachment,
): number {
  const diff = a.sortKey - b.sortKey
  return Math.abs(diff) > 0.01 ? diff : a.order - b.order
}

function update_fan_out_item(
  item: _PendingAttachment,
  along: number,
  rects: ReadonlyMap<string, Rect>,
  mutableEnds: Map<
    string,
    { from: EndpointPosition; to: EndpointPosition }
  >,
): void {
  const rect = rects.get(item.partId)
  const entry = mutableEnds.get(item.wireId)
  if (!rect || !entry) return
  entry[item.end] = {
    at: sidePoint(rect, item.side, along),
    side: item.side,
    along,
  }
}

function apply_fan_out_group(
  group: _PendingAttachment[],
  rects: ReadonlyMap<string, Rect>,
  mutableEnds: Map<
    string,
    { from: EndpointPosition; to: EndpointPosition }
  >,
): void {
  if (group.length <= 1) return
  group.sort(compare_pending)
  const count = group.length
  for (let i = 0; i < count; i += 1) {
    const item = group[i]
    if (item) {
      update_fan_out_item(item, fan_out_along(i, count), rects, mutableEnds)
    }
  }
}

const OPPOSITE_SIDE: Record<Side, Side> = {
  e: 'w',
  w: 'e',
  n: 's',
  s: 'n',
}

function is_opposite_sides(a: Side, b: Side): boolean {
  return OPPOSITE_SIDE[a] === b
}

function is_end_free(ref: EndpointRef): boolean {
  return ref.along === undefined && ref.portId === undefined
}

function perp_interval(
  rect: Rect,
  horiz: boolean,
): readonly [number, number] {
  return horiz ? [rect.y, rect.h] : [rect.x, rect.w]
}

function safe_along_bounds(faceLen: number): readonly [number, number] {
  const inset = Math.min(
    MIN_ALONG,
    MAX_CORNER_INSET_PX / Math.max(1, faceLen),
  )
  return [inset, 1 - inset]
}

function clamp_for_face(value: number, faceLen: number): number {
  const [lo, hi] = safe_along_bounds(faceLen)
  return Math.max(lo, Math.min(hi, value))
}

/**
 * Computes snapped `along` coordinates for two opposite-facing rects whose
 * safe interior perpendicular intervals overlap, enabling laser-straight
 * wires with zero Z-jogs and zero corner-grazing ports. Uses pixel-aware
 * corner clearance on wide faces so bars below wide spans project
 * straight.
 */
export function computeStraightOverlapAlong(
  rectA: Rect,
  sideA: Side,
  rectB: Rect,
  sideB: Side,
): { readonly alongA: number; readonly alongB: number } | undefined {
  if (!is_opposite_sides(sideA, sideB)) return undefined
  const horiz = sideA === 'e' || sideA === 'w'
  const [a0, aSize] = perp_interval(rectA, horiz)
  const [b0, bSize] = perp_interval(rectB, horiz)
  const [aMin, aMax] = safe_along_bounds(aSize)
  const [bMin, bMax] = safe_along_bounds(bSize)
  const lo = Math.max(a0 + aMin * aSize, b0 + bMin * bSize)
  const hi = Math.min(a0 + aMax * aSize, b0 + bMax * bSize)
  if (hi < lo) return undefined
  const mid = (lo + hi) / 2
  return {
    alongA: clamp_for_face((mid - a0) / Math.max(1, aSize), aSize),
    alongB: clamp_for_face((mid - b0) / Math.max(1, bSize), bSize),
  }
}

function is_solo_side(
  partId: string,
  side: Side,
  pending: ReadonlyMap<string, _PendingAttachment[]>,
): boolean {
  return (pending.get(`${partId}:${side}`)?.length ?? 0) <= 1
}

function is_free_solo_end(
  ref: EndpointRef,
  side: Side,
  pending: ReadonlyMap<string, _PendingAttachment[]>,
): boolean {
  return is_end_free(ref) && is_solo_side(ref.nodeId, side, pending)
}

function compute_solo_snap_along(
  fixedCoord: number,
  targetRect: Rect,
  horiz: boolean,
): number | undefined {
  const [t0, tSize] = perp_interval(targetRect, horiz)
  const [minA, maxA] = safe_along_bounds(tSize)
  const lo = t0 + minA * tSize
  const hi = t0 + maxA * tSize
  if (fixedCoord < lo || fixedCoord > hi) return undefined
  return clamp_for_face((fixedCoord - t0) / Math.max(1, tSize), tSize)
}

function snap_end_to_fixed_peer(
  fixedAt: Point,
  targetRect: Rect,
  targetSide: Side,
): EndpointPosition | undefined {
  const horiz = targetSide === 'e' || targetSide === 'w'
  const coord = horiz ? fixedAt[1] : fixedAt[0]
  const along = compute_solo_snap_along(coord, targetRect, horiz)
  if (along === undefined) return undefined
  return {
    side: targetSide,
    along,
    at: sidePoint(targetRect, targetSide, along),
  }
}

function apply_straight_snap(
  entry: { from: EndpointPosition; to: EndpointPosition },
  rectA: Rect,
  rectB: Rect,
): void {
  const snapped = computeStraightOverlapAlong(
    rectA,
    entry.from.side,
    rectB,
    entry.to.side,
  )
  if (!snapped) return
  entry.from = {
    side: entry.from.side,
    along: snapped.alongA,
    at: sidePoint(rectA, entry.from.side, snapped.alongA),
  }
  entry.to = {
    side: entry.to.side,
    along: snapped.alongB,
    at: sidePoint(rectB, entry.to.side, snapped.alongB),
  }
}

function apply_one_sided_snap(
  entry: { from: EndpointPosition; to: EndpointPosition },
  rectA: Rect,
  rectB: Rect,
  fromFreeSolo: boolean,
  toFreeSolo: boolean,
): void {
  if (toFreeSolo) {
    const snapped = snap_end_to_fixed_peer(
      entry.from.at,
      rectB,
      entry.to.side,
    )
    if (snapped) entry.to = snapped
    return
  }
  if (!fromFreeSolo) return
  const snapped = snap_end_to_fixed_peer(
    entry.to.at,
    rectA,
    entry.from.side,
  )
  if (snapped) entry.from = snapped
}

function apply_pair_snap(
  wire: ResolvedWire,
  entry: { from: EndpointPosition; to: EndpointPosition },
  rectA: Rect,
  rectB: Rect,
  pending: ReadonlyMap<string, _PendingAttachment[]>,
): void {
  const fromFreeSolo = is_free_solo_end(wire.from, entry.from.side, pending)
  const toFreeSolo = is_free_solo_end(wire.to, entry.to.side, pending)
  if (fromFreeSolo && toFreeSolo) {
    apply_straight_snap(entry, rectA, rectB)
    return
  }
  apply_one_sided_snap(entry, rectA, rectB, fromFreeSolo, toFreeSolo)
}

function snap_straight_single_wire(
  wire: ResolvedWire,
  entry: { from: EndpointPosition; to: EndpointPosition },
  rects: ReadonlyMap<string, Rect>,
  pending: ReadonlyMap<string, _PendingAttachment[]>,
): void {
  if (wire.from.nodeId === wire.to.nodeId) return
  if (!is_opposite_sides(entry.from.side, entry.to.side)) return
  const rectA = rects.get(wire.from.nodeId)
  const rectB = rects.get(wire.to.nodeId)
  if (rectA && rectB) apply_pair_snap(wire, entry, rectA, rectB, pending)
}

function unordered_pair_key(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

/**
 * Clamps an unconstrained port `along` offset safely inside `[0.22, 0.78]`
 * so automatic ports never land flush on box corners.
 */
export function clampAlong(value: number): number {
  return Math.max(MIN_ALONG, Math.min(MAX_ALONG, value))
}

function apply_parallel_end_offset(
  wire: ResolvedWire,
  entry: { from: EndpointPosition; to: EndpointPosition },
  offset: number,
  rects: ReadonlyMap<string, Rect>,
): void {
  const rectA = rects.get(wire.from.nodeId)
  const rectB = rects.get(wire.to.nodeId)
  if (rectA && is_end_free(wire.from)) {
    const along = clampAlong(0.5 + offset)
    entry.from = {
      side: entry.from.side,
      along,
      at: sidePoint(rectA, entry.from.side, along),
    }
  }
  if (rectB && is_end_free(wire.to)) {
    const along = clampAlong(0.5 + offset)
    entry.to = {
      side: entry.to.side,
      along,
      at: sidePoint(rectB, entry.to.side, along),
    }
  }
}

function group_by_unordered_pair(
  wires: readonly ResolvedWire[],
): Map<string, ResolvedWire[]> {
  const byPair = new Map<string, ResolvedWire[]>()
  for (const w of wires) {
    if (w.from.nodeId === w.to.nodeId) continue
    const key = unordered_pair_key(w.from.nodeId, w.to.nodeId)
    const list = byPair.get(key) ?? []
    list.push(w)
    byPair.set(key, list)
  }
  return byPair
}

function offset_wire_at_index(
  w: ResolvedWire,
  index: number,
  half: number,
  rects: ReadonlyMap<string, Rect>,
  mutableEnds: Map<
    string,
    { from: EndpointPosition; to: EndpointPosition }
  >,
): void {
  const entry = mutableEnds.get(w.id)
  if (entry) {
    apply_parallel_end_offset(
      w,
      entry,
      (index - half) * PARALLEL_ALONG_STEP,
      rects,
    )
  }
}

function separate_pair_group(
  group: readonly ResolvedWire[],
  rects: ReadonlyMap<string, Rect>,
  mutableEnds: Map<
    string,
    { from: EndpointPosition; to: EndpointPosition }
  >,
): void {
  if (group.length <= 1) return
  const half = (group.length - 1) / 2
  for (let i = 0; i < group.length; i += 1) {
    const w = group[i]
    if (w) offset_wire_at_index(w, i, half, rects, mutableEnds)
  }
}

function separate_parallel_pairs(
  wires: readonly ResolvedWire[],
  rects: ReadonlyMap<string, Rect>,
  mutableEnds: Map<
    string,
    { from: EndpointPosition; to: EndpointPosition }
  >,
): void {
  for (const group of group_by_unordered_pair(wires).values()) {
    separate_pair_group(group, rects, mutableEnds)
  }
}

function resolve_wire_pair(
  wire: ResolvedWire,
  order: number,
  nodes: ReadonlyMap<string, ResolvedNode>,
  rects: ReadonlyMap<string, Rect>,
  portsByPart: ReadonlyMap<string, readonly PlannedPort[]>,
  pending: Map<string, _PendingAttachment[]>,
): { from: EndpointPosition; to: EndpointPosition } | undefined {
  const from = resolve_single_end(wire.from, wire.to, wire.via?.[0], {
    wire,
    end: 'from',
    order,
    nodes,
    rects,
    portsByPart,
    pending,
  })
  const to = resolve_single_end(wire.to, wire.from, wire.via?.at(-1), {
    wire,
    end: 'to',
    order,
    nodes,
    rects,
    portsByPart,
    pending,
  })
  return from && to ? { from, to } : undefined
}

function resolve_all_wires(
  wires: readonly ResolvedWire[],
  nodes: ReadonlyMap<string, ResolvedNode>,
  rects: ReadonlyMap<string, Rect>,
  portsByPart: ReadonlyMap<string, readonly PlannedPort[]>,
  pending: Map<string, _PendingAttachment[]>,
): Map<string, { from: EndpointPosition; to: EndpointPosition }> {
  const mutableEnds = new Map<
    string,
    { from: EndpointPosition; to: EndpointPosition }
  >()
  for (let i = 0; i < wires.length; i += 1) {
    const wire = wires[i]
    if (!wire) continue
    const pair = resolve_wire_pair(
      wire,
      i,
      nodes,
      rects,
      portsByPart,
      pending,
    )
    if (pair) mutableEnds.set(wire.id, pair)
  }
  return mutableEnds
}

const PORT_PIN_MIN_ALONG_GAP = 0.16
const PORT_DODGE_SLOTS: readonly number[] = [0.78, 0.22, 0.85, 0.15]

function collides_declared_port(
  along: number,
  sidePorts: readonly PlannedPort[],
): boolean {
  return sidePorts.some(
    (p) => Math.abs(p.along - along) < PORT_PIN_MIN_ALONG_GAP,
  )
}

function ordered_dodge_slots(
  side: Side,
  rect: Rect,
  peerRect: Rect | undefined,
): readonly number[] {
  if (!peerRect) return PORT_DODGE_SLOTS
  const [sx, sy] = rectCenter(rect)
  const [px, py] = rectCenter(peerRect)
  const preferHigh = side === 'e' || side === 'w' ? py >= sy : px >= sx
  return preferHigh ? [0.78, 0.22, 0.85, 0.15] : [0.22, 0.78, 0.15, 0.85]
}

function pick_clear_dodge_end(
  end: EndpointPosition,
  rect: Rect,
  peerRect: Rect | undefined,
  sidePorts: readonly PlannedPort[],
): EndpointPosition {
  if (!collides_declared_port(end.along, sidePorts)) return end
  const slots = ordered_dodge_slots(end.side, rect, peerRect)
  const clear = slots.find((s) => !collides_declared_port(s, sidePorts))
  if (clear === undefined) return end
  return {
    side: end.side,
    along: clear,
    at: sidePoint(rect, end.side, clear),
  }
}

function is_fixed_ref(ref: EndpointRef): boolean {
  return Boolean(ref.portId) || ref.along !== undefined
}

function dodge_declared_end(
  ref: EndpointRef,
  peerId: string,
  end: EndpointPosition,
  rects: ReadonlyMap<string, Rect>,
  portsByPart: ReadonlyMap<string, readonly PlannedPort[]>,
): EndpointPosition {
  if (is_fixed_ref(ref)) return end
  const rect = rects.get(ref.nodeId)
  const ports = portsByPart.get(ref.nodeId)
  if (!rect || !ports?.length) return end
  const sidePorts = ports.filter((p) => p.side === end.side)
  return pick_clear_dodge_end(end, rect, rects.get(peerId), sidePorts)
}

function dodge_declared_ports(
  wires: readonly ResolvedWire[],
  rects: ReadonlyMap<string, Rect>,
  portsByPart: ReadonlyMap<string, readonly PlannedPort[]>,
  mutableEnds: Map<
    string,
    { from: EndpointPosition; to: EndpointPosition }
  >,
): void {
  for (const wire of wires) {
    const entry = mutableEnds.get(wire.id)
    if (!entry) continue
    entry.from = dodge_declared_end(
      wire.from,
      wire.to.nodeId,
      entry.from,
      rects,
      portsByPart,
    )
    entry.to = dodge_declared_end(
      wire.to,
      wire.from.nodeId,
      entry.to,
      rects,
      portsByPart,
    )
  }
}

interface _WideProjection {
  readonly item: _PendingAttachment
  readonly selfAlong: number
  readonly peerAlong: number
  readonly peerId: string
  readonly peerSide: Side
  readonly peerFreeSolo: boolean
  readonly selfCoord: number
}

function wire_end_refs(
  item: _PendingAttachment,
  wire: ResolvedWire,
  entry: { from: EndpointPosition; to: EndpointPosition },
): {
  readonly selfRef: EndpointRef
  readonly peerRef: EndpointRef
  readonly selfEnd: EndpointPosition
  readonly peerEnd: EndpointPosition
} {
  return item.end === 'from'
    ? {
        selfRef: wire.from,
        peerRef: wire.to,
        selfEnd: entry.from,
        peerEnd: entry.to,
      }
    : {
        selfRef: wire.to,
        peerRef: wire.from,
        selfEnd: entry.to,
        peerEnd: entry.from,
      }
}

function make_wide_projection(
  item: _PendingAttachment,
  peerRef: EndpointRef,
  selfEnd: EndpointPosition,
  peerEnd: EndpointPosition,
  selfRect: Rect,
  snapped: { readonly alongA: number; readonly alongB: number },
  pending: ReadonlyMap<string, _PendingAttachment[]>,
): _WideProjection {
  const horiz = selfEnd.side === 'e' || selfEnd.side === 'w'
  const [s0, sSize] = perp_interval(selfRect, horiz)
  return {
    item,
    selfAlong: snapped.alongA,
    peerAlong: snapped.alongB,
    peerId: peerRef.nodeId,
    peerSide: peerEnd.side,
    peerFreeSolo: is_free_solo_end(peerRef, peerEnd.side, pending),
    selfCoord: s0 + snapped.alongA * sSize,
  }
}

function project_snapped_pair(
  item: _PendingAttachment,
  peerRef: EndpointRef,
  selfEnd: EndpointPosition,
  peerEnd: EndpointPosition,
  rects: ReadonlyMap<string, Rect>,
  pending: ReadonlyMap<string, _PendingAttachment[]>,
): _WideProjection | undefined {
  const selfRect = rects.get(item.partId)
  const peerRect = rects.get(peerRef.nodeId)
  if (!selfRect || !peerRect) return undefined
  const snapped = computeStraightOverlapAlong(
    selfRect,
    selfEnd.side,
    peerRect,
    peerEnd.side,
  )
  return snapped
    ? make_wide_projection(
        item,
        peerRef,
        selfEnd,
        peerEnd,
        selfRect,
        snapped,
        pending,
      )
    : undefined
}

function build_wide_projection_item(
  item: _PendingAttachment,
  wire: ResolvedWire,
  entry: { from: EndpointPosition; to: EndpointPosition },
  rects: ReadonlyMap<string, Rect>,
  pending: ReadonlyMap<string, _PendingAttachment[]>,
): _WideProjection | undefined {
  const { selfRef, peerRef, selfEnd, peerEnd } = wire_end_refs(
    item,
    wire,
    entry,
  )
  if (
    !is_end_free(selfRef) ||
    !is_opposite_sides(selfEnd.side, peerEnd.side)
  ) {
    return undefined
  }
  return project_snapped_pair(
    item,
    peerRef,
    selfEnd,
    peerEnd,
    rects,
    pending,
  )
}

function projections_well_separated(
  projections: readonly _WideProjection[],
): boolean {
  const sorted = [...projections].sort((a, b) => a.selfCoord - b.selfCoord)
  return sorted.every((curr, idx) => {
    const next = sorted[idx + 1]
    return (
      !next || next.selfCoord - curr.selfCoord >= MIN_WIDE_PROJECTION_GAP_PX
    )
  })
}

function set_projected_end(
  entry: { from: EndpointPosition; to: EndpointPosition },
  end: 'from' | 'to',
  rect: Rect,
  side: Side,
  along: number,
): void {
  entry[end] = { side, along, at: sidePoint(rect, side, along) }
}

function apply_peer_projection(
  proj: _WideProjection,
  entry: { from: EndpointPosition; to: EndpointPosition },
  rects: ReadonlyMap<string, Rect>,
): void {
  if (!proj.peerFreeSolo) return
  const peerRect = rects.get(proj.peerId)
  if (!peerRect) return
  const peerKey = proj.item.end === 'from' ? 'to' : 'from'
  set_projected_end(entry, peerKey, peerRect, proj.peerSide, proj.peerAlong)
}

function apply_wide_projection(
  proj: _WideProjection,
  rects: ReadonlyMap<string, Rect>,
  mutableEnds: Map<
    string,
    { from: EndpointPosition; to: EndpointPosition }
  >,
): void {
  const entry = mutableEnds.get(proj.item.wireId)
  const selfRect = rects.get(proj.item.partId)
  if (!entry || !selfRect) return
  set_projected_end(
    entry,
    proj.item.end,
    selfRect,
    proj.item.side,
    proj.selfAlong,
  )
  apply_peer_projection(proj, entry, rects)
}

function resolve_wide_group_item(
  item: _PendingAttachment,
  wireById: ReadonlyMap<string, ResolvedWire>,
  rects: ReadonlyMap<string, Rect>,
  pending: ReadonlyMap<string, _PendingAttachment[]>,
  mutableEnds: Map<
    string,
    { from: EndpointPosition; to: EndpointPosition }
  >,
): _WideProjection | undefined {
  const wire = wireById.get(item.wireId)
  const entry = mutableEnds.get(item.wireId)
  if (!wire || !entry) return undefined
  return build_wide_projection_item(item, wire, entry, rects, pending)
}

function collect_wide_projections(
  group: readonly _PendingAttachment[],
  wireById: ReadonlyMap<string, ResolvedWire>,
  rects: ReadonlyMap<string, Rect>,
  pending: ReadonlyMap<string, _PendingAttachment[]>,
  mutableEnds: Map<
    string,
    { from: EndpointPosition; to: EndpointPosition }
  >,
): _WideProjection[] | undefined {
  const projections: _WideProjection[] = []
  for (const item of group) {
    const proj = resolve_wide_group_item(
      item,
      wireById,
      rects,
      pending,
      mutableEnds,
    )
    if (!proj) return undefined
    projections.push(proj)
  }
  return projections
}

function project_wide_face_group(
  group: readonly _PendingAttachment[],
  wireById: ReadonlyMap<string, ResolvedWire>,
  rects: ReadonlyMap<string, Rect>,
  pending: ReadonlyMap<string, _PendingAttachment[]>,
  mutableEnds: Map<
    string,
    { from: EndpointPosition; to: EndpointPosition }
  >,
): void {
  if (group.length < 2) return
  const projections = collect_wide_projections(
    group,
    wireById,
    rects,
    pending,
    mutableEnds,
  )
  if (!projections || !projections_well_separated(projections)) return
  for (const proj of projections) {
    apply_wide_projection(proj, rects, mutableEnds)
  }
}

/**
 * Computes concrete port coordinates on every part, positions `record`
 * field ports at exact row Y centers, snaps overlapping peers straight,
 * separates parallel/bidirectional wires, and fans out crowded faces.
 */
export function computePorts(
  nodes: ReadonlyMap<string, ResolvedNode>,
  rects: ReadonlyMap<string, Rect>,
  wires: readonly ResolvedWire[],
): PortLayoutResult {
  const portsByPart = compute_declared_ports(nodes, rects, wires)
  const pending = new Map<string, _PendingAttachment[]>()
  const mutableEnds = resolve_all_wires(
    wires,
    nodes,
    rects,
    portsByPart,
    pending,
  )
  const wireById = new Map(wires.map((w) => [w.id, w]))
  for (const group of pending.values()) {
    apply_fan_out_group(group, rects, mutableEnds)
    project_wide_face_group(group, wireById, rects, pending, mutableEnds)
  }
  for (const wire of wires) {
    const entry = mutableEnds.get(wire.id)
    if (entry) snap_straight_single_wire(wire, entry, rects, pending)
  }
  separate_parallel_pairs(wires, rects, mutableEnds)
  dodge_declared_ports(wires, rects, portsByPart, mutableEnds)
  return { portsByPart, wireEnds: mutableEnds }
}
