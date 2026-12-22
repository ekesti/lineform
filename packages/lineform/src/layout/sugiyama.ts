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
} from '#src/ir'

import type { MeasureContext, MeasuredChild, MeasuredNode } from './types'
import {
  buildLabeledPairGaps,
  harmonizeSiblingGaps,
  pairGapBetween,
} from './wire-gap'

const DEFAULT_GAP = 2
const MAX_SWEEPS = 4
const ALIGN_SWEEPS = 4
const SKIP_CHANNEL_PAD = 1.25
const SKIP_RANK_MIN_GAP = 2.25

interface _Edge {
  readonly from: number
  readonly to: number
}

function index_descendants(
  node: ResolvedNode,
  childIndex: number,
  map: Map<string, number>,
): void {
  map.set(node.scopedId, childIndex)
  for (const child of node.children) {
    index_descendants(child, childIndex, map)
  }
}

function build_descendant_map(
  children: readonly ResolvedNode[],
): Map<string, number> {
  const map = new Map<string, number>()
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i]
    if (child) index_descendants(child, i, map)
  }
  return map
}

function wire_to_edge(
  wire: ResolvedWire,
  owner: ReadonlyMap<string, number>,
): _Edge | undefined {
  const u = owner.get(wire.from.nodeId)
  const v = owner.get(wire.to.nodeId)
  if (u === undefined || v === undefined || u === v) return undefined
  return { from: u, to: v }
}

function extract_induced_edges(
  children: readonly ResolvedNode[],
  wires: readonly ResolvedWire[],
): _Edge[] {
  const owner = build_descendant_map(children)
  const raw: _Edge[] = []
  for (const wire of wires) {
    const edge = wire_to_edge(wire, owner)
    if (edge) raw.push(edge)
  }
  return dedupe_edges(raw)
}

function build_adjacency(
  count: number,
  edges: readonly _Edge[],
): number[][] {
  const adj: number[][] = Array.from({ length: count }, () => [])
  for (const edge of edges) {
    adj[edge.from]?.push(edge.to)
  }
  return adj
}

function classify_edge(
  u: number,
  v: number,
  adj: readonly (readonly number[])[],
  color: Uint8Array,
  acyclic: _Edge[],
): void {
  const state = color[v] ?? 0
  if (state === 1) {
    acyclic.push({ from: v, to: u })
    return
  }
  acyclic.push({ from: u, to: v })
  if (state === 0) dfs_classify(v, adj, color, acyclic)
}

function dfs_classify(
  u: number,
  adj: readonly (readonly number[])[],
  color: Uint8Array,
  acyclic: _Edge[],
): void {
  color[u] = 1
  for (const v of adj[u] ?? []) {
    classify_edge(u, v, adj, color, acyclic)
  }
  color[u] = 2
}

function break_cycles(count: number, edges: readonly _Edge[]): _Edge[] {
  const adj = build_adjacency(count, edges)
  const color = new Uint8Array(count)
  const raw: _Edge[] = []
  for (let u = 0; u < count; u += 1) {
    if (color[u] === 0) dfs_classify(u, adj, color, raw)
  }
  return dedupe_edges(raw)
}

function dedupe_edges(edges: readonly _Edge[]): _Edge[] {
  const seen = new Set<string>()
  const out: _Edge[] = []
  for (const edge of edges) {
    const key = `${edge.from}->${edge.to}`
    if (!seen.has(key)) {
      seen.add(key)
      out.push(edge)
    }
  }
  return out
}

function assign_ranks(count: number, edges: readonly _Edge[]): number[] {
  const adj = build_adjacency(count, edges)
  const indeg = new Int32Array(count)
  for (const edge of edges) {
    indeg[edge.to] = (indeg[edge.to] ?? 0) + 1
  }
  const queue: number[] = []
  for (let i = 0; i < count; i += 1) {
    if (indeg[i] === 0) queue.push(i)
  }
  return relax_ranks(count, adj, indeg, queue)
}

function relax_single_edge(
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

function relax_neighbors(
  u: number,
  adj: readonly (readonly number[])[],
  ranks: number[],
  indeg: Int32Array,
  queue: number[],
): void {
  const nextRank = (ranks[u] ?? 0) + 1
  for (const v of adj[u] ?? []) {
    relax_single_edge(v, nextRank, ranks, indeg, queue)
  }
}

function relax_ranks(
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
    if (u !== undefined) relax_neighbors(u, adj, ranks, indeg, queue)
  }
  return ranks
}

