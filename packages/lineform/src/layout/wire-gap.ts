/**
 * Shared helpers for computing labeled-wire breathing room between adjacent
 * sibling subtrees across `row`, `col`, `auto`, and `manual` layouts.
 */

import type { ResolvedNode, ResolvedPortSpec, ResolvedWire } from '#src/ir'
import { UNIT, estimateTextWidthPx, wirePillWidthPx } from '#src/route'

const VERTICAL_LABEL_GAP = 2.8
const VERTICAL_GROUP_LABEL_GAP = 3.2
const LABEL_SIDE_SLACK_PX = 50
const MULTI_WIRE_LABEL_SLACK_PX = 64
const HARMONIZE_MAX_GAP = 8
const MAX_AUTO_PORT_LABEL_LEN = 14

export { wirePillWidthPx }

/**
 * Computes the minimum grid-unit gap needed for a labeled wire pill plus
 * crisp arrowheads on both sides.
 */
export function requiredLabelGap(
  label: string,
  horizontal: boolean,
): number {
  if (!horizontal) return VERTICAL_LABEL_GAP
  return Math.ceil((wirePillWidthPx(label) + LABEL_SIDE_SLACK_PX) / UNIT)
}

function collect_node_ids(node: ResolvedNode, out: Set<string>): void {
  out.add(node.scopedId)
  for (const child of node.children) {
    collect_node_ids(child, out)
  }
}

/**
 * Builds a lookup mapping every descendant `scopedId` to its owning direct
 * sibling index in `children`.
 */
export function buildSiblingOwnerMap(
  children: readonly ResolvedNode[],
): Map<string, number> {
  const owners = new Map<string, number>()
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i]
    if (!child) continue
    const ids = new Set<string>()
    collect_node_ids(child, ids)
    for (const id of ids) owners.set(id, i)
  }
  return owners
}

