/**
 * Timeline `lanes` and `lane` layout with left-aligned lane headers,
 * calibrated `axis` mark from `ticks`, and horizontal `bar` placement from
 * `from`/`to`.
 */

import type {
  ResolvedContainerNode,
  ResolvedNode,
  ResolvedShapeNode,
} from '#src/ir/index.ts'
import { UNIT, optional } from '#src/route/index.ts'

import { estimateTextWidth, snapHalf } from './measure.ts'
import type {
  LaneAxisSpec,
  LaneHeaderSpec,
  MeasureContext,
  MeasuredChild,
  MeasuredNode,
} from './types.ts'
import { buildLabeledPairGaps, pairGapBetween } from './wire-gap.ts'

const DEFAULT_LANE_GAP = 1
const HEADER_GAP = 1
const AXIS_HEIGHT = 1.5
const BAR_ROW_GAP = 0.5
const DEFAULT_BAR_HEIGHT = 1.5
const MIN_TRACK_WIDTH = 18
const MAX_TRACK_WIDTH = 34
const SEAM_TOLERANCE = 1 / UNIT
const SEAM_HALF_GAP = 1.5 / UNIT
const MIN_BAR_SPAN = 0.4

interface Scale {
  readonly domainMin: number
  readonly span: number
  readonly trackX: number
  readonly trackW: number
}

function isSpanRegion(node: ResolvedShapeNode): boolean {
  return (
    node.shape === 'region' &&
    (node.from !== undefined || node.to !== undefined)
  )
}

function isTimelineSpanNode(node: ResolvedNode): node is ResolvedShapeNode {
  if (node.nodeType !== 'shape') return false
  return node.shape === 'bar' || isSpanRegion(node)
}

function parseLeadingNumber(text: string): number | undefined {
  const match = /^\s*(-?\d+(?:\.\d+)?)/.exec(text)
  if (!match?.[1]) return undefined
  const value = Number(match[1])
  return Number.isFinite(value) ? value : undefined
}

function parseNumericTicks(
  ticks: readonly string[] | undefined,
): number[] | undefined {
  if (!ticks || ticks.length < 2) return undefined
  const nums: number[] = []
  for (const tick of ticks) {
    const num = parseLeadingNumber(tick)
    if (num === undefined) return undefined
    nums.push(num)
  }
  return nums
}

function collectBars(node: ResolvedNode, out: ResolvedShapeNode[]): void {
  if (isTimelineSpanNode(node)) {
    out.push(node)
    return
  }
  if (node.nodeType === 'container') {
    for (const child of node.children) collectBars(child, out)
  }
}

function barExtent(bars: readonly ResolvedShapeNode[]): {
  min: number
  max: number
  hasData: boolean
} {
  const values: number[] = []
  for (const bar of bars) {
    if (bar.from !== undefined) values.push(bar.from)
    if (bar.to !== undefined) values.push(bar.to)
  }
  if (values.length === 0) return { min: 0, max: 10, hasData: false }
  return {
    min: Math.min(...values),
    max: Math.max(...values),
    hasData: true,
  }
}

function numericTickDomain(
  numTicks: readonly number[],
  ext: { min: number; max: number; hasData: boolean },
): { domainMin: number; domainMax: number } {
  const first = numTicks[0] ?? 0
  const last = numTicks.at(-1) ?? 1
  if (!ext.hasData) return { domainMin: first, domainMax: last }
  return {
    domainMin: Math.min(first, ext.min),
    domainMax: Math.max(last, ext.max),
  }
}

function labelTickDomain(
  count: number,
  ext: { min: number; max: number; hasData: boolean },
): { domainMin: number; domainMax: number } {
  if (!ext.hasData) return { domainMin: 0, domainMax: count - 1 }
  return {
    domainMin: Math.min(0, ext.min),
    domainMax: Math.max(count - 1, ext.max),
  }
}

function computeDomain(
  ticks: readonly string[] | undefined,
  bars: readonly ResolvedShapeNode[],
): { domainMin: number; domainMax: number } {
  const numTicks = parseNumericTicks(ticks)
  const ext = barExtent(bars)
  if (numTicks && numTicks.length >= 2) {
    return numericTickDomain(numTicks, ext)
  }
  if (ticks && ticks.length >= 2) {
    return labelTickDomain(ticks.length, ext)
  }
  return {
    domainMin: Math.min(0, ext.min),
    domainMax: Math.max(ext.min + 1, ext.max),
  }
}

function measureHeaderWidth(children: readonly ResolvedNode[]): number {
  let maxW = 0
  for (const child of children) {
    maxW = Math.max(maxW, estimateTextWidth(child.label) + 0.8)
  }
  return maxW > 0 ? snapHalf(Math.max(4, maxW)) : 0
}

function computeTrackWidth(
  node: ResolvedContainerNode,
  ticks: readonly string[] | undefined,
  headerW: number,
): number {
  const offset = headerW > 0 ? headerW + HEADER_GAP : 0
  if (node.size) return Math.max(4, node.size[0] - offset)
  const tickSegments = ticks && ticks.length >= 2 ? ticks.length - 1 : 0
  const byTicks = Math.max(tickSegments, 4) * 5
  return Math.max(MIN_TRACK_WIDTH, Math.min(MAX_TRACK_WIDTH, byTicks))
}

