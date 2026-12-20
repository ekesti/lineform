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
  ResolvedWire,
  Side,
} from '#src/ir/index.ts'

import { facing, rectCenter, sidePoint, toPx } from './geom.ts'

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

function inferPortSide(
  partId: string,
  portId: string,
  index: number,
  rects: ReadonlyMap<string, Rect>,
  wires: readonly ResolvedWire[],
): Side {
  const selfRect = rects.get(partId)
  const peer = findPortPeer(partId, portId, wires)
  const peerRect = peer ? rects.get(peer) : undefined
  if (selfRect && peerRect) return facing(selfRect, peerRect)
  return defaultSide(index)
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
      spec.side ?? inferPortSide(partId, spec.id, i, rects, wires)
    const list = bySide.get(side) ?? []
    list.push(spec)
    bySide.set(side, list)
  }
  return bySide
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
    const along = spec.along ?? (i + 1) / (total + 1)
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
  if (named) return { at: named.at, side: named.side, along: named.along }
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
      updateFanOutItem(item, (i + 1) / (count + 1), rects, mutableEnds)
    }
  }
}

function resolveWirePair(
  wire: ResolvedWire,
  order: number,
  rects: ReadonlyMap<string, Rect>,
  portsByPart: ReadonlyMap<string, readonly PlannedPort[]>,
  pending: Map<string, PendingAttachment[]>,
): { from: EndpointPosition; to: EndpointPosition } | undefined {
  const from = resolveSingleEnd(wire.from, wire.to, wire.via?.[0], {
    wire,
    end: 'from',
    order,
    rects,
    portsByPart,
    pending,
  })
  const to = resolveSingleEnd(wire.to, wire.from, wire.via?.at(-1), {
    wire,
    end: 'to',
    order,
    rects,
    portsByPart,
    pending,
  })
  return from && to ? { from, to } : undefined
}

function resolveAllWires(
  wires: readonly ResolvedWire[],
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
    const pair = resolveWirePair(wire, i, rects, portsByPart, pending)
    if (pair) mutableEnds.set(wire.id, pair)
  }
  return mutableEnds
}

/**
 * Computes concrete port coordinates on every part and automatically fans
 * out multiple wires sharing the same face of a part.
 */
export function computePorts(
  nodes: ReadonlyMap<string, ResolvedNode>,
  rects: ReadonlyMap<string, Rect>,
  wires: readonly ResolvedWire[],
): PortLayoutResult {
  const portsByPart = computeDeclaredPorts(nodes, rects, wires)
  const pending = new Map<string, PendingAttachment[]>()
  const mutableEnds = resolveAllWires(wires, rects, portsByPart, pending)
  for (const group of pending.values()) {
    applyFanOutGroup(group, rects, mutableEnds)
  }
  return { portsByPart, wireEnds: mutableEnds }
}