function group_into_layers(ranks: readonly number[]): number[][] {
  let maxRank = 0
  for (const r of ranks) maxRank = Math.max(maxRank, r)
  const layers: number[][] = Array.from({ length: maxRank + 1 }, () => [])
  for (let i = 0; i < ranks.length; i += 1) {
    layers[ranks[i] ?? 0]?.push(i)
  }
  return layers
}

function build_neighbor_sets(
  count: number,
  edges: readonly _Edge[],
): { preds: number[][]; succs: number[][] } {
  const preds: number[][] = Array.from({ length: count }, () => [])
  const succs: number[][] = Array.from({ length: count }, () => [])
  for (const edge of edges) {
    succs[edge.from]?.push(edge.to)
    preds[edge.to]?.push(edge.from)
  }
  return { preds, succs }
}

function position_index(layer: readonly number[]): Map<number, number> {
  const map = new Map<number, number>()
  for (let i = 0; i < layer.length; i += 1) {
    const id = layer[i]
    if (id !== undefined) map.set(id, i)
  }
  return map
}

function node_barycenter(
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

function reorder_layer(
  layer: number[],
  refLayer: readonly number[],
  neighborsByNode: readonly (readonly number[])[],
): void {
  const refPos = position_index(refLayer)
  const scored = layer.map((nodeIdx, pos) => ({
    nodeIdx,
    score: node_barycenter(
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

function sweep_forward(
  layers: number[][],
  preds: readonly (readonly number[])[],
): void {
  for (let r = 1; r < layers.length; r += 1) {
    const curr = layers[r]
    const prev = layers[r - 1]
    if (curr && prev) reorder_layer(curr, prev, preds)
  }
}

function sweep_backward(
  layers: number[][],
  succs: readonly (readonly number[])[],
): void {
  for (let r = layers.length - 2; r >= 0; r -= 1) {
    const curr = layers[r]
    const next = layers[r + 1]
    if (curr && next) reorder_layer(curr, next, succs)
  }
}

function reduce_crossings(
  layers: number[][],
  count: number,
  edges: readonly _Edge[],
): void {
  if (layers.length <= 1) return
  const { preds, succs } = build_neighbor_sets(count, edges)
  for (let sweep = 0; sweep < MAX_SWEEPS; sweep += 1) {
    if (sweep % 2 === 0) sweep_forward(layers, preds)
    else sweep_backward(layers, succs)
  }
}

interface _LayerMetric {
  readonly main: number
  readonly cross: number
}

function node_main_cross(
  m: MeasuredNode,
  horiz: boolean,
): { main: number; cross: number } {
  return horiz ? { main: m.w, cross: m.h } : { main: m.h, cross: m.w }
}

function measure_layer(
  layer: readonly number[],
  measured: readonly MeasuredNode[],
  horiz: boolean,
  siblingGap: number,
): _LayerMetric {
  let maxMain = 0
  let sumCross = 0
  for (const idx of layer) {
    const m = measured[idx]
    if (!m) continue
    const dims = node_main_cross(m, horiz)
    maxMain = Math.max(maxMain, dims.main)
    sumCross += dims.cross
  }
  const cross = sumCross + siblingGap * Math.max(0, layer.length - 1)
  return { main: maxMain, cross }
}

function max_layer_id(ordered: readonly (readonly number[])[]): number {
  let maxId = 0
  for (const layer of ordered) {
    for (const id of layer) maxId = Math.max(maxId, id)
  }
  return maxId
}

function build_rank_map(ordered: readonly (readonly number[])[]): number[] {
  const rankOf = Array.from({ length: max_layer_id(ordered) + 1 }, () => 0)
  for (let r = 0; r < ordered.length; r += 1) {
    for (const id of ordered[r] ?? []) rankOf[id] = r
  }
  return rankOf
}

function mark_skip_range(skips: number[], lo: number, hi: number): void {
  for (let r = lo + 1; r < hi; r += 1) {
    skips[r] = (skips[r] ?? 0) + 1
  }
}

function count_skip_channels(
  ordered: readonly (readonly number[])[],
  edges: readonly _Edge[],
): number[] {
  const rankOf = build_rank_map(ordered)
  const skips = Array.from({ length: ordered.length }, () => 0)
  for (const edge of edges) {
    const rA = rankOf[edge.from] ?? 0
    const rB = rankOf[edge.to] ?? 0
    mark_skip_range(skips, Math.min(rA, rB), Math.max(rA, rB))
  }
  return skips
}

function widen_gaps_for_skips(
  layerGaps: number[],
  skipCounts: readonly number[],
): number[] {
  return layerGaps.map((g, i) => {
    const hasSkip = (skipCounts[i] ?? 0) > 0 || (skipCounts[i + 1] ?? 0) > 0
    return hasSkip ? Math.max(g, SKIP_RANK_MIN_GAP) : g
  })
}

function link_visual_pair(
  earlier: number,
  later: number,
  prevNb: number[][],
  nextNb: number[][],
): void {
  nextNb[earlier]?.push(later)
  prevNb[later]?.push(earlier)
}

function add_visual_edge(
  edge: _Edge,
  rankOf: readonly number[],
  prevNb: number[][],
  nextNb: number[][],
): void {
  const rU = rankOf[edge.from] ?? 0
  const rV = rankOf[edge.to] ?? 0
  if (rU < rV) link_visual_pair(edge.from, edge.to, prevNb, nextNb)
  else if (rV < rU) link_visual_pair(edge.to, edge.from, prevNb, nextNb)
}

function build_visual_neighbors(
  count: number,
  ordered: readonly (readonly number[])[],
  edges: readonly _Edge[],
): { prevNb: number[][]; nextNb: number[][] } {
  const rankOf = build_rank_map(ordered)
  const prevNb: number[][] = Array.from({ length: count }, () => [])
  const nextNb: number[][] = Array.from({ length: count }, () => [])
  for (const edge of edges) {
    add_visual_edge(edge, rankOf, prevNb, nextNb)
  }
  return { prevNb, nextNb }
}

function cross_size_of(
  idx: number,
  measured: readonly MeasuredNode[],
  horiz: boolean,
): number {
  const m = measured[idx]
  if (!m) return 0
  return horiz ? m.h : m.w
}

function init_cross_positions(
  ordered: readonly (readonly number[])[],
  metrics: readonly _LayerMetric[],
  maxCross: number,
  siblingGap: number,
  measured: readonly MeasuredNode[],
  horiz: boolean,
): number[] {
  const pos = Array.from({ length: measured.length }, () => 0)
  for (let r = 0; r < ordered.length; r += 1) {
    const layer = ordered[r]
    const metric = metrics[r]
    if (!layer || !metric) continue
    let cursor = (maxCross - metric.cross) / 2
    for (const idx of layer) {
      pos[idx] = cursor
      cursor += cross_size_of(idx, measured, horiz) + siblingGap
    }
  }
  return pos
}

function median_value(values: number[]): number {
  values.sort((a, b) => a - b)
  const mid = Math.floor(values.length / 2)
  if (values.length % 2 === 1) return values[mid] ?? 0
  return ((values[mid - 1] ?? 0) + (values[mid] ?? 0)) / 2
}

function desired_cross_start(
  idx: number,
  neighbors: readonly number[],
  pos: readonly number[],
  measured: readonly MeasuredNode[],
  horiz: boolean,
): number | undefined {
  if (neighbors.length === 0) return undefined
  const centers: number[] = []
  for (const nb of neighbors) {
    centers.push((pos[nb] ?? 0) + cross_size_of(nb, measured, horiz) / 2)
  }
  return median_value(centers) - cross_size_of(idx, measured, horiz) / 2
}

function compact_forward(
  targets: readonly number[],
  sizes: readonly number[],
  gap: number,
): number[] {
  const out = [...targets]
  for (let i = 1; i < out.length; i += 1) {
    const minPos = (out[i - 1] ?? 0) + (sizes[i - 1] ?? 0) + gap
    out[i] = Math.max(out[i] ?? 0, minPos)
  }
  return out
}

function compact_backward(
  targets: readonly number[],
  sizes: readonly number[],
  gap: number,
): number[] {
  const out = [...targets]
  for (let i = out.length - 2; i >= 0; i -= 1) {
    const maxPos = (out[i + 1] ?? 0) - (sizes[i] ?? 0) - gap
    out[i] = Math.min(out[i] ?? 0, maxPos)
  }
  return out
}

function apply_averaged_positions(
  layer: readonly number[],
  fwd: readonly number[],
  bwd: readonly number[],
  pos: number[],
): void {
  for (let i = 0; i < layer.length; i += 1) {
    const idx = layer[i]
    if (idx !== undefined) {
      pos[idx] = ((fwd[i] ?? 0) + (bwd[i] ?? 0)) / 2
    }
  }
}

function align_single_layer(
  layer: readonly number[],
  nbByNode: readonly (readonly number[])[],
  pos: number[],
  measured: readonly MeasuredNode[],
  horiz: boolean,
  gap: number,
): void {
  if (layer.length === 0) return
  const targets = layer.map(
    (idx) =>
      desired_cross_start(idx, nbByNode[idx] ?? [], pos, measured, horiz) ??
      pos[idx] ??
      0,
  )
  const sizes = layer.map((idx) => cross_size_of(idx, measured, horiz))
  const fwd = compact_forward(targets, sizes, gap)
  const bwd = compact_backward(targets, sizes, gap)
  apply_averaged_positions(layer, fwd, bwd, pos)
}

function sweep_align_forward(
  ordered: readonly (readonly number[])[],
  prevNb: readonly (readonly number[])[],
  pos: number[],
  measured: readonly MeasuredNode[],
  horiz: boolean,
  gap: number,
): void {
  for (let r = 1; r < ordered.length; r += 1) {
    align_single_layer(ordered[r] ?? [], prevNb, pos, measured, horiz, gap)
  }
}

function sweep_align_backward(
  ordered: readonly (readonly number[])[],
  nextNb: readonly (readonly number[])[],
  pos: number[],
  measured: readonly MeasuredNode[],
  horiz: boolean,
  gap: number,
): void {
  for (let r = ordered.length - 2; r >= 0; r -= 1) {
    align_single_layer(ordered[r] ?? [], nextNb, pos, measured, horiz, gap)
  }
}

function run_alignment_pass(
  ordered: readonly (readonly number[])[],
  prevNb: readonly (readonly number[])[],
  nextNb: readonly (readonly number[])[],
  pos: number[],
  measured: readonly MeasuredNode[],
  horiz: boolean,
  siblingGap: number,
  forward: boolean,
): void {
  if (forward) {
    sweep_align_forward(ordered, prevNb, pos, measured, horiz, siblingGap)
    return
  }
  sweep_align_backward(ordered, nextNb, pos, measured, horiz, siblingGap)
}

function min_position(pos: readonly number[]): number {
  let minVal = Infinity
  for (const v of pos) minVal = Math.min(minVal, v)
  return Number.isFinite(minVal) ? minVal : 0
}

function normalize_cross_positions(
  pos: number[],
  measured: readonly MeasuredNode[],
  horiz: boolean,
  hasSkip: boolean,
): number {
  const shift = min_position(pos)
  const pad = hasSkip ? SKIP_CHANNEL_PAD : 0
  let maxEnd = 0
  for (let i = 0; i < pos.length; i += 1) {
    const next = (pos[i] ?? 0) - shift + pad
    pos[i] = next
    maxEnd = Math.max(maxEnd, next + cross_size_of(i, measured, horiz))
  }
  return maxEnd + pad
}

function compute_aligned_cross(
  ordered: readonly (readonly number[])[],
  metrics: readonly _LayerMetric[],
  edges: readonly _Edge[],
  measured: readonly MeasuredNode[],
  horiz: boolean,
  siblingGap: number,
  skipCounts: readonly number[],
): { crossPos: number[]; totalCross: number } {
  let maxCross = 0
  for (const m of metrics) maxCross = Math.max(maxCross, m.cross)
  const pos = init_cross_positions(
    ordered,
    metrics,
    maxCross,
    siblingGap,
    measured,
    horiz,
  )
  const { prevNb, nextNb } = build_visual_neighbors(
    measured.length,
    ordered,
    edges,
  )
  for (let pass = 0; pass < ALIGN_SWEEPS; pass += 1) {
    run_alignment_pass(
      ordered,
      prevNb,
      nextNb,
      pos,
      measured,
      horiz,
      siblingGap,
      pass % 2 === 0,
    )
  }
  const hasSkip = skipCounts.some((c) => c > 0)
  const totalCross = normalize_cross_positions(
    pos,
    measured,
    horiz,
    hasSkip,
  )
  return { crossPos: pos, totalCross }
}

function build_layer_child(
  m: MeasuredNode,
  mainOffset: number,
  layerMain: number,
  crossPos: number,
  horiz: boolean,
): MeasuredChild {
  const { main } = node_main_cross(m, horiz)
  const mainPos = mainOffset + (layerMain - main) / 2
  return {
    node: m.node,
    x: horiz ? mainPos : crossPos,
    y: horiz ? crossPos : mainPos,
    measured: m,
  }
}

function place_single_layer(
  layer: readonly number[],
  metric: _LayerMetric,
  mainOffset: number,
  crossPos: readonly number[],
  horiz: boolean,
  measured: readonly MeasuredNode[],
): MeasuredChild[] {
  const out: MeasuredChild[] = []
  for (const idx of layer) {
    const m = measured[idx]
    if (!m) continue
    out.push(
      build_layer_child(
        m,
        mainOffset,
        metric.main,
        crossPos[idx] ?? 0,
        horiz,
      ),
    )
  }
  return out
}

function order_layers_for_dir(
  layers: number[][],
  dir: AutoDir,
): number[][] {
  return dir === 'rl' || dir === 'bt' ? [...layers].reverse() : layers
}

function gap_between_layers(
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

function compute_layer_gaps(
  ordered: readonly (readonly number[])[],
  baseGap: number,
  pairGaps: ReadonlyMap<string, number>,
): number[] {
  const gaps: number[] = []
  for (let i = 0; i < ordered.length - 1; i += 1) {
    const curr = ordered[i]
    const next = ordered[i + 1]
    if (curr && next) {
      gaps.push(gap_between_layers(curr, next, baseGap, pairGaps))
    }
  }
  return harmonizeSiblingGaps(gaps, baseGap)
}

function place_ordered_layers(
  ordered: readonly (readonly number[])[],
  metrics: readonly _LayerMetric[],
  crossPos: readonly number[],
  horiz: boolean,
  layerGaps: readonly number[],
  measured: readonly MeasuredNode[],
): { totalMain: number; children: MeasuredChild[] } {
  const children: MeasuredChild[] = []
  let mainCursor = 0
  for (let i = 0; i < ordered.length; i += 1) {
    const layer = ordered[i]
    const metric = metrics[i]
    if (!layer || !metric) continue
    children.push(
      ...place_single_layer(
        layer,
        metric,
        mainCursor,
        crossPos,
        horiz,
        measured,
      ),
    )
    mainCursor += metric.main + (layerGaps[i] ?? 0)
  }
  return { totalMain: mainCursor, children }
}

function compute_layer_layout(
  layers: number[][],
  edges: readonly _Edge[],
  measured: readonly MeasuredNode[],
  dir: AutoDir,
  gap: number,
  pairGaps: ReadonlyMap<string, number>,
): { w: number; h: number; children: MeasuredChild[] } {
  const horiz = dir === 'lr' || dir === 'rl'
  const ordered = order_layers_for_dir(layers, dir)
  const skipCounts = count_skip_channels(ordered, edges)
  const layerGaps = widen_gaps_for_skips(
    compute_layer_gaps(ordered, gap, pairGaps),
    skipCounts,
  )
  const siblingGap = Math.max(1, gap)
  const metrics = ordered.map((layer) =>
    measure_layer(layer, measured, horiz, siblingGap),
  )
  const { crossPos, totalCross } = compute_aligned_cross(
    ordered,
    metrics,
    edges,
    measured,
    horiz,
    siblingGap,
    skipCounts,
  )
  const { totalMain, children } = place_ordered_layers(
    ordered,
    metrics,
    crossPos,
    horiz,
    layerGaps,
    measured,
  )
  return {
    w: horiz ? totalMain : totalCross,
    h: horiz ? totalCross : totalMain,
    children,
  }
}

function auto_final_size(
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
 * layering, barycenter crossing reduction, iterative neighbor coordinate
 * alignment, and multi-rank skip-edge channel reservation.
 */
export function measureAuto(
  node: ResolvedContainerNode,
  ctx: MeasureContext,
): MeasuredNode {
  const measured = node.children.map((child) => ctx.measure(child, false))
  if (measured.length === 0) {
    return { node, w: 0, h: 0, children: [] }
  }
  const induced = extract_induced_edges(node.children, ctx.wires)
  const acyclic = break_cycles(measured.length, induced)
  const layers = group_into_layers(assign_ranks(measured.length, acyclic))
  reduce_crossings(layers, measured.length, acyclic)
  const dir = node.dir ?? 'lr'
  const horiz = dir === 'lr' || dir === 'rl'
  const pairGaps = buildLabeledPairGaps(
    node.children,
    ctx.wires,
    horiz,
    ctx.portLabels,
  )
  const placed = compute_layer_layout(
    layers,
    acyclic,
    measured,
    dir,
    node.gap ?? DEFAULT_GAP,
    pairGaps,
  )
  const { w, h } = auto_final_size(node.size, placed.w, placed.h)
  return { node, w, h, children: placed.children }
}
