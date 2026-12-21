/**
 * Directed and undirected graph indexing and BFS tracing over a
 * {@link BlueprintScene}.
 */

import type { BlueprintScene, PlannedPart, PlannedWire } from '../ir/scene'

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

function push_edge(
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

function push_child(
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

function index_parts(
  parts: readonly PlannedPart[],
  ids: Set<string>,
  childrenByGroup: Map<string, string[]>,
): void {
  for (const part of parts) {
    ids.add(part.scopedId)
    push_child(childrenByGroup, part.parentId, part.scopedId)
  }
}

function index_wires(
  wires: readonly PlannedWire[],
  outgoing: Map<string, WireEdge[]>,
  incoming: Map<string, WireEdge[]>,
  byWireId: Map<string, WireEdge>,
): void {
  for (const wire of wires) {
    const [from, to] = wire.ends
    const edge: WireEdge = { id: wire.id, from, to }
    byWireId.set(wire.id, edge)
    push_edge(outgoing, from, edge)
    push_edge(incoming, to, edge)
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

  index_parts(scene.parts, partIds, childrenByGroup)
  index_parts(scene.groups, groupIds, childrenByGroup)
  index_wires(scene.wires, outgoing, incoming, byWireId)

  return {
    partIds,
    groupIds,
    outgoing,
    incoming,
    byWireId,
    childrenByGroup,
  }
}

function collect_direct(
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

function trace_direct(graph: AdjacencyGraph, partId: string): TraceResult {
  const parts = new Set<string>([partId])
  const wires = new Set<string>()
  collect_direct(
    graph.outgoing.get(partId),
    parts,
    wires,
    (edge) => edge.to,
  )
  collect_direct(
    graph.incoming.get(partId),
    parts,
    wires,
    (edge) => edge.from,
  )
  return { parts, wires }
}

function visit_edges(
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

function expand_node(
  graph: AdjacencyGraph,
  nodeId: string,
  mode: Exclude<TraceMode, 'direct'>,
  parts: Set<string>,
  wires: Set<string>,
  queue: string[],
): void {
  if (mode === 'downstream' || mode === 'all') {
    visit_edges(
      graph.outgoing.get(nodeId),
      parts,
      wires,
      queue,
      (edge) => edge.to,
    )
  }
  if (mode === 'upstream' || mode === 'all') {
    visit_edges(
      graph.incoming.get(nodeId),
      parts,
      wires,
      queue,
      (edge) => edge.from,
    )
  }
}

function trace_bfs(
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
      expand_node(graph, current, mode, parts, wires, queue)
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
    return trace_direct(graph, partId)
  }
  return trace_bfs(graph, partId, mode)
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
