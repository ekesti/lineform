/**
 * Fast, deterministic, zero-dependency Sugiyama layered DAG layout (`auto`
 * container): induced descendant edge extraction, DFS back-edge cycle
 * breaking, longest-path layering, barycenter crossing reduction, and
 * directional placement (`lr`, `tb`, `rl`, `bt`).
 */

import type {
  AutoDir,
  ResolvedContainerNode,
  ResolvedNode,
  ResolvedWire,
} from '#src/ir/index.ts'

import type {
  MeasureContext,
  MeasuredChild,
  MeasuredNode,
} from './types.ts'
import { buildLabeledPairGaps, pairGapBetween } from './wire-gap.ts'

const DEFAULT_GAP = 2
const MAX_SWEEPS = 4

interface Edge {
  readonly from: number
  readonly to: number
}

function indexDescendants(
  node: ResolvedNode,
  childIndex: number,
  map: Map<string, number>,
): void {
  map.set(node.scopedId, childIndex)
  for (const child of node.children) {
    indexDescendants(child, childIndex, map)
  }
}

function buildDescendantMap(
  children: readonly ResolvedNode[],
): Map<string, number> {
  const map = new Map<string, number>()
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i]
    if (child) indexDescendants(child, i, map)
  }
  return map
}

function wireToEdge(
  wire: ResolvedWire,
  owner: ReadonlyMap<string, number>,
): Edge | undefined {
  const u = owner.get(wire.from.nodeId)
  const v = owner.get(wire.to.nodeId)
  if (u === undefined || v === undefined || u === v) return undefined
  return { from: u, to: v }
}

function extractInducedEdges(
  children: readonly ResolvedNode[],
  wires: readonly ResolvedWire[],
): Edge[] {
  const owner = buildDescendantMap(children)
  const raw: Edge[] = []
  for (const wire of wires) {
    const edge = wireToEdge(wire, owner)
    if (edge) raw.push(edge)
  }
  return dedupeEdges(raw)
}

function buildAdjacency(count: number, edges: readonly Edge[]): number[][] {
  const adj: number[][] = Array.from({ length: count }, () => [])
  for (const edge of edges) {
    adj[edge.from]?.push(edge.to)
  }
  return adj
}

function classifyEdge(
  u: number,
  v: number,
  adj: readonly (readonly number[])[],
  color: Uint8Array,
  acyclic: Edge[],
): void {
  const state = color[v] ?? 0
  if (state === 1) {
    acyclic.push({ from: v, to: u })
    return
  }
  acyclic.push({ from: u, to: v })
  if (state === 0) dfsClassify(v, adj, color, acyclic)
}

function dfsClassify(
  u: number,
  adj: readonly (readonly number[])[],
  color: Uint8Array,
  acyclic: Edge[],
): void {
  color[u] = 1
  for (const v of adj[u] ?? []) {
    classifyEdge(u, v, adj, color, acyclic)
  }
  color[u] = 2
}

function breakCycles(count: number, edges: readonly Edge[]): Edge[] {
  const adj = buildAdjacency(count, edges)
  const color = new Uint8Array(count)
  const raw: Edge[] = []
  for (let u = 0; u < count; u += 1) {
    if (color[u] === 0) dfsClassify(u, adj, color, raw)
  }
  return dedupeEdges(raw)
}

function dedupeEdges(edges: readonly Edge[]): Edge[] {
  const seen = new Set<string>()
  const out: Edge[] = []
  for (const edge of edges) {
    const key = `${edge.from}->${edge.to}`
    if (!seen.has(key)) {
      seen.add(key)
      out.push(edge)
    }
  }
  return out
}

function assignRanks(count: number, edges: readonly Edge[]): number[] {
  const adj = buildAdjacency(count, edges)
  const indeg = new Int32Array(count)
  for (const edge of edges) {
    indeg[edge.to] = (indeg[edge.to] ?? 0) + 1
  }
  const queue: number[] = []
  for (let i = 0; i < count; i += 1) {
    if (indeg[i] === 0) queue.push(i)
  }
  return relaxRanks(count, adj, indeg, queue)
}

function relaxSingleEdge(
  v: number,
  nextRank: number,
  ranks: number[],
  indeg: Int32Array,
  queue: number[],
): void {
  ranks[v] = Math.max(ranks[v] ?? 0, nextRank)
  const rem = (indeg[v] ?? 1) - 1
  indeg[v] = rem
  if (rem === 0) queue.push(v)
}

function relaxNeighbors(
  u: number,
  adj: readonly (readonly number[])[],
  ranks: number[],
  indeg: Int32Array,
  queue: number[],
): void {
  const nextRank = (ranks[u] ?? 0) + 1
  for (const v of adj[u] ?? []) {
    relaxSingleEdge(v, nextRank, ranks, indeg, queue)
  }
}

function relaxRanks(
  count: number,
  adj: readonly (readonly number[])[],
  indeg: Int32Array,
  queue: number[],
): number[] {
  const ranks = Array.from({ length: count }, () => 0)
  let head = 0
  while (head < queue.length) {
    const u = queue[head]
    head += 1
    if (u !== undefined) relaxNeighbors(u, adj, ranks, indeg, queue)
  }
  return ranks
}

