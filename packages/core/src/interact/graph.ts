/**
 * Directed and undirected graph indexing and BFS tracing over a
 * {@link BlueprintScene}.
 */

import type {
  BlueprintScene,
  PlannedPart,
  PlannedWire,
} from '../ir/scene.ts'

export type TraceMode = 'direct' | 'upstream' | 'downstream' | 'all'

/**
 * Lightweight directed edge derived from a {@link PlannedWire}.
 */
export interface WireEdge {
  readonly id: string
  readonly from: string
  readonly to: string
}

/**
 * Precomputed adjacency index for parts, groups, and wires in a scene.
 */
export interface AdjacencyGraph {
  readonly partIds: ReadonlySet<string>
  readonly groupIds: ReadonlySet<string>
  readonly outgoing: ReadonlyMap<string, readonly WireEdge[]>
  readonly incoming: ReadonlyMap<string, readonly WireEdge[]>
  readonly byWireId: ReadonlyMap<string, WireEdge>
  readonly childrenByGroup: ReadonlyMap<string, readonly string[]>
}

/**
 * Set of highlighted part IDs and wire IDs produced by a graph trace.
 */
export interface TraceResult {
  readonly parts: ReadonlySet<string>
  readonly wires: ReadonlySet<string>
}

function pushEdge(
  map: Map<string, WireEdge[]>,
  key: string,
  edge: WireEdge,
): void {
  const existing = map.get(key)
  if (existing) {
    existing.push(edge)
    return
  }
  map.set(key, [edge])
}

function pushChild(
  map: Map<string, string[]>,
  parentId: string | undefined,
  childId: string,
): void {
  if (!parentId) return
  const existing = map.get(parentId)
  if (existing) {
    existing.push(childId)
    return
  }
  map.set(parentId, [childId])
}

function indexParts(
  parts: readonly PlannedPart[],
  ids: Set<string>,
  childrenByGroup: Map<string, string[]>,
): void {
  for (const part of parts) {
    ids.add(part.scopedId)
    pushChild(childrenByGroup, part.parentId, part.scopedId)
  }
}

function indexWires(
  wires: readonly PlannedWire[],
  outgoing: Map<string, WireEdge[]>,
  incoming: Map<string, WireEdge[]>,
  byWireId: Map<string, WireEdge>,
): void {
  for (const wire of wires) {
    const [from, to] = wire.ends
    const edge: WireEdge = { id: wire.id, from, to }
    byWireId.set(wire.id, edge)
    pushEdge(outgoing, from, edge)
    pushEdge(incoming, to, edge)
  }
}

/**
 * Builds an {@link AdjacencyGraph} from a laid-out {@link BlueprintScene}.
 */
export function buildAdjacencyGraph(scene: BlueprintScene): AdjacencyGraph {
  const partIds = new Set<string>()
  const groupIds = new Set<string>()
  const outgoing = new Map<string, WireEdge[]>()
  const incoming = new Map<string, WireEdge[]>()
  const byWireId = new Map<string, WireEdge>()
  const childrenByGroup = new Map<string, string[]>()

  indexParts(scene.parts, partIds, childrenByGroup)
  indexParts(scene.groups, groupIds, childrenByGroup)
  indexWires(scene.wires, outgoing, incoming, byWireId)

  return {
    partIds,
    groupIds,
    outgoing,
    incoming,
    byWireId,
    childrenByGroup,
  }
}

function collectDirect(
  edges: readonly WireEdge[] | undefined,
  parts: Set<string>,
  wires: Set<string>,
  pickEnd: (edge: WireEdge) => string,
): void {
  if (!edges) return
  for (const edge of edges) {
    wires.add(edge.id)
    parts.add(pickEnd(edge))
  }
}

function traceDirect(graph: AdjacencyGraph, partId: string): TraceResult {
  const parts = new Set<string>([partId])
  const wires = new Set<string>()
  collectDirect(graph.outgoing.get(partId), parts, wires, (edge) => edge.to)
  collectDirect(
    graph.incoming.get(partId),
    parts,
    wires,
    (edge) => edge.from,
  )
  return { parts, wires }
}

function visitEdges(
  edges: readonly WireEdge[] | undefined,
  parts: Set<string>,
  wires: Set<string>,
  queue: string[],
  pickEnd: (edge: WireEdge) => string,
): void {
  if (!edges) return
  for (const edge of edges) {
    wires.add(edge.id)
    const next = pickEnd(edge)
    if (!parts.has(next)) {
      parts.add(next)
      queue.push(next)
    }
  }
}

function expandNode(
  graph: AdjacencyGraph,
  nodeId: string,
  mode: Exclude<TraceMode, 'direct'>,
  parts: Set<string>,
  wires: Set<string>,
  queue: string[],
): void {
  if (mode === 'downstream' || mode === 'all') {
    visitEdges(
      graph.outgoing.get(nodeId),
      parts,
      wires,
      queue,
      (edge) => edge.to,
    )
  }
  if (mode === 'upstream' || mode === 'all') {
    visitEdges(
      graph.incoming.get(nodeId),
      parts,
      wires,
      queue,
      (edge) => edge.from,
    )
  }
}

function traceBfs(
  graph: AdjacencyGraph,
  partId: string,
  mode: Exclude<TraceMode, 'direct'>,
): TraceResult {
  const parts = new Set<string>([partId])
  const wires = new Set<string>()
  const queue: string[] = [partId]
  let head = 0

  while (head < queue.length) {
    const current = queue[head]
    head += 1
    if (current !== undefined) {
      expandNode(graph, current, mode, parts, wires, queue)
    }
  }

  return { parts, wires }
}

/**
 * Traces connected parts and wires starting from `partId` according to
 * `mode`.
 */
export function traceFromPart(
  graph: AdjacencyGraph,
  partId: string,
  mode: TraceMode = 'direct',
): TraceResult {
  if (!graph.partIds.has(partId) && !graph.groupIds.has(partId)) {
    return { parts: new Set<string>(), wires: new Set<string>() }
  }
  if (mode === 'direct') {
    return traceDirect(graph, partId)
  }
  return traceBfs(graph, partId, mode)
}

/**
 * Returns the wire and its two endpoint parts for a given `wireId`.
 */
export function traceFromWire(
  graph: AdjacencyGraph,
  wireId: string,
): TraceResult {
  const edge = graph.byWireId.get(wireId)
  if (!edge) {
    return { parts: new Set<string>(), wires: new Set<string>() }
  }
  return {
    parts: new Set<string>([edge.from, edge.to]),
    wires: new Set<string>([edge.id]),
  }
}
