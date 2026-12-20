/**
 * Shared helpers for computing labeled-wire breathing room between adjacent
 * sibling subtrees across `row`, `col`, `auto`, and `manual` layouts.
 */

import type { ResolvedNode, ResolvedWire } from '#src/ir/index.ts'
import { UNIT } from '#src/route/index.ts'

const VERTICAL_LABEL_GAP = 2.5
const LABEL_SIDE_SLACK_PX = 34

/**
 * Estimates the rendered pixel width of a wire label pill, matching the SVG
 * renderer (`Math.max(24, label.length * 6.5 + 12)`).
 */
export function wirePillWidthPx(label: string): number {
  return Math.max(24, label.length * 6.5 + 12)
}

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

function collectNodeIds(node: ResolvedNode, out: Set<string>): void {
  out.add(node.scopedId)
  for (const child of node.children) {
    collectNodeIds(child, out)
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
    collectNodeIds(child, ids)
    for (const id of ids) owners.set(id, i)
  }
  return owners
}

function pairKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`
}

function resolveWirePair(
  wire: ResolvedWire,
  owners: ReadonlyMap<string, number>,
): string | undefined {
  const u = owners.get(wire.from.nodeId)
  const v = owners.get(wire.to.nodeId)
  if (u === undefined || v === undefined || u === v) return undefined
  return pairKey(u, v)
}

function recordWireGap(
  wire: ResolvedWire,
  owners: ReadonlyMap<string, number>,
  horizontal: boolean,
  gaps: Map<string, number>,
): void {
  if (!wire.label) return
  const key = resolveWirePair(wire, owners)
  if (!key) return
  const needed = requiredLabelGap(wire.label, horizontal)
  gaps.set(key, Math.max(gaps.get(key) ?? 0, needed))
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
  const gaps = new Map<string, number>()
  for (const wire of wires) {
    recordWireGap(wire, owners, horizontal, gaps)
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
  const extra = pairGaps.get(pairKey(a, b))
  return extra === undefined ? baseGap : Math.max(baseGap, extra)
}