function groupIntoLayers(ranks: readonly number[]): number[][] {
  let maxRank = 0
  for (const r of ranks) maxRank = Math.max(maxRank, r)
  const layers: number[][] = Array.from({ length: maxRank + 1 }, () => [])
  for (let i = 0; i < ranks.length; i += 1) {
    layers[ranks[i] ?? 0]?.push(i)
  }
  return layers
}

function buildNeighborSets(
  count: number,
  edges: readonly Edge[],
): { preds: number[][]; succs: number[][] } {
  const preds: number[][] = Array.from({ length: count }, () => [])
  const succs: number[][] = Array.from({ length: count }, () => [])
  for (const edge of edges) {
    succs[edge.from]?.push(edge.to)
    preds[edge.to]?.push(edge.from)
  }
  return { preds, succs }
}

function positionIndex(layer: readonly number[]): Map<number, number> {
  const map = new Map<number, number>()
  for (let i = 0; i < layer.length; i += 1) {
    const id = layer[i]
    if (id !== undefined) map.set(id, i)
  }
  return map
}

function nodeBarycenter(
  nodeIdx: number,
  fallbackPos: number,
  neighbors: readonly number[],
  refPos: ReadonlyMap<number, number>,
): number {
  let sum = 0
  let hits = 0
  for (const nb of neighbors) {
    const pos = refPos.get(nb)
    if (pos !== undefined) {
      sum += pos
      hits += 1
    }
  }
  return hits > 0 ? sum / hits : fallbackPos
}

function reorderLayer(
  layer: number[],
  refLayer: readonly number[],
  neighborsByNode: readonly (readonly number[])[],
): void {
  const refPos = positionIndex(refLayer)
  const scored = layer.map((nodeIdx, pos) => ({
    nodeIdx,
    score: nodeBarycenter(
      nodeIdx,
      pos,
      neighborsByNode[nodeIdx] ?? [],
      refPos,
    ),
  }))
  scored.sort((a, b) =>
    Math.abs(a.score - b.score) > 1e-6
      ? a.score - b.score
      : a.nodeIdx - b.nodeIdx,
  )
  for (let i = 0; i < scored.length; i += 1) {
    const entry = scored[i]
    if (entry) layer[i] = entry.nodeIdx
  }
}

function sweepForward(
  layers: number[][],
  preds: readonly (readonly number[])[],
): void {
  for (let r = 1; r < layers.length; r += 1) {
    const curr = layers[r]
    const prev = layers[r - 1]
    if (curr && prev) reorderLayer(curr, prev, preds)
  }
}

function sweepBackward(
  layers: number[][],
  succs: readonly (readonly number[])[],
): void {
  for (let r = layers.length - 2; r >= 0; r -= 1) {
    const curr = layers[r]
    const next = layers[r + 1]
    if (curr && next) reorderLayer(curr, next, succs)
  }
}

function reduceCrossings(
  layers: number[][],
  count: number,
  edges: readonly Edge[],
): void {
  if (layers.length <= 1) return
  const { preds, succs } = buildNeighborSets(count, edges)
  for (let sweep = 0; sweep < MAX_SWEEPS; sweep += 1) {
    if (sweep % 2 === 0) sweepForward(layers, preds)
    else sweepBackward(layers, succs)
  }
}

interface LayerMetric {
  readonly main: number
  readonly cross: number
}

function nodeMainCross(
  m: MeasuredNode,
  horiz: boolean,
): { main: number; cross: number } {
  return horiz ? { main: m.w, cross: m.h } : { main: m.h, cross: m.w }
}

function measureLayer(
  layer: readonly number[],
  measured: readonly MeasuredNode[],
  horiz: boolean,
  siblingGap: number,
): LayerMetric {
  let maxMain = 0
  let sumCross = 0
  for (const idx of layer) {
    const m = measured[idx]
    if (!m) continue
    const dims = nodeMainCross(m, horiz)
    maxMain = Math.max(maxMain, dims.main)
    sumCross += dims.cross
  }
  const cross = sumCross + siblingGap * Math.max(0, layer.length - 1)
  return { main: maxMain, cross }
}

interface PlaceLayerArgs {
  readonly layer: readonly number[]
  readonly metric: LayerMetric
  readonly mainOffset: number
  readonly maxCross: number
  readonly horiz: boolean
  readonly siblingGap: number
  readonly measured: readonly MeasuredNode[]
}

function buildLayerChild(
  m: MeasuredNode,
  mainOffset: number,
  layerMain: number,
  crossCursor: number,
  horiz: boolean,
): { child: MeasuredChild; cross: number } {
  const { main, cross } = nodeMainCross(m, horiz)
  const mainPos = mainOffset + (layerMain - main) / 2
  const child: MeasuredChild = {
    node: m.node,
    x: horiz ? mainPos : crossCursor,
    y: horiz ? crossCursor : mainPos,
    measured: m,
  }
  return { child, cross }
}

