/**
 * Manual coordinate container layout with explicit `at=[x,y]`, topological
 * relative anchor resolution (`rightOf`, `leftOf`, `above`, `below`,
 * `between`, `align`, `gap`), and `BP3004` sibling overlap detection.
 */

import type {
  Align,
  Diagnostic,
  Rect,
  RelativeAnchor,
  ResolvedContainerNode,
  ResolvedNode,
} from '#src/ir/index.ts'
import { optional, rectsOverlap } from '#src/route/index.ts'

import type {
  MeasureContext,
  MeasuredChild,
  MeasuredNode,
} from './types.ts'
import { buildLabeledPairGaps, pairGapBetween } from './wire-gap.ts'

const DEFAULT_GAP = 2

interface PlacedBox {
  readonly index: number
  readonly measured: MeasuredNode
  readonly x: number
  readonly y: number
}

function buildSiblingLookup(
  children: readonly ResolvedNode[],
): Map<string, number> {
  const map = new Map<string, number>()
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i]
    if (!child) continue
    map.set(child.scopedId, i)
    if (child.shortId && !map.has(child.shortId)) {
      map.set(child.shortId, i)
    }
  }
  return map
}

function anchorTargets(anchor: RelativeAnchor | undefined): string[] {
  if (!anchor) return []
  const single = [
    anchor.rightOf,
    anchor.leftOf,
    anchor.above,
    anchor.below,
  ].filter((id): id is string => Boolean(id))
  return anchor.between ? [...single, ...anchor.between] : single
}

function resolveAnchorDeps(
  children: readonly ResolvedNode[],
  lookup: ReadonlyMap<string, number>,
): number[][] {
  return children.map((child, idx) => {
    const deps: number[] = []
    for (const target of anchorTargets(child.anchor)) {
      const refIdx = lookup.get(target)
      if (refIdx !== undefined && refIdx !== idx) deps.push(refIdx)
    }
    return deps
  })
}

function visitOrder(
  index: number,
  deps: readonly (readonly number[])[],
  state: Uint8Array,
  order: number[],
): void {
  if (state[index] !== 0) return
  state[index] = 1
  for (const dep of deps[index] ?? []) {
    if (state[dep] === 0) visitOrder(dep, deps, state, order)
  }
  state[index] = 2
  order.push(index)
}

function topoSortChildren(
  children: readonly ResolvedNode[],
  lookup: ReadonlyMap<string, number>,
): number[] {
  const deps = resolveAnchorDeps(children, lookup)
  const state = new Uint8Array(children.length)
  const order: number[] = []
  for (let i = 0; i < children.length; i += 1) {
    visitOrder(i, deps, state, order)
  }
  return order
}

function alignSpan(
  refPos: number,
  refSize: number,
  itemSize: number,
  align: Align,
): number {
  if (align === 'start') return refPos
  if (align === 'end') return refPos + refSize - itemSize
  return refPos + (refSize - itemSize) / 2
}

function getRefBox(
  target: string | undefined,
  lookup: ReadonlyMap<string, number>,
  placed: ReadonlyMap<number, PlacedBox>,
): PlacedBox | undefined {
  if (!target) return undefined
  const idx = lookup.get(target)
  return idx === undefined ? undefined : placed.get(idx)
}

function betweenPosition(
  a: PlacedBox,
  b: PlacedBox,
  w: number,
  h: number,
): { x: number; y: number } {
  const cx = (a.x + a.measured.w / 2 + b.x + b.measured.w / 2) / 2
  const cy = (a.y + a.measured.h / 2 + b.y + b.measured.h / 2) / 2
  return { x: cx - w / 2, y: cy - h / 2 }
}

interface AnchorGaps {
  readonly horiz: ReadonlyMap<string, number>
  readonly vert: ReadonlyMap<string, number>
}

function applyHorizontalAnchor(
  index: number,
  anchor: RelativeAnchor,
  w: number,
  h: number,
  gap: number,
  align: Align,
  lookup: ReadonlyMap<string, number>,
  placed: ReadonlyMap<number, PlacedBox>,
  horizGaps: ReadonlyMap<string, number>,
): { x?: number; y?: number } {
  const rightRef = getRefBox(anchor.rightOf, lookup, placed)
  if (rightRef) {
    const eff = pairGapBetween(index, rightRef.index, gap, horizGaps)
    return {
      x: rightRef.x + rightRef.measured.w + eff,
      y: alignSpan(rightRef.y, rightRef.measured.h, h, align),
    }
  }
  const leftRef = getRefBox(anchor.leftOf, lookup, placed)
  if (leftRef) {
    const eff = pairGapBetween(index, leftRef.index, gap, horizGaps)
    return {
      x: leftRef.x - eff - w,
      y: alignSpan(leftRef.y, leftRef.measured.h, h, align),
    }
  }
  return {}
}

