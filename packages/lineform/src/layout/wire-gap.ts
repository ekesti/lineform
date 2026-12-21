/**
 * Shared helpers for computing labeled-wire breathing room between adjacent
 * sibling subtrees across `row`, `col`, `auto`, and `manual` layouts.
 */

import type { ResolvedNode, ResolvedWire } from '#src/ir'
import { UNIT, wirePillWidthPx } from '#src/route'

const VERTICAL_LABEL_GAP = 2.8
const VERTICAL_GROUP_LABEL_GAP = 3.2
const LABEL_SIDE_SLACK_PX = 50
const MULTI_WIRE_LABEL_SLACK_PX = 64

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

function record_wire_stat(
  wire: ResolvedWire,
  owners: ReadonlyMap<string, number>,
  hasGroup: readonly boolean[],
  stats: Map<string, _PairGapStat>,
): void {
  if (!wire.label) return
  const pair = resolve_sibling_pair(wire, owners)
  if (!pair) return
  const [u, v] = pair
  const key = pair_key(u, v)
  stats.set(
    key,
    merge_pair_stat(
      stats.get(key),
      wirePillWidthPx(wire.label),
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
 * of those two siblings.
 */
export function buildLabeledPairGaps(
  children: readonly ResolvedNode[],
  wires: readonly ResolvedWire[],
  horizontal: boolean,
): Map<string, number> {
  const owners = buildSiblingOwnerMap(children)
  const hasGroup = build_group_flags(children)
  const stats = new Map<string, _PairGapStat>()
  for (const wire of wires) {
    record_wire_stat(wire, owners, hasGroup, stats)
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