function placeSingleLayer(args: PlaceLayerArgs): MeasuredChild[] {
  const {
    layer,
    metric,
    mainOffset,
    maxCross,
    horiz,
    siblingGap,
    measured,
  } = args
  let crossCursor = (maxCross - metric.cross) / 2
  const out: MeasuredChild[] = []
  for (const idx of layer) {
    const m = measured[idx]
    if (!m) continue
    const { child, cross } = buildLayerChild(
      m,
      mainOffset,
      metric.main,
      crossCursor,
      horiz,
    )
    out.push(child)
    crossCursor += cross + siblingGap
  }
  return out
}

function orderLayersForDir(layers: number[][], dir: AutoDir): number[][] {
  return dir === 'rl' || dir === 'bt' ? [...layers].reverse() : layers
}

function gapBetweenLayers(
  layerA: readonly number[],
  layerB: readonly number[],
  baseGap: number,
  pairGaps: ReadonlyMap<string, number>,
): number {
  let maxGap = baseGap
  for (const a of layerA) {
    for (const b of layerB) {
      maxGap = Math.max(maxGap, pairGapBetween(a, b, baseGap, pairGaps))
    }
  }
  return maxGap
}

function computeLayerGaps(
  ordered: readonly (readonly number[])[],
  baseGap: number,
  pairGaps: ReadonlyMap<string, number>,
): number[] {
  const gaps: number[] = []
  for (let i = 0; i < ordered.length - 1; i += 1) {
    const curr = ordered[i]
    const next = ordered[i + 1]
    if (curr && next) {
      gaps.push(gapBetweenLayers(curr, next, baseGap, pairGaps))
    }
  }
  return gaps
}

function placeOrderedLayers(
  ordered: readonly (readonly number[])[],
  metrics: readonly LayerMetric[],
  maxCross: number,
  horiz: boolean,
  gap: number,
  layerGaps: readonly number[],
  measured: readonly MeasuredNode[],
): { totalMain: number; children: MeasuredChild[] } {
  const siblingGap = Math.max(1, gap)
  const children: MeasuredChild[] = []
  let mainCursor = 0
  for (let i = 0; i < ordered.length; i += 1) {
    const layer = ordered[i]
    const metric = metrics[i]
    if (!layer || !metric) continue
    children.push(
      ...placeSingleLayer({
        layer,
        metric,
        mainOffset: mainCursor,
        maxCross,
        horiz,
        siblingGap,
        measured,
      }),
    )
    mainCursor += metric.main + (layerGaps[i] ?? 0)
  }
  return { totalMain: mainCursor, children }
}

function computeLayerLayout(
  layers: number[][],
  measured: readonly MeasuredNode[],
  dir: AutoDir,
  gap: number,
  pairGaps: ReadonlyMap<string, number>,
): { w: number; h: number; children: MeasuredChild[] } {
  const horiz = dir === 'lr' || dir === 'rl'
  const ordered = orderLayersForDir(layers, dir)
  const layerGaps = computeLayerGaps(ordered, gap, pairGaps)
  const metrics = ordered.map((layer) =>
    measureLayer(layer, measured, horiz, Math.max(1, gap)),
  )
  let maxCross = 0
  for (const m of metrics) maxCross = Math.max(maxCross, m.cross)
  const { totalMain, children } = placeOrderedLayers(
    ordered,
    metrics,
    maxCross,
    horiz,
    gap,
    layerGaps,
    measured,
  )
  return {
    w: horiz ? totalMain : maxCross,
    h: horiz ? maxCross : totalMain,
    children,
  }
}

function autoFinalSize(
  explicit: readonly [number, number] | undefined,
  w: number,
  h: number,
): { w: number; h: number } {
  return explicit
    ? { w: Math.max(explicit[0], w), h: Math.max(explicit[1], h) }
    : { w, h }
}

/**
 * Measures an `auto` layered DAG container using deterministic Sugiyama
 * layering and barycenter crossing reduction.
 */
export function measureAuto(
  node: ResolvedContainerNode,
  ctx: MeasureContext,
): MeasuredNode {
  const measured = node.children.map((child) => ctx.measure(child, false))
  if (measured.length === 0) {
    return { node, w: 0, h: 0, children: [] }
  }
  const induced = extractInducedEdges(node.children, ctx.wires)
  const acyclic = breakCycles(measured.length, induced)
  const layers = groupIntoLayers(assignRanks(measured.length, acyclic))
  reduceCrossings(layers, measured.length, acyclic)
  const dir = node.dir ?? 'lr'
  const horiz = dir === 'lr' || dir === 'rl'
  const pairGaps = buildLabeledPairGaps(node.children, ctx.wires, horiz)
  const placed = computeLayerLayout(
    layers,
    measured,
    dir,
    node.gap ?? DEFAULT_GAP,
    pairGaps,
  )
  const { w, h } = autoFinalSize(node.size, placed.w, placed.h)
  return { node, w, h, children: placed.children }
}