interface PlacedBar {
  x: number
  w: number
  readonly h: number
  readonly row: number
  readonly isSpan: boolean
  readonly measured: MeasuredNode
}

function mapBarHorizontal(
  bar: ResolvedShapeNode,
  scale: Scale,
): { x: number; w: number } {
  const from = bar.from ?? scale.domainMin
  const to = bar.to ?? from + 1
  const lo = Math.min(from, to)
  const hi = Math.max(from, to)
  const x =
    scale.trackX + ((lo - scale.domainMin) / scale.span) * scale.trackW
  const rawW = ((hi - lo) / scale.span) * scale.trackW
  return { x, w: Math.max(0.5, rawW) }
}

function assignSubRow(rowEnds: number[], x: number, w: number): number {
  for (let r = 0; r < rowEnds.length; r += 1) {
    if ((rowEnds[r] ?? -Infinity) <= x + 0.01) {
      rowEnds[r] = x + w
      return r
    }
  }
  rowEnds.push(x + w)
  return rowEnds.length - 1
}

function separateRowSeams(rowItems: PlacedBar[]): void {
  rowItems.sort((a, b) => a.x - b.x)
  for (let i = 0; i < rowItems.length - 1; i += 1) {
    const prev = rowItems[i]!
    const next = rowItems[i + 1]!
    const gap = next.x - (prev.x + prev.w)
    if (gap > SEAM_TOLERANCE || gap < -SEAM_TOLERANCE) continue
    const half = Math.max(0, (SEAM_HALF_GAP * 2 - Math.max(0, gap)) / 2)
    const prevTrim = Math.min(half, Math.max(0, prev.w - MIN_BAR_SPAN))
    const nextTrim = Math.min(half, Math.max(0, next.w - MIN_BAR_SPAN))
    prev.w -= prevTrim
    next.x += nextTrim
    next.w -= nextTrim
  }
}

function groupSpansByRow(
  placed: readonly PlacedBar[],
): Map<number, PlacedBar[]> {
  const byRow = new Map<number, PlacedBar[]>()
  for (const item of placed) {
    if (!item.isSpan) continue
    const list = byRow.get(item.row) ?? []
    list.push(item)
    byRow.set(item.row, list)
  }
  return byRow
}

function separateContiguousBarSeams(placed: readonly PlacedBar[]): void {
  for (const rowItems of groupSpansByRow(placed).values()) {
    if (rowItems.length > 1) separateRowSeams(rowItems)
  }
}

function placeLaneChildren(
  lane: ResolvedContainerNode,
  scale: Scale,
  ctx: MeasureContext,
): { children: MeasuredChild[]; height: number } {
  const rowEnds: number[] = []
  const placed: PlacedBar[] = []
  for (const child of lane.children) {
    const measured = ctx.measure(child, false)
    const isSpan = isTimelineSpanNode(child)
    const span = isSpan
      ? mapBarHorizontal(child, scale)
      : { x: scale.trackX, w: measured.w }
    const row = assignSubRow(rowEnds, span.x, span.w)
    placed.push({
      x: span.x,
      w: span.w,
      h: measured.h,
      row,
      isSpan,
      measured,
    })
  }
  separateContiguousBarSeams(placed)
  return finalizeLaneRows(placed, rowEnds.length)
}

function computeRowMetrics(
  placed: readonly PlacedBar[],
  rowCount: number,
): { rowY: number[]; totalH: number } {
  const rowH = Array.from(
    { length: Math.max(1, rowCount) },
    () => DEFAULT_BAR_HEIGHT,
  )
  for (const item of placed) {
    rowH[item.row] = Math.max(rowH[item.row] ?? DEFAULT_BAR_HEIGHT, item.h)
  }
  const rowY: number[] = []
  let cursor = 0
  for (const h of rowH) {
    rowY.push(cursor)
    cursor += h + BAR_ROW_GAP
  }
  return {
    rowY,
    totalH: Math.max(DEFAULT_BAR_HEIGHT, cursor - BAR_ROW_GAP),
  }
}

function finalizeLaneRows(
  placed: readonly PlacedBar[],
  rowCount: number,
): { children: MeasuredChild[]; height: number } {
  const { rowY, totalH } = computeRowMetrics(placed, rowCount)
  const children = placed.map((item): MeasuredChild => ({
    node: item.measured.node,
    x: item.x,
    y: rowY[item.row] ?? 0,
    w: item.w,
    h: item.h,
    measured: item.measured,
  }))
  return { children, height: totalH }
}

function buildLaneHeader(
  lane: ResolvedContainerNode,
  y: number,
  height: number,
  headerW: number,
): LaneHeaderSpec | undefined {
  if (!lane.label || headerW <= 0) return undefined
  return {
    id: `${lane.scopedId}-header`,
    label: lane.label,
    x: 0,
    y: y + Math.max(0, (height - 1) / 2),
    w: headerW,
    h: 1,
    ...optional('layer', lane.layer),
    ...optional('span', lane.span),
  }
}