function applyVerticalAnchor(
  index: number,
  anchor: RelativeAnchor,
  w: number,
  h: number,
  gap: number,
  align: Align,
  lookup: ReadonlyMap<string, number>,
  placed: ReadonlyMap<number, PlacedBox>,
  vertGaps: ReadonlyMap<string, number>,
): { x?: number; y?: number } {
  const belowRef = getRefBox(anchor.below, lookup, placed)
  if (belowRef) {
    const eff = pairGapBetween(index, belowRef.index, gap, vertGaps)
    return {
      x: alignSpan(belowRef.x, belowRef.measured.w, w, align),
      y: belowRef.y + belowRef.measured.h + eff,
    }
  }
  const aboveRef = getRefBox(anchor.above, lookup, placed)
  if (aboveRef) {
    const eff = pairGapBetween(index, aboveRef.index, gap, vertGaps)
    return {
      x: alignSpan(aboveRef.x, aboveRef.measured.w, w, align),
      y: aboveRef.y - eff - h,
    }
  }
  return {}
}

function applyBetweenAnchor(
  anchor: RelativeAnchor,
  w: number,
  h: number,
  lookup: ReadonlyMap<string, number>,
  placed: ReadonlyMap<number, PlacedBox>,
): { x?: number; y?: number } {
  if (!anchor.between) return {}
  const a = getRefBox(anchor.between[0], lookup, placed)
  const b = getRefBox(anchor.between[1], lookup, placed)
  return a && b ? betweenPosition(a, b, w, h) : {}
}

function firstDefined(values: readonly (number | undefined)[]): number {
  for (const val of values) {
    if (val !== undefined) return val
  }
  return 0
}

function resolveAnchorPosition(
  index: number,
  anchor: RelativeAnchor,
  measured: MeasuredNode,
  defaultGap: number,
  lookup: ReadonlyMap<string, number>,
  placed: ReadonlyMap<number, PlacedBox>,
  gaps: AnchorGaps,
): { x: number; y: number } {
  const gap = anchor.gap ?? defaultGap
  const align = anchor.align ?? 'center'
  const bet = applyBetweenAnchor(
    anchor,
    measured.w,
    measured.h,
    lookup,
    placed,
  )
  const hor = applyHorizontalAnchor(
    index,
    anchor,
    measured.w,
    measured.h,
    gap,
    align,
    lookup,
    placed,
    gaps.horiz,
  )
  const ver = applyVerticalAnchor(
    index,
    anchor,
    measured.w,
    measured.h,
    gap,
    align,
    lookup,
    placed,
    gaps.vert,
  )
  return {
    x: firstDefined([hor.x, bet.x, ver.x]),
    y: firstDefined([ver.y, bet.y, hor.y]),
  }
}

function computeChildPosition(
  index: number,
  node: ResolvedNode,
  measured: MeasuredNode,
  defaultGap: number,
  lookup: ReadonlyMap<string, number>,
  placed: ReadonlyMap<number, PlacedBox>,
  gaps: AnchorGaps,
): { x: number; y: number } {
  if (node.at) return { x: node.at[0], y: node.at[1] }
  if (node.anchor) {
    return resolveAnchorPosition(
      index,
      node.anchor,
      measured,
      defaultGap,
      lookup,
      placed,
      gaps,
    )
  }
  return { x: 0, y: 0 }
}

function isGroupContainer(node: ResolvedNode): boolean {
  return node.nodeType === 'container' && node.layout === 'group'
}

function nudgedRect(box: PlacedBox): Rect {
  const dx = box.measured.node.nudge?.[0] ?? 0
  const dy = box.measured.node.nudge?.[1] ?? 0
  return {
    x: box.x + dx,
    y: box.y + dy,
    w: box.measured.w,
    h: box.measured.h,
  }
}

