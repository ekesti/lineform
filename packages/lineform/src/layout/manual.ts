/**
 * Manual coordinate container layout with explicit `at=[x,y]`, topological
 * relative anchor resolution (`rightOf`, `leftOf`, `above`, `below`,
 * `between`, `align`, `gap`), and `LF3004` sibling overlap detection.
 */

import type {
  Align,
  Diagnostic,
  Rect,
  RelativeAnchor,
  ResolvedContainerNode,
  ResolvedNode,
  ResolvedShapeNode,
} from '#src/ir'
import {
  UNIT,
  axisRailGeometry,
  distance,
  optional,
  rectsOverlap,
  resolveAxisKeyAlong,
} from '#src/route'

import { resolveAxisLocalAnchor } from './axis'
import { snapHalf } from './measure'
import type { MeasureContext, MeasuredChild, MeasuredNode } from './types'
import { buildLabeledPairGaps, pairGapBetween } from './wire-gap'

const DEFAULT_GAP = 2
const AXIS_CARD_GAP = 1.5
const MAX_AUTO_AXIS_LEN = 46

interface _PlacedBox {
  readonly index: number
  readonly measured: MeasuredNode
  x: number
  y: number
}

function build_sibling_lookup(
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

function anchor_targets(anchor: RelativeAnchor | undefined): string[] {
  if (!anchor) return []
  const single = [
    anchor.rightOf,
    anchor.leftOf,
    anchor.above,
    anchor.below,
  ].filter((id): id is string => Boolean(id))
  return anchor.between ? [...single, ...anchor.between] : single
}

interface _AnchorRefRect {
  readonly index: number
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

function split_anchor_target(target: string): {
  readonly baseId: string
  readonly key?: string
} {
  const idx = target.indexOf('#')
  if (idx === -1) return { baseId: target }
  return { baseId: target.slice(0, idx), key: target.slice(idx + 1) }
}

function resolve_anchor_deps(
  children: readonly ResolvedNode[],
  lookup: ReadonlyMap<string, number>,
): number[][] {
  return children.map((child, idx) => {
    const deps: number[] = []
    for (const target of anchor_targets(child.anchor)) {
      const { baseId } = split_anchor_target(target)
      const refIdx = lookup.get(baseId)
      if (refIdx !== undefined && refIdx !== idx) deps.push(refIdx)
    }
    return deps
  })
}

function visit_order(
  index: number,
  deps: readonly (readonly number[])[],
  state: Uint8Array,
  order: number[],
): void {
  if (state[index] !== 0) return
  state[index] = 1
  for (const dep of deps[index] ?? []) {
    if (state[dep] === 0) visit_order(dep, deps, state, order)
  }
  state[index] = 2
  order.push(index)
}

function topo_sort_children(
  children: readonly ResolvedNode[],
  lookup: ReadonlyMap<string, number>,
): number[] {
  const deps = resolve_anchor_deps(children, lookup)
  const state = new Uint8Array(children.length)
  const order: number[] = []
  for (let i = 0; i < children.length; i += 1) {
    visit_order(i, deps, state, order)
  }
  return order
}

function align_span(
  refPos: number,
  refSize: number,
  itemSize: number,
  align: Align,
): number {
  if (align === 'start') return refPos
  if (align === 'end') return refPos + refSize - itemSize
  return refPos + (refSize - itemSize) / 2
}

function axis_anchor_ref(
  box: _PlacedBox,
  key: string,
): _AnchorRefRect | undefined {
  const { node } = box.measured
  if (node.nodeType !== 'shape' || node.shape !== 'axis') return undefined
  const local = resolveAxisLocalAnchor(
    node,
    box.measured.w,
    box.measured.h,
    key,
  )
  if (!local) return undefined
  if (node.dir === 'tb') {
    return {
      index: box.index,
      x: box.x,
      y: box.y + local[1],
      w: box.measured.w,
      h: 0,
    }
  }
  return {
    index: box.index,
    x: box.x + local[0],
    y: box.y,
    w: 0,
    h: box.measured.h,
  }
}

function box_as_ref(box: _PlacedBox): _AnchorRefRect {
  return {
    index: box.index,
    x: box.x,
    y: box.y,
    w: box.measured.w,
    h: box.measured.h,
  }
}

function resolve_placed_box(
  baseId: string,
  lookup: ReadonlyMap<string, number>,
  placed: ReadonlyMap<number, _PlacedBox>,
): _PlacedBox | undefined {
  const idx = lookup.get(baseId)
  return idx === undefined ? undefined : placed.get(idx)
}

function get_ref_box(
  target: string | undefined,
  lookup: ReadonlyMap<string, number>,
  placed: ReadonlyMap<number, _PlacedBox>,
): _AnchorRefRect | undefined {
  if (!target) return undefined
  const { baseId, key } = split_anchor_target(target)
  const box = resolve_placed_box(baseId, lookup, placed)
  if (!box) return undefined
  return key
    ? (axis_anchor_ref(box, key) ?? box_as_ref(box))
    : box_as_ref(box)
}

function between_position(
  a: _AnchorRefRect,
  b: _AnchorRefRect,
  w: number,
  h: number,
): { x: number; y: number } {
  const cx = (a.x + a.w / 2 + b.x + b.w / 2) / 2
  const cy = (a.y + a.h / 2 + b.y + b.h / 2) / 2
  return { x: cx - w / 2, y: cy - h / 2 }
}

interface _AnchorGaps {
  readonly horiz: ReadonlyMap<string, number>
  readonly vert: ReadonlyMap<string, number>
}

function apply_horizontal_anchor(
  index: number,
  anchor: RelativeAnchor,
  w: number,
  h: number,
  gap: number,
  align: Align,
  lookup: ReadonlyMap<string, number>,
  placed: ReadonlyMap<number, _PlacedBox>,
  horizGaps: ReadonlyMap<string, number>,
): { x?: number; y?: number } {
  const rightRef = get_ref_box(anchor.rightOf, lookup, placed)
  if (rightRef) {
    const eff = pairGapBetween(index, rightRef.index, gap, horizGaps)
    return {
      x: rightRef.x + rightRef.w + eff,
      y: align_span(rightRef.y, rightRef.h, h, align),
    }
  }
  const leftRef = get_ref_box(anchor.leftOf, lookup, placed)
  if (leftRef) {
    const eff = pairGapBetween(index, leftRef.index, gap, horizGaps)
    return {
      x: leftRef.x - eff - w,
      y: align_span(leftRef.y, leftRef.h, h, align),
    }
  }
  return {}
}

function apply_vertical_anchor(
  index: number,
  anchor: RelativeAnchor,
  w: number,
  h: number,
  gap: number,
  align: Align,
  lookup: ReadonlyMap<string, number>,
  placed: ReadonlyMap<number, _PlacedBox>,
  vertGaps: ReadonlyMap<string, number>,
): { x?: number; y?: number } {
  const belowRef = get_ref_box(anchor.below, lookup, placed)
  if (belowRef) {
    const eff = pairGapBetween(index, belowRef.index, gap, vertGaps)
    return {
      x: align_span(belowRef.x, belowRef.w, w, align),
      y: belowRef.y + belowRef.h + eff,
    }
  }
  const aboveRef = get_ref_box(anchor.above, lookup, placed)
  if (aboveRef) {
    const eff = pairGapBetween(index, aboveRef.index, gap, vertGaps)
    return {
      x: align_span(aboveRef.x, aboveRef.w, w, align),
      y: aboveRef.y - eff - h,
    }
  }
  return {}
}

function apply_between_anchor(
  anchor: RelativeAnchor,
  w: number,
  h: number,
  lookup: ReadonlyMap<string, number>,
  placed: ReadonlyMap<number, _PlacedBox>,
): { x?: number; y?: number } {
  if (!anchor.between) return {}
  const a = get_ref_box(anchor.between[0], lookup, placed)
  const b = get_ref_box(anchor.between[1], lookup, placed)
  return a && b ? between_position(a, b, w, h) : {}
}

function first_defined(values: readonly (number | undefined)[]): number {
  for (const val of values) {
    if (val !== undefined) return val
  }
  return 0
}

function resolve_anchor_position(
  index: number,
  anchor: RelativeAnchor,
  measured: MeasuredNode,
  defaultGap: number,
  lookup: ReadonlyMap<string, number>,
  placed: ReadonlyMap<number, _PlacedBox>,
  gaps: _AnchorGaps,
): { x: number; y: number } {
  const gap = anchor.gap ?? defaultGap
  const align = anchor.align ?? 'center'
  const bet = apply_between_anchor(
    anchor,
    measured.w,
    measured.h,
    lookup,
    placed,
  )
  const hor = apply_horizontal_anchor(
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
  const ver = apply_vertical_anchor(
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
    x: first_defined([hor.x, bet.x, ver.x]),
    y: first_defined([ver.y, bet.y, hor.y]),
  }
}

function compute_child_position(
  index: number,
  node: ResolvedNode,
  measured: MeasuredNode,
  defaultGap: number,
  lookup: ReadonlyMap<string, number>,
  placed: ReadonlyMap<number, _PlacedBox>,
  gaps: _AnchorGaps,
): { x: number; y: number } {
  if (node.at) return { x: node.at[0], y: node.at[1] }
  if (node.anchor) {
    return resolve_anchor_position(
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

function nudged_rect(box: _PlacedBox): Rect {
  const dx = box.measured.node.nudge?.[0] ?? 0
  const dy = box.measured.node.nudge?.[1] ?? 0
  return {
    x: box.x + dx,
    y: box.y + dy,
    w: box.measured.w,
    h: box.measured.h,
  }
}

function check_pair_overlap(
  a: _PlacedBox,
  b: _PlacedBox,
  diagnostics: Diagnostic[],
): void {
  const nodeA = a.measured.node
  const nodeB = b.measured.node
  if (!rectsOverlap(nudged_rect(a), nudged_rect(b), 0.01)) return
  diagnostics.push({
    code: 'LF3004',
    severity: 'warning',
    message: `manual sibling nodes '${nodeA.scopedId}' and '${nodeB.scopedId}' overlap`,
    hint: 'adjust explicit `at` coordinates, `gap`, or relative anchors',
    ...optional('span', nodeB.span ?? nodeA.span),
  })
}

function detect_manual_overlaps(
  boxes: readonly _PlacedBox[],
  diagnostics: Diagnostic[],
): void {
  for (let i = 0; i < boxes.length; i += 1) {
    const a = boxes[i]
    if (!a) continue
    for (let j = i + 1; j < boxes.length; j += 1) {
      const b = boxes[j]
      if (b) check_pair_overlap(a, b, diagnostics)
    }
  }
}

function compute_bounds(boxes: readonly _PlacedBox[]): {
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

function normalize_origin(minVal: number, isRoot: boolean): number {
  return isRoot && minVal >= 0 ? 0 : minVal
}

function place_manual_order(
  measured: readonly MeasuredNode[],
  order: readonly number[],
  defaultGap: number,
  lookup: ReadonlyMap<string, number>,
  gaps: _AnchorGaps,
): _PlacedBox[] {
  const placed = new Map<number, _PlacedBox>()
  for (const idx of order) {
    const m = measured[idx]
    if (!m) continue
    const pos = compute_child_position(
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
    .filter((box): box is _PlacedBox => box !== undefined)
}

function finalize_manual_node(
  node: ResolvedContainerNode,
  boxes: readonly _PlacedBox[],
  isRoot: boolean,
): MeasuredNode {
  const bounds = compute_bounds(boxes)
  const originX = normalize_origin(bounds.minX, isRoot)
  const originY = normalize_origin(bounds.minY, isRoot)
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

interface _AxisAnchorEntry {
  readonly childIdx: number
  readonly side: string
  readonly t: number
  readonly span: number
}

function is_axis_node(node: ResolvedNode): node is ResolvedShapeNode {
  return node.nodeType === 'shape' && node.shape === 'axis'
}

function vertical_side_target(
  anchor: RelativeAnchor,
): readonly [string, string] | undefined {
  if (anchor.rightOf) return ['rightOf', anchor.rightOf]
  return anchor.leftOf ? ['leftOf', anchor.leftOf] : undefined
}

function horizontal_side_target(
  anchor: RelativeAnchor,
): readonly [string, string] | undefined {
  if (anchor.below) return ['below', anchor.below]
  return anchor.above ? ['above', anchor.above] : undefined
}

function axis_anchor_side_target(
  anchor: RelativeAnchor | undefined,
  isVertical: boolean,
): readonly [string, string] | undefined {
  if (!anchor) return undefined
  return isVertical
    ? vertical_side_target(anchor)
    : horizontal_side_target(anchor)
}

function child_matches_anchor_base(
  node: ResolvedNode,
  targetIdx: number,
  lookup: ReadonlyMap<string, number>,
  isVertical: boolean,
): boolean {
  const hit = axis_anchor_side_target(node.anchor, isVertical)
  if (!hit) return false
  return lookup.get(split_anchor_target(hit[1]).baseId) === targetIdx
}

function node_main_span(m: MeasuredNode, isVertical: boolean): number {
  return isVertical ? m.h : m.w
}

function transitive_column_span(
  cardIdx: number,
  measured: readonly MeasuredNode[],
  lookup: ReadonlyMap<string, number>,
  isVertical: boolean,
): number {
  const card = measured[cardIdx]
  if (!card) return 0
  let maxSpan = node_main_span(card, isVertical)
  for (const child of measured) {
    if (
      child_matches_anchor_base(child.node, cardIdx, lookup, isVertical)
    ) {
      maxSpan = Math.max(maxSpan, node_main_span(child, isVertical))
    }
  }
  return maxSpan
}

function resolve_axis_anchor_key(
  node: ResolvedNode,
  axisIdx: number,
  lookup: ReadonlyMap<string, number>,
  isVertical: boolean,
): readonly [string, string] | undefined {
  const hit = axis_anchor_side_target(node.anchor, isVertical)
  if (!hit) return undefined
  const { baseId, key } = split_anchor_target(hit[1])
  if (!key || lookup.get(baseId) !== axisIdx) return undefined
  return [hit[0], key]
}

function resolve_entry_for_child(
  childIdx: number,
  axisIdx: number,
  axisNode: ResolvedShapeNode,
  measured: readonly MeasuredNode[],
  lookup: ReadonlyMap<string, number>,
  isVertical: boolean,
): _AxisAnchorEntry | undefined {
  const m = measured[childIdx]
  if (!m || childIdx === axisIdx) return undefined
  const matched = resolve_axis_anchor_key(
    m.node,
    axisIdx,
    lookup,
    isVertical,
  )
  if (!matched) return undefined
  const t = resolveAxisKeyAlong(axisNode, matched[1])
  if (t === undefined) return undefined
  return {
    childIdx,
    side: matched[0],
    t,
    span: transitive_column_span(childIdx, measured, lookup, isVertical),
  }
}

function group_entries_by_side(
  axisIdx: number,
  axisNode: ResolvedShapeNode,
  measured: readonly MeasuredNode[],
  lookup: ReadonlyMap<string, number>,
  isVertical: boolean,
): Map<string, _AxisAnchorEntry[]> {
  const sides = new Map<string, _AxisAnchorEntry[]>()
  for (let i = 0; i < measured.length; i += 1) {
    const entry = resolve_entry_for_child(
      i,
      axisIdx,
      axisNode,
      measured,
      lookup,
      isVertical,
    )
    if (!entry) continue
    const list = sides.get(entry.side) ?? []
    list.push(entry)
    sides.set(entry.side, list)
  }
  return sides
}

function pair_required_span(
  a: _AxisAnchorEntry,
  b: _AxisAnchorEntry,
): number {
  const dt = b.t - a.t
  if (dt <= 1e-4) return 0
  return ((a.span + b.span) / 2 + AXIS_CARD_GAP) / dt
}

function required_span_for_side(
  entries: readonly _AxisAnchorEntry[],
): number {
  if (entries.length < 2) return 0
  const sorted = [...entries].sort((a, b) => a.t - b.t)
  let maxSpan = 0
  for (let i = 0; i < sorted.length - 1; i += 1) {
    maxSpan = Math.max(
      maxSpan,
      pair_required_span(sorted[i]!, sorted[i + 1]!),
    )
  }
  return maxSpan
}

function axis_rail_overhead_u(
  axisNode: ResolvedShapeNode,
  measured: MeasuredNode,
  isVertical: boolean,
): number {
  const geom = axisRailGeometry(axisNode, {
    x: 0,
    y: 0,
    w: measured.w * UNIT,
    h: measured.h * UNIT,
  })
  const tickSpanU = distance(geom.tickStart, geom.tickEnd) / UNIT
  const currLen = node_main_span(measured, isVertical)
  return Math.max(0, currLen - tickSpanU)
}

function required_axis_length(
  axisIdx: number,
  axisNode: ResolvedShapeNode,
  measured: readonly MeasuredNode[],
  lookup: ReadonlyMap<string, number>,
): number {
  const isVertical = axisNode.dir === 'tb'
  const sides = group_entries_by_side(
    axisIdx,
    axisNode,
    measured,
    lookup,
    isVertical,
  )
  let maxTickSpan = 0
  for (const list of sides.values()) {
    maxTickSpan = Math.max(maxTickSpan, required_span_for_side(list))
  }
  if (maxTickSpan <= 0) return 0
  const overhead = axis_rail_overhead_u(
    axisNode,
    measured[axisIdx]!,
    isVertical,
  )
  return Math.min(MAX_AUTO_AXIS_LEN, snapHalf(maxTickSpan + overhead))
}

function resize_axis_measured(
  m: MeasuredNode,
  nextLen: number,
  isVertical: boolean,
): MeasuredNode {
  if (nextLen <= node_main_span(m, isVertical)) return m
  return isVertical ? { ...m, h: nextLen } : { ...m, w: nextLen }
}

function expand_axes_for_anchors(
  measured: readonly MeasuredNode[],
  lookup: ReadonlyMap<string, number>,
): MeasuredNode[] {
  return measured.map((m, idx) => {
    if (!is_axis_node(m.node) || m.node.size) return m
    const req = required_axis_length(idx, m.node, measured, lookup)
    return resize_axis_measured(m, req, m.node.dir === 'tb')
  })
}

function nudge_box_axis(
  box: _PlacedBox,
  delta: number,
  isVertical: boolean,
): void {
  if (isVertical) box.y += delta
  else box.x += delta
}

function nudge_dependent_box(
  box: _PlacedBox,
  targetIdx: number,
  delta: number,
  isVertical: boolean,
  lookup: ReadonlyMap<string, number>,
): void {
  if (box.index === targetIdx) return
  if (
    child_matches_anchor_base(
      box.measured.node,
      targetIdx,
      lookup,
      isVertical,
    )
  ) {
    nudge_box_axis(box, delta, isVertical)
  }
}

function shift_box_and_dependents(
  targetIdx: number,
  delta: number,
  isVertical: boolean,
  boxes: readonly _PlacedBox[],
  lookup: ReadonlyMap<string, number>,
): void {
  const target = boxes[targetIdx]
  if (!target || Math.abs(delta) < 1e-4) return
  nudge_box_axis(target, delta, isVertical)
  for (const box of boxes) {
    nudge_dependent_box(box, targetIdx, delta, isVertical, lookup)
  }
}

function box_foot_start(
  boxes: readonly _PlacedBox[],
  entry: _AxisAnchorEntry,
  isVertical: boolean,
): number {
  const box = boxes[entry.childIdx]!
  const base = isVertical ? box.y : box.x
  const own = node_main_span(box.measured, isVertical)
  return base + (own - entry.span) / 2
}

function compute_relax_deltas(
  sorted: readonly _AxisAnchorEntry[],
  isVertical: boolean,
  boxes: readonly _PlacedBox[],
): { readonly deltas: Map<number, number>; readonly endCoord: number } {
  const deltas = new Map<number, number>()
  let prevEnd =
    box_foot_start(boxes, sorted[0]!, isVertical) + sorted[0]!.span
  for (let i = 1; i < sorted.length; i += 1) {
    const curr = sorted[i]!
    const currStart = box_foot_start(boxes, curr, isVertical)
    const push = Math.max(0, prevEnd + AXIS_CARD_GAP - currStart)
    if (push > 0) deltas.set(curr.childIdx, push)
    prevEnd = currStart + push + curr.span
  }
  return { deltas, endCoord: prevEnd }
}

function relax_side_bucket(
  entries: readonly _AxisAnchorEntry[],
  isVertical: boolean,
  boxes: readonly _PlacedBox[],
  lookup: ReadonlyMap<string, number>,
): void {
  if (entries.length < 2) return
  const sorted = [...entries].sort((a, b) => a.t - b.t)
  const firstStart = box_foot_start(boxes, sorted[0]!, isVertical)
  const last = sorted.at(-1)!
  const origCenter =
    (firstStart + box_foot_start(boxes, last, isVertical) + last.span) / 2
  const { deltas, endCoord } = compute_relax_deltas(
    sorted,
    isVertical,
    boxes,
  )
  if (deltas.size === 0) return
  const recenter = origCenter - (firstStart + endCoord) / 2
  for (const e of sorted) {
    const total = (deltas.get(e.childIdx) ?? 0) + recenter
    shift_box_and_dependents(e.childIdx, total, isVertical, boxes, lookup)
  }
}

function relax_axis_anchored_siblings(
  measured: readonly MeasuredNode[],
  boxes: readonly _PlacedBox[],
  lookup: ReadonlyMap<string, number>,
): void {
  for (let i = 0; i < measured.length; i += 1) {
    const m = measured[i]
    if (!m || !is_axis_node(m.node)) continue
    const isVertical = m.node.dir === 'tb'
    const sides = group_entries_by_side(
      i,
      m.node,
      measured,
      lookup,
      isVertical,
    )
    for (const list of sides.values()) {
      relax_side_bucket(list, isVertical, boxes, lookup)
    }
  }
}

/**
 * Measures a `manual` container, resolving explicit `at` positions and
 * topological relative anchors, auto-expanding calibrated axes to clear
 * anchored cards, normalizing local coordinates when nested, and emitting
 * `LF3004` warnings when siblings overlap.
 */
export function measureManual(
  node: ResolvedContainerNode,
  ctx: MeasureContext,
  isRoot = false,
): MeasuredNode {
  const rawMeasured = node.children.map((child) =>
    ctx.measure(child, false),
  )
  if (rawMeasured.length === 0) {
    return { node, w: 0, h: 0, children: [] }
  }
  const lookup = build_sibling_lookup(node.children)
  const measured = expand_axes_for_anchors(rawMeasured, lookup)
  const order = topo_sort_children(node.children, lookup)
  const gaps: _AnchorGaps = {
    horiz: buildLabeledPairGaps(node.children, ctx.wires, true),
    vert: buildLabeledPairGaps(node.children, ctx.wires, false),
  }
  const boxes = place_manual_order(
    measured,
    order,
    node.gap ?? DEFAULT_GAP,
    lookup,
    gaps,
  )
  relax_axis_anchored_siblings(measured, boxes, lookup)
  detect_manual_overlaps(boxes, ctx.diagnostics)
  return finalize_manual_node(node, boxes, isRoot)
}
