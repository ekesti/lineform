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
} from '#src/ir/index.ts'

import { UNIT, facing, rectCenter, sidePoint, toPx } from './geom.ts'

const RECORD_HEADER_PX = 1.4 * UNIT
const MIN_ALONG = 0.22
const MAX_ALONG = 0.78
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

interface PendingAttachment {
  readonly wireId: string
  readonly end: 'from' | 'to'
  readonly partId: string
  readonly side: Side
  readonly sortKey: number
  readonly order: number
}

const DEFAULT_SIDES: readonly Side[] = ['w', 'e', 'n', 's']

function defaultSide(index: number): Side {
  return DEFAULT_SIDES[index % DEFAULT_SIDES.length] ?? 'w'
}

function isRecordWithFields(node: ResolvedNode): node is ResolvedShapeNode {
  return (
    node.nodeType === 'shape' &&
    node.shape === 'record' &&
    Boolean(node.parsedFields?.length)
  )
}

function recordFieldIndex(node: ResolvedShapeNode, portId: string): number {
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

function peerHorizontalSide(selfRect: Rect, peerRect: Rect): Side {
  const [sx] = rectCenter(selfRect)
  const [px] = rectCenter(peerRect)
  return px < sx ? 'w' : 'e'
}

function resolvePeerSide(
  selfRect: Rect,
  peerRect: Rect,
  horizontalOnly: boolean,
): Side {
  return horizontalOnly
    ? peerHorizontalSide(selfRect, peerRect)
    : facing(selfRect, peerRect)
}

function lookupPeerRect(
  partId: string,
  portId: string,
  rects: ReadonlyMap<string, Rect>,
  wires: readonly ResolvedWire[],
): Rect | undefined {
  const peer = findPortPeer(partId, portId, wires)
  return peer ? rects.get(peer) : undefined
}

function inferPortSide(
  partId: string,
  portId: string,
  index: number,
  rects: ReadonlyMap<string, Rect>,
  wires: readonly ResolvedWire[],
  horizontalOnly = false,
): Side {
  const selfRect = rects.get(partId)
  const peerRect = lookupPeerRect(partId, portId, rects, wires)
  if (selfRect && peerRect) {
    return resolvePeerSide(selfRect, peerRect, horizontalOnly)
  }
  return horizontalOnly ? 'e' : defaultSide(index)
}

function wireMatchesPort(
  ref: EndpointRef,
  partId: string,
  portId: string,
): boolean {
  return ref.nodeId === partId && ref.portId === portId
}

function findPortPeer(
  partId: string,
  portId: string,
  wires: readonly ResolvedWire[],
): string | undefined {
  for (const wire of wires) {
    if (wireMatchesPort(wire.from, partId, portId)) return wire.to.nodeId
    if (wireMatchesPort(wire.to, partId, portId)) return wire.from.nodeId
  }
  return undefined
}

function buildRecordPort(
  node: ResolvedShapeNode,
  rect: Rect,
  spec: ResolvedPortSpec,
  index: number,
  rects: ReadonlyMap<string, Rect>,
  wires: readonly ResolvedWire[],
): PlannedPort {
  const fIdx = recordFieldIndex(node, spec.id)
  const side =
    spec.side ??
    inferPortSide(node.scopedId, spec.id, index, rects, wires, true)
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

function layoutRecordPorts(
  node: ResolvedShapeNode,
  rect: Rect,
  rects: ReadonlyMap<string, Rect>,
  wires: readonly ResolvedWire[],
): PlannedPort[] {
  return node.ports.map((spec, idx) =>
    buildRecordPort(node, rect, spec, idx, rects, wires),
  )
}

function groupPortsBySide(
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
      spec.side ?? inferPortSide(partId, spec.id, i, rects, wires, false)
    const list = bySide.get(side) ?? []
    list.push(spec)
    bySide.set(side, list)
  }
  return bySide
}

function fanOutAlong(index: number, count: number): number {
  if (count <= 3) return (index + 1) / (count + 1)
  return MIN_ALONG + (index / (count - 1)) * (MAX_ALONG - MIN_ALONG)
}

function buildSidePorts(
  rect: Rect,
  side: Side,
  specs: readonly ResolvedPortSpec[],
): PlannedPort[] {
  const total = specs.length
  const out: PlannedPort[] = []
  for (let i = 0; i < total; i += 1) {
    const spec = specs[i]
    if (!spec) continue
    const along = spec.along ?? fanOutAlong(i, total)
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

function layoutNodePorts(
  node: ResolvedNode,
  rects: ReadonlyMap<string, Rect>,
  wires: readonly ResolvedWire[],
): PlannedPort[] {
  const rect = rects.get(node.scopedId)
  if (!rect || node.ports.length === 0) return []
  if (isRecordWithFields(node)) {
    return layoutRecordPorts(node, rect, rects, wires)
  }
  const bySide = groupPortsBySide(node.scopedId, node.ports, rects, wires)
  const out: PlannedPort[] = []
  for (const [side, specs] of bySide) {
    out.push(...buildSidePorts(rect, side, specs))
  }
  return out
}

function computeDeclaredPorts(
  nodes: ReadonlyMap<string, ResolvedNode>,
  rects: ReadonlyMap<string, Rect>,
  wires: readonly ResolvedWire[],
): Map<string, PlannedPort[]> {
  const portsByPart = new Map<string, PlannedPort[]>()
  for (const [id, node] of nodes) {
    const planned = layoutNodePorts(node, rects, wires)
    if (planned.length > 0) {
      portsByPart.set(id, planned)
    }
  }
  return portsByPart
}

function findNamedPort(
  ports: readonly PlannedPort[] | undefined,
  portId: string | undefined,
): PlannedPort | undefined {
  if (!ports || !portId) return undefined
  return ports.find((port) => port.id === portId)
}

function aimRect(otherRect: Rect, viaPoint: Point | undefined): Rect {
  if (!viaPoint) return otherRect
  const [vx, vy] = toPx(viaPoint)
  return { x: vx, y: vy, w: 0, h: 0 }
}

function sortAxisKey(side: Side, target: Rect): number {
  const [cx, cy] = rectCenter(target)
  return side === 'n' || side === 's' ? cx : cy
}

interface ResolveEndContext {
  readonly wire: ResolvedWire
  readonly end: 'from' | 'to'
  readonly order: number
  readonly nodes: ReadonlyMap<string, ResolvedNode>
  readonly rects: ReadonlyMap<string, Rect>
  readonly portsByPart: ReadonlyMap<string, readonly PlannedPort[]>
  readonly pending: Map<string, PendingAttachment[]>
}

function recordPending(
  ref: EndpointRef,
  side: Side,
  target: Rect,
  ctx: ResolveEndContext,
): void {
  const key = `${ref.nodeId}:${side}`
  const list = ctx.pending.get(key) ?? []
  list.push({
    wireId: ctx.wire.id,
    end: ctx.end,
    partId: ref.nodeId,
    side,
    sortKey: sortAxisKey(side, target),
    order: ctx.order,
  })
  ctx.pending.set(key, list)
}

function resolveImplicitEnd(
  ref: EndpointRef,
  selfRect: Rect,
  otherRect: Rect,
  viaHint: Point | undefined,
  ctx: ResolveEndContext,
): EndpointPosition {
  const target = aimRect(otherRect, viaHint)
  const side = ref.side ?? facing(selfRect, target)
  if (ref.along !== undefined) {
    return {
      at: sidePoint(selfRect, side, ref.along),
      side,
      along: ref.along,
    }
  }
  recordPending(ref, side, target, ctx)
  return { at: sidePoint(selfRect, side, 0.5), side, along: 0.5 }
}

function resolveRecordFieldEnd(
  named: PlannedPort,
  node: ResolvedNode | undefined,
  selfRect: Rect,
  otherRect: Rect,
): EndpointPosition {
  if (!node || !isRecordWithFields(node)) {
    return { at: named.at, side: named.side, along: named.along }
  }
  const spec = node.ports.find((p) => p.id === named.id)
  if (spec?.side) {
    return { at: named.at, side: named.side, along: named.along }
  }
  const side = peerHorizontalSide(selfRect, otherRect)
  return {
    at: sidePoint(selfRect, side, named.along),
    side,
    along: named.along,
  }
}

function resolveSingleEnd(
  ref: EndpointRef,
  otherRef: EndpointRef,
  viaHint: Point | undefined,
  ctx: ResolveEndContext,
): EndpointPosition | undefined {
  const selfRect = ctx.rects.get(ref.nodeId)
  const otherRect = ctx.rects.get(otherRef.nodeId)
  if (!selfRect || !otherRect) return undefined
  const named = findNamedPort(ctx.portsByPart.get(ref.nodeId), ref.portId)
  if (named) {
    return resolveRecordFieldEnd(
      named,
      ctx.nodes.get(ref.nodeId),
      selfRect,
      otherRect,
    )
  }
  return resolveImplicitEnd(ref, selfRect, otherRect, viaHint, ctx)
}

function comparePending(
  a: PendingAttachment,
  b: PendingAttachment,
): number {
  const diff = a.sortKey - b.sortKey
  return Math.abs(diff) > 0.01 ? diff : a.order - b.order
}

function updateFanOutItem(
  item: PendingAttachment,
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

function applyFanOutGroup(
  group: PendingAttachment[],
  rects: ReadonlyMap<string, Rect>,
  mutableEnds: Map<
    string,
    { from: EndpointPosition; to: EndpointPosition }
  >,
): void {
  if (group.length <= 1) return
  group.sort(comparePending)
  const count = group.length
  for (let i = 0; i < count; i += 1) {
    const item = group[i]
    if (item) {
      updateFanOutItem(item, fanOutAlong(i, count), rects, mutableEnds)
    }
  }
}

const OPPOSITE_SIDE: Record<Side, Side> = {
  e: 'w',
  w: 'e',
  n: 's',
  s: 'n',
}

function isOppositeSides(a: Side, b: Side): boolean {
  return OPPOSITE_SIDE[a] === b
}

function isEndFree(ref: EndpointRef): boolean {
  return ref.along === undefined && ref.portId === undefined
}

function perpInterval(
  rect: Rect,
  horiz: boolean,
): readonly [number, number] {
  return horiz ? [rect.y, rect.h] : [rect.x, rect.w]
}

/**
 * Computes snapped `along` coordinates for two opposite-facing rects whose
 * safe interior `[0.22, 0.78]` perpendicular intervals overlap, enabling
 * laser-straight wires with zero Z-jogs and zero corner-grazing ports.
 */
export function computeStraightOverlapAlong(
  rectA: Rect,
  sideA: Side,
  rectB: Rect,
  sideB: Side,
): { readonly alongA: number; readonly alongB: number } | undefined {
  if (!isOppositeSides(sideA, sideB)) return undefined
  const horiz = sideA === 'e' || sideA === 'w'
  const [a0, aSize] = perpInterval(rectA, horiz)
  const [b0, bSize] = perpInterval(rectB, horiz)
  const lo = Math.max(a0 + MIN_ALONG * aSize, b0 + MIN_ALONG * bSize)
  const hi = Math.min(a0 + MAX_ALONG * aSize, b0 + MAX_ALONG * bSize)
  if (hi < lo) return undefined
  const mid = (lo + hi) / 2
  return {
    alongA: clampAlong((mid - a0) / Math.max(1, aSize)),
    alongB: clampAlong((mid - b0) / Math.max(1, bSize)),
  }
}

function isSoloSide(
  partId: string,
  side: Side,
  pending: ReadonlyMap<string, PendingAttachment[]>,
): boolean {
  return (pending.get(`${partId}:${side}`)?.length ?? 0) <= 1
}

function canStraightSnap(
  wire: ResolvedWire,
  entry: { from: EndpointPosition; to: EndpointPosition },
  pending: ReadonlyMap<string, PendingAttachment[]>,
): boolean {
  if (wire.from.nodeId === wire.to.nodeId) return false
  if (!isEndFree(wire.from) || !isEndFree(wire.to)) return false
  return (
    isSoloSide(wire.from.nodeId, entry.from.side, pending) &&
    isSoloSide(wire.to.nodeId, entry.to.side, pending)
  )
}

function applyStraightSnap(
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

function snapStraightSingleWire(
  wire: ResolvedWire,
  entry: { from: EndpointPosition; to: EndpointPosition },
  rects: ReadonlyMap<string, Rect>,
  pending: ReadonlyMap<string, PendingAttachment[]>,
): void {
  if (!canStraightSnap(wire, entry, pending)) return
  const rectA = rects.get(wire.from.nodeId)
  const rectB = rects.get(wire.to.nodeId)
  if (rectA && rectB) applyStraightSnap(entry, rectA, rectB)
}

function unorderedPairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

/**
 * Clamps an unconstrained port `along` offset safely inside `[0.22, 0.78]`
 * so automatic ports never land flush on box corners.
 */
export function clampAlong(value: number): number {
  return Math.max(MIN_ALONG, Math.min(MAX_ALONG, value))
}

function applyParallelEndOffset(
  wire: ResolvedWire,
  entry: { from: EndpointPosition; to: EndpointPosition },
  offset: number,
  rects: ReadonlyMap<string, Rect>,
): void {
  const rectA = rects.get(wire.from.nodeId)
  const rectB = rects.get(wire.to.nodeId)
  if (rectA && isEndFree(wire.from)) {
    const along = clampAlong(0.5 + offset)
    entry.from = {
      side: entry.from.side,
      along,
      at: sidePoint(rectA, entry.from.side, along),
    }
  }
  if (rectB && isEndFree(wire.to)) {
    const along = clampAlong(0.5 + offset)
    entry.to = {
      side: entry.to.side,
      along,
      at: sidePoint(rectB, entry.to.side, along),
    }
  }
}

function groupByUnorderedPair(
  wires: readonly ResolvedWire[],
): Map<string, ResolvedWire[]> {
  const byPair = new Map<string, ResolvedWire[]>()
  for (const w of wires) {
    if (w.from.nodeId === w.to.nodeId) continue
    const key = unorderedPairKey(w.from.nodeId, w.to.nodeId)
    const list = byPair.get(key) ?? []
    list.push(w)
    byPair.set(key, list)
  }
  return byPair
}

function offsetWireAtIndex(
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
    applyParallelEndOffset(
      w,
      entry,
      (index - half) * PARALLEL_ALONG_STEP,
      rects,
    )
  }
}

function separatePairGroup(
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
    if (w) offsetWireAtIndex(w, i, half, rects, mutableEnds)
  }
}

function separateParallelPairs(
  wires: readonly ResolvedWire[],
  rects: ReadonlyMap<string, Rect>,
  mutableEnds: Map<
    string,
    { from: EndpointPosition; to: EndpointPosition }
  >,
): void {
  for (const group of groupByUnorderedPair(wires).values()) {
    separatePairGroup(group, rects, mutableEnds)
  }
}

function resolveWirePair(
  wire: ResolvedWire,
  order: number,
  nodes: ReadonlyMap<string, ResolvedNode>,
  rects: ReadonlyMap<string, Rect>,
  portsByPart: ReadonlyMap<string, readonly PlannedPort[]>,
  pending: Map<string, PendingAttachment[]>,
): { from: EndpointPosition; to: EndpointPosition } | undefined {
  const from = resolveSingleEnd(wire.from, wire.to, wire.via?.[0], {
    wire,
    end: 'from',
    order,
    nodes,
    rects,
    portsByPart,
    pending,
  })
  const to = resolveSingleEnd(wire.to, wire.from, wire.via?.at(-1), {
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

function resolveAllWires(
  wires: readonly ResolvedWire[],
  nodes: ReadonlyMap<string, ResolvedNode>,
  rects: ReadonlyMap<string, Rect>,
  portsByPart: ReadonlyMap<string, readonly PlannedPort[]>,
  pending: Map<string, PendingAttachment[]>,
): Map<string, { from: EndpointPosition; to: EndpointPosition }> {
  const mutableEnds = new Map<
    string,
    { from: EndpointPosition; to: EndpointPosition }
  >()
  for (let i = 0; i < wires.length; i += 1) {
    const wire = wires[i]
    if (!wire) continue
    const pair = resolveWirePair(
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
  const portsByPart = computeDeclaredPorts(nodes, rects, wires)
  const pending = new Map<string, PendingAttachment[]>()
  const mutableEnds = resolveAllWires(
    wires,
    nodes,
    rects,
    portsByPart,
    pending,
  )
  for (const group of pending.values()) {
    applyFanOutGroup(group, rects, mutableEnds)
  }
  for (const wire of wires) {
    const entry = mutableEnds.get(wire.id)
    if (entry) snapStraightSingleWire(wire, entry, rects, pending)
  }
  separateParallelPairs(wires, rects, mutableEnds)
  return { portsByPart, wireEnds: mutableEnds }
}