function buildAxisSpec(
  node: ResolvedContainerNode,
  scale: Scale,
  axisY: number,
): LaneAxisSpec | undefined {
  const labels = node.ticks ?? []
  const tickCount = labels.length > 1 ? labels.length - 1 : 4
  return {
    id: `${node.scopedId}-axis`,
    from: [scale.trackX, axisY],
    to: [scale.trackX + scale.trackW, axisY],
    ticks: tickCount,
    labels,
    ...optional('layer', node.layer),
  }
}

function measureLaneEntry(
  child: ResolvedNode,
  y: number,
  scale: Scale,
  headerW: number,
  ctx: MeasureContext,
): {
  placed: MeasuredChild
  height: number
  header?: LaneHeaderSpec
} {
  if (child.nodeType === 'container' && child.layout === 'lane') {
    const { children, height } = placeLaneChildren(child, scale, ctx)
    const measured: MeasuredNode = {
      node: child,
      w: scale.trackX + scale.trackW,
      h: height,
      children,
    }
    const header = buildLaneHeader(child, y, height, headerW)
    return {
      placed: { node: child, x: 0, y, measured },
      height,
      ...optional('header', header),
    }
  }
  const measured = ctx.measure(child, false)
  return {
    placed: { node: child, x: scale.trackX, y, measured },
    height: measured.h,
  }
}

function layoutLanesRows(
  node: ResolvedContainerNode,
  scale: Scale,
  headerW: number,
  gap: number,
  pairGaps: ReadonlyMap<string, number>,
  ctx: MeasureContext,
): {
  children: MeasuredChild[]
  headers: LaneHeaderSpec[]
  endY: number
} {
  const children: MeasuredChild[] = []
  const headers: LaneHeaderSpec[] = []
  let cursorY = 0
  let endY = 0
  for (let i = 0; i < node.children.length; i += 1) {
    const child = node.children[i]
    if (!child) continue
    const entry = measureLaneEntry(child, cursorY, scale, headerW, ctx)
    children.push(entry.placed)
    if (entry.header) headers.push(entry.header)
    endY = cursorY + entry.height
    const rowGap = pairGapBetween(i, i + 1, gap, pairGaps)
    cursorY = endY + rowGap
  }
  return { children, headers, endY }
}

/**
 * Measures a `lanes` timeline container, aligning lane headers on the left,
 * positioning `bar` and spanned `region` shapes along a calibrated
 * horizontal scale, and scheduling a timeline `axis` mark.
 */
export function measureLanes(
  node: ResolvedContainerNode,
  ctx: MeasureContext,
): MeasuredNode {
  const gap = node.gap ?? DEFAULT_LANE_GAP
  const bars: ResolvedShapeNode[] = []
  collectBars(node, bars)
  const { domainMin, domainMax } = computeDomain(node.ticks, bars)
  const span = Math.max(0.001, domainMax - domainMin)
  const headerW = measureHeaderWidth(node.children)
  const trackX = headerW > 0 ? headerW + HEADER_GAP : 0
  const trackW = computeTrackWidth(node, node.ticks, headerW)
  const scale: Scale = { domainMin, span, trackX, trackW }
  const pairGaps = buildLabeledPairGaps(node.children, ctx.wires, false)
  const { children, headers, endY } = layoutLanesRows(
    node,
    scale,
    headerW,
    gap,
    pairGaps,
    ctx,
  )
  const axisY = endY > 0 ? endY + 0.75 : 0.75
  const totalH = axisY + AXIS_HEIGHT
  const axisMark = buildAxisSpec(node, scale, axisY)
  return {
    node,
    w: trackX + trackW,
    h: node.size ? Math.max(node.size[1], totalH) : totalH,
    children,
    meta: { laneHeaders: headers, ...optional('laneAxis', axisMark) },
  }
}

/**
 * Measures a standalone `lane` container used outside of `lanes`.
 */
export function measureStandaloneLane(
  node: ResolvedContainerNode,
  ctx: MeasureContext,
): MeasuredNode {
  const bars: ResolvedShapeNode[] = []
  collectBars(node, bars)
  const { domainMin, domainMax } = computeDomain(undefined, bars)
  const span = Math.max(0.001, domainMax - domainMin)
  const headerW = node.label
    ? snapHalf(Math.max(4, estimateTextWidth(node.label) + 0.8))
    : 0
  const trackX = headerW > 0 ? headerW + HEADER_GAP : 0
  const trackW = computeTrackWidth(node, undefined, headerW)
  const scale: Scale = { domainMin, span, trackX, trackW }
  const { children, height } = placeLaneChildren(node, scale, ctx)
  const header = buildLaneHeader(node, 0, height, headerW)
  return {
    node,
    w: trackX + trackW,
    h: height,
    children,
    meta: { laneHeaders: header ? [header] : [] },
  }
}