function checkPairOverlap(
  a: PlacedBox,
  b: PlacedBox,
  diagnostics: Diagnostic[],
): void {
  const nodeA = a.measured.node
  const nodeB = b.measured.node
  if (isGroupContainer(nodeA) || isGroupContainer(nodeB)) return
  if (!rectsOverlap(nudgedRect(a), nudgedRect(b), 0.01)) return
  diagnostics.push({
    code: 'BP3004',
    severity: 'warning',
    message: `manual sibling nodes '${nodeA.scopedId}' and '${nodeB.scopedId}' overlap`,
    hint: 'adjust explicit `at` coordinates, `gap`, or relative anchors',
    ...optional('span', nodeB.span ?? nodeA.span),
  })
}

function detectManualOverlaps(
  boxes: readonly PlacedBox[],
  diagnostics: Diagnostic[],
): void {
  for (let i = 0; i < boxes.length; i += 1) {
    const a = boxes[i]
    if (!a) continue
    for (let j = i + 1; j < boxes.length; j += 1) {
      const b = boxes[j]
      if (b) checkPairOverlap(a, b, diagnostics)
    }
  }
}

function computeBounds(boxes: readonly PlacedBox[]): {
  minX: number
  minY: number
  maxX: number
  maxY: number
} {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const box of boxes) {
    minX = Math.min(minX, box.x)
    minY = Math.min(minY, box.y)
    maxX = Math.max(maxX, box.x + box.measured.w)
    maxY = Math.max(maxY, box.y + box.measured.h)
  }
  return { minX, minY, maxX, maxY }
}

function normalizeOrigin(minVal: number, isRoot: boolean): number {
  return isRoot && minVal >= 0 ? 0 : minVal
}

function placeManualOrder(
  measured: readonly MeasuredNode[],
  order: readonly number[],
  defaultGap: number,
  lookup: ReadonlyMap<string, number>,
  gaps: AnchorGaps,
): PlacedBox[] {
  const placed = new Map<number, PlacedBox>()
  for (const idx of order) {
    const m = measured[idx]
    if (!m) continue
    const pos = computeChildPosition(
      idx,
      m.node,
      m,
      defaultGap,
      lookup,
      placed,
      gaps,
    )
    placed.set(idx, { index: idx, measured: m, x: pos.x, y: pos.y })
  }
  return measured
    .map((_, idx) => placed.get(idx))
    .filter((box): box is PlacedBox => box !== undefined)
}

function finalizeManualNode(
  node: ResolvedContainerNode,
  boxes: readonly PlacedBox[],
  isRoot: boolean,
): MeasuredNode {
  const bounds = computeBounds(boxes)
  const originX = normalizeOrigin(bounds.minX, isRoot)
  const originY = normalizeOrigin(bounds.minY, isRoot)
  const children: MeasuredChild[] = boxes.map((box) => ({
    node: box.measured.node,
    x: box.x - originX,
    y: box.y - originY,
    measured: box.measured,
  }))
  const naturalW = bounds.maxX - originX
  const naturalH = bounds.maxY - originY
  return {
    node,
    w: node.size ? Math.max(node.size[0], naturalW) : naturalW,
    h: node.size ? Math.max(node.size[1], naturalH) : naturalH,
    children,
  }
}

/**
 * Measures a `manual` container, resolving explicit `at` positions and
 * topological relative anchors, normalizing local coordinates when nested,
 * and emitting `BP3004` warnings when non-group siblings overlap.
 */
export function measureManual(
  node: ResolvedContainerNode,
  ctx: MeasureContext,
  isRoot = false,
): MeasuredNode {
  const measured = node.children.map((child) => ctx.measure(child, false))
  if (measured.length === 0) {
    return { node, w: 0, h: 0, children: [] }
  }
  const lookup = buildSiblingLookup(node.children)
  const order = topoSortChildren(node.children, lookup)
  const gaps: AnchorGaps = {
    horiz: buildLabeledPairGaps(node.children, ctx.wires, true),
    vert: buildLabeledPairGaps(node.children, ctx.wires, false),
  }
  const boxes = placeManualOrder(
    measured,
    order,
    node.gap ?? DEFAULT_GAP,
    lookup,
    gaps,
  )
  detectManualOverlaps(boxes, ctx.diagnostics)
  return finalizeManualNode(node, boxes, isRoot)
}