function pair_key(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`
}

interface _PairGapStat {
  readonly maxWidth: number
  readonly count: number
  readonly involvesGroup: boolean
}

function subtree_has_group(node: ResolvedNode): boolean {
  if (node.nodeType === 'container' && node.layout === 'group') return true
  return node.children.some(subtree_has_group)
}

function build_group_flags(children: readonly ResolvedNode[]): boolean[] {
  return children.map(subtree_has_group)
}

function pair_involves_group(
  u: number,
  v: number,
  hasGroup: readonly boolean[],
): boolean {
  return Boolean(hasGroup[u] || hasGroup[v])
}

function resolve_sibling_pair(
  wire: ResolvedWire,
  owners: ReadonlyMap<string, number>,
): readonly [number, number] | undefined {
  const u = owners.get(wire.from.nodeId)
  const v = owners.get(wire.to.nodeId)
  if (u === undefined || v === undefined || u === v) return undefined
  return [u, v]
}

function merge_pair_stat(
  prev: _PairGapStat | undefined,
  width: number,
  involvesGroup: boolean,
): _PairGapStat {
  if (!prev) return { maxWidth: width, count: 1, involvesGroup }
  return {
    maxWidth: Math.max(prev.maxWidth, width),
    count: prev.count + 1,
    involvesGroup: prev.involvesGroup || involvesGroup,
  }
}

function index_nodes_by_id(
  nodes: readonly ResolvedNode[],
  out: Map<string, ResolvedNode>,
): void {
  for (const node of nodes) {
    out.set(node.scopedId, node)
    index_nodes_by_id(node.children, out)
  }
}

function port_shows_label(
  node: ResolvedNode,
  scenePortLabels: boolean | undefined,
): boolean {
  if (scenePortLabels === false || node.portLabels === false) return false
  return node.nodeType !== 'shape' || node.shape !== 'record'
}

function port_spec_label_width(spec: ResolvedPortSpec): number {
  const text =
    spec.label ??
    (spec.id.length > 0 && spec.id.length <= MAX_AUTO_PORT_LABEL_LEN
      ? spec.id
      : undefined)
  if (!text) return 0
  return Math.ceil(estimateTextWidthPx(text, 9, true) * 1.06) + 8
}

function endpoint_port_label_extra(
  nodeId: string,
  portId: string | undefined,
  nodeById: ReadonlyMap<string, ResolvedNode>,
  scenePortLabels: boolean | undefined,
): number {
  if (!portId) return 0
  const node = nodeById.get(nodeId)
  if (!node || !port_shows_label(node, scenePortLabels)) return 0
  const spec = node.ports.find((p) => p.id === portId)
  return spec ? port_spec_label_width(spec) : 0
}

function wire_port_label_extra(
  wire: ResolvedWire,
  nodeById: ReadonlyMap<string, ResolvedNode>,
  scenePortLabels: boolean | undefined,
): number {
  return (
    endpoint_port_label_extra(
      wire.from.nodeId,
      wire.from.portId,
      nodeById,
      scenePortLabels,
    ) +
    endpoint_port_label_extra(
      wire.to.nodeId,
      wire.to.portId,
      nodeById,
      scenePortLabels,
    )
  )
}

function record_wire_stat(
  wire: ResolvedWire,
  owners: ReadonlyMap<string, number>,
  hasGroup: readonly boolean[],
  nodeById: ReadonlyMap<string, ResolvedNode>,
  scenePortLabels: boolean | undefined,
  stats: Map<string, _PairGapStat>,
): void {
  if (!wire.label) return
  const pair = resolve_sibling_pair(wire, owners)
  if (!pair) return
  const [u, v] = pair
  const key = pair_key(u, v)
  const width =
    wirePillWidthPx(wire.label) +
    wire_port_label_extra(wire, nodeById, scenePortLabels)
  stats.set(
    key,
    merge_pair_stat(
      stats.get(key),
      width,
      pair_involves_group(u, v, hasGroup),
    ),
  )
}

function pair_stat_gap(stat: _PairGapStat, horizontal: boolean): number {
  if (!horizontal) {
    return stat.involvesGroup
      ? VERTICAL_GROUP_LABEL_GAP
      : VERTICAL_LABEL_GAP
  }
  const slack =
    stat.count >= 2 ? MULTI_WIRE_LABEL_SLACK_PX : LABEL_SIDE_SLACK_PX
  return Math.ceil((stat.maxWidth + slack) / UNIT)
}

/**
 * Computes a map from unordered sibling index pair (`min:max`) to the
 * minimum grid-unit gap required by any labeled wire connecting descendants
 * of those two siblings, including rendered port-pin label protrusion.
 */
export function buildLabeledPairGaps(
  children: readonly ResolvedNode[],
  wires: readonly ResolvedWire[],
  horizontal: boolean,
  portLabels?: boolean,
): Map<string, number> {
  const owners = buildSiblingOwnerMap(children)
  const hasGroup = build_group_flags(children)
  const nodeById = new Map<string, ResolvedNode>()
  index_nodes_by_id(children, nodeById)
  const stats = new Map<string, _PairGapStat>()
  for (const wire of wires) {
    record_wire_stat(wire, owners, hasGroup, nodeById, portLabels, stats)
  }
  const gaps = new Map<string, number>()
  for (const [key, stat] of stats) {
    gaps.set(key, pair_stat_gap(stat, horizontal))
  }
  return gaps
}

/**
 * Returns the effective gap between sibling indices `a` and `b`, expanding
 * `baseGap` whenever a labeled wire connects them.
 */
export function pairGapBetween(
  a: number,
  b: number,
  baseGap: number,
  pairGaps: ReadonlyMap<string, number>,
): number {
  const extra = pairGaps.get(pair_key(a, b))
  return extra === undefined ? baseGap : Math.max(baseGap, extra)
}

/**
 * Harmonizes sibling corridor gaps along a single `row`, `col`, or `auto`
 * line so adjacent corridors stay visually balanced and consistent when
 * labeled wires expand one or more sibling gaps.
 */
export function harmonizeSiblingGaps(
  gaps: readonly number[],
  baseGap: number,
): number[] {
  if (gaps.length <= 1) return [...gaps]
  let maxGap = baseGap
  for (const g of gaps) maxGap = Math.max(maxGap, g)
  if (maxGap <= baseGap) return [...gaps]
  const floor = Math.min(maxGap, Math.max(baseGap, HARMONIZE_MAX_GAP))
  return gaps.map((g) => Math.max(g, floor))
}
