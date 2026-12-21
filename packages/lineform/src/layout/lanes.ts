/**
 * Timeline `lanes` and `lane` layout with left-aligned lane headers,
 * calibrated `axis` mark from `ticks`, and horizontal `bar` placement from
 * `from`/`to`.
 */

import type {
  ResolvedContainerNode,
  ResolvedNode,
  ResolvedShapeNode,
} from '#src/ir'
import { UNIT, estimateTextWidthPx, optional } from '#src/route'

import { snapHalf } from './measure'
import type {
  LaneAxisSpec,
  LaneHeaderSpec,
  MeasureContext,
  MeasuredChild,
  MeasuredNode,
} from './types'
import { buildLabeledPairGaps, pairGapBetween } from './wire-gap'

const DEFAULT_LANE_GAP = 1
const HEADER_GAP = 0.65
const MIN_HEADER_WIDTH = 2
const AXIS_HEIGHT = 1.5
const BAR_ROW_GAP = 0.5
const DEFAULT_BAR_HEIGHT = 1.5
const MIN_TRACK_WIDTH = 18
const MAX_TRACK_WIDTH = 38
const MAX_TOTAL_LANES_WIDTH = 46
const MIN_LABEL_DRIVE_FRAC = 0.11
const SEAM_TOLERANCE = 1 / UNIT
const SEAM_HALF_GAP = 1.5 / UNIT
const MIN_BAR_SPAN = 0.4

interface _Scale {
  readonly domainMin: number
  readonly span: number
  readonly trackX: number
  readonly trackW: number
}

function is_span_region(node: ResolvedShapeNode): boolean {
  return (
    node.shape === 'region' &&
    (node.from !== undefined || node.to !== undefined)
  )
}

function is_timeline_span_node(
  node: ResolvedNode,
): node is ResolvedShapeNode {
  if (node.nodeType !== 'shape') return false
  return node.shape === 'bar' || is_span_region(node)
}

function parse_leading_number(text: string): number | undefined {
  const match = /^\s*(-?\d+(?:\.\d+)?)/.exec(text)
  if (!match?.[1]) return undefined
  const value = Number(match[1])
  return Number.isFinite(value) ? value : undefined
}

function parse_numeric_ticks(
  ticks: readonly string[] | undefined,
): number[] | undefined {
  if (!ticks || ticks.length < 2) return undefined
  const nums: number[] = []
  for (const tick of ticks) {
    const num = parse_leading_number(tick)
    if (num === undefined) return undefined
    nums.push(num)
  }
  return nums
}

function collect_bars(node: ResolvedNode, out: ResolvedShapeNode[]): void {
  if (is_timeline_span_node(node)) {
    out.push(node)
    return
  }
  if (node.nodeType === 'container') {
    for (const child of node.children) collect_bars(child, out)
  }
}

function bar_extent(bars: readonly ResolvedShapeNode[]): {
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

function numeric_tick_domain(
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

function label_tick_domain(
  count: number,
  ext: { min: number; max: number; hasData: boolean },
): { domainMin: number; domainMax: number } {
  if (!ext.hasData) return { domainMin: 0, domainMax: count - 1 }
  return {
    domainMin: Math.min(0, ext.min),
    domainMax: Math.max(count - 1, ext.max),
  }
}

function compute_domain(
  ticks: readonly string[] | undefined,
  bars: readonly ResolvedShapeNode[],
): { domainMin: number; domainMax: number } {
  const numTicks = parse_numeric_ticks(ticks)
  const ext = bar_extent(bars)
  if (numTicks && numTicks.length >= 2) {
    return numeric_tick_domain(numTicks, ext)
  }
  if (ticks && ticks.length >= 2) {
    return label_tick_domain(ticks.length, ext)
  }
  return {
    domainMin: Math.min(0, ext.min),
    domainMax: Math.max(ext.min + 1, ext.max),
  }
}

function snap_quarter(value: number): number {
  return Math.ceil(value * 4) / 4
}

function lane_header_width_u(label: string | undefined): number {
  if (!label) return 0
  const textPx = estimateTextWidthPx(label, 12, false) * 1.04
  return snap_quarter(Math.max(MIN_HEADER_WIDTH, textPx / UNIT + 0.3))
}

function measure_header_width(children: readonly ResolvedNode[]): number {
  let maxW = 0
  for (const child of children) {
    maxW = Math.max(maxW, lane_header_width_u(child.label))
  }
  return maxW
}

function two_line_width_px(label: string): number {
  const words = label.trim().split(/\s+/)
  if (words.length < 2) {
    return estimateTextWidthPx(label, 11.5, false) * 1.04
  }
  let best = Infinity
  for (let split = 1; split < words.length; split += 1) {
    const a = estimateTextWidthPx(
      words.slice(0, split).join(' '),
      11.5,
      false,
    )
    const b = estimateTextWidthPx(words.slice(split).join(' '), 11.5, false)
    best = Math.min(best, Math.max(a, b) * 1.04)
  }
  return best
}

function bar_span_frac(bar: ResolvedShapeNode, span: number): number {
  if (bar.from === undefined || bar.to === undefined) return 0
  return Math.abs(bar.to - bar.from) / span
}

function bar_required_track_u(
  bar: ResolvedShapeNode,
  span: number,
  maxTrack: number,
): number {
  const frac = bar_span_frac(bar, span)
  if (!bar.label || frac < MIN_LABEL_DRIVE_FRAC) return 0
  const singlePx = estimateTextWidthPx(bar.label, 13.5, false) * 1.1 + 16
  const singleU = singlePx / frac / UNIT
  if (singleU <= maxTrack) return snapHalf(singleU)
  const twoPx = two_line_width_px(bar.label) + 16
  return Math.min(maxTrack, snapHalf(twoPx / frac / UNIT))
}

function tick_required_track_u(
  ticks: readonly string[] | undefined,
): number {
  if (!ticks || ticks.length < 2) return 0
  let maxTickPx = 0
  for (const tick of ticks) {
    maxTickPx = Math.max(maxTickPx, estimateTextWidthPx(tick, 10.5, false))
  }
  return snapHalf(((maxTickPx + 14) * (ticks.length - 1)) / UNIT)
}

function base_track_width(ticks: readonly string[] | undefined): number {
  const segs = ticks && ticks.length >= 2 ? ticks.length - 1 : 0
  return Math.max(
    MIN_TRACK_WIDTH,
    Math.max(segs, 4) * 5,
    tick_required_track_u(ticks),
  )
}

function compute_track_width(
  node: ResolvedContainerNode,
  ticks: readonly string[] | undefined,
  headerW: number,
  bars: readonly ResolvedShapeNode[],
  span: number,
): number {
  const offset = headerW > 0 ? headerW + HEADER_GAP : 0
  if (node.size) return Math.max(4, node.size[0] - offset)
  const maxTrack = Math.max(
    MIN_TRACK_WIDTH,
    Math.min(MAX_TRACK_WIDTH, MAX_TOTAL_LANES_WIDTH - offset),
  )
  let target = base_track_width(ticks)
  for (const bar of bars) {
    target = Math.max(target, bar_required_track_u(bar, span, maxTrack))
  }
  return Math.max(MIN_TRACK_WIDTH, Math.min(maxTrack, target))
}

interface _PlacedBar {
  x: number
  w: number
  readonly h: number
  readonly row: number
  readonly isSpan: boolean
  readonly measured: MeasuredNode
}

function map_bar_horizontal(
  bar: ResolvedShapeNode,
  scale: _Scale,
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

function assign_sub_row(rowEnds: number[], x: number, w: number): number {
  for (let r = 0; r < rowEnds.length; r += 1) {
    if ((rowEnds[r] ?? -Infinity) <= x + 0.01) {
      rowEnds[r] = x + w
      return r
    }
  }
  rowEnds.push(x + w)
  return rowEnds.length - 1
}

function separate_row_seams(rowItems: _PlacedBar[]): void {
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

function group_spans_by_row(
  placed: readonly _PlacedBar[],
): Map<number, _PlacedBar[]> {
  const byRow = new Map<number, _PlacedBar[]>()
  for (const item of placed) {
    if (!item.isSpan) continue
    const list = byRow.get(item.row) ?? []
    list.push(item)
    byRow.set(item.row, list)
  }
  return byRow
}

function separate_contiguous_bar_seams(
  placed: readonly _PlacedBar[],
): void {
  for (const rowItems of group_spans_by_row(placed).values()) {
    if (rowItems.length > 1) separate_row_seams(rowItems)
  }
}

function place_lane_children(
  lane: ResolvedContainerNode,
  scale: _Scale,
  ctx: MeasureContext,
): { children: MeasuredChild[]; height: number } {
  const rowEnds: number[] = []
  const placed: _PlacedBar[] = []
  for (const child of lane.children) {
    const measured = ctx.measure(child, false)
    const isSpan = is_timeline_span_node(child)
    const span = isSpan
      ? map_bar_horizontal(child, scale)
      : { x: scale.trackX, w: measured.w }
    const row = assign_sub_row(rowEnds, span.x, span.w)
    placed.push({
      x: span.x,
      w: span.w,
      h: measured.h,
      row,
      isSpan,
      measured,
    })
  }
  separate_contiguous_bar_seams(placed)
  return finalize_lane_rows(placed, rowEnds.length)
}

function compute_row_metrics(
  placed: readonly _PlacedBar[],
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

function finalize_lane_rows(
  placed: readonly _PlacedBar[],
  rowCount: number,
): { children: MeasuredChild[]; height: number } {
  const { rowY, totalH } = compute_row_metrics(placed, rowCount)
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

function build_lane_header(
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

function build_axis_spec(
  node: ResolvedContainerNode,
  scale: _Scale,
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

function measure_lane_entry(
  child: ResolvedNode,
  y: number,
  scale: _Scale,
  headerW: number,
  ctx: MeasureContext,
): {
  placed: MeasuredChild
  height: number
  header?: LaneHeaderSpec
} {
  if (child.nodeType === 'container' && child.layout === 'lane') {
    const { children, height } = place_lane_children(child, scale, ctx)
    const measured: MeasuredNode = {
      node: child,
      w: scale.trackX + scale.trackW,
      h: height,
      children,
    }
    const header = build_lane_header(child, y, height, headerW)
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

function layout_lanes_rows(
  node: ResolvedContainerNode,
  scale: _Scale,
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
    const entry = measure_lane_entry(child, cursorY, scale, headerW, ctx)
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
  collect_bars(node, bars)
  const { domainMin, domainMax } = compute_domain(node.ticks, bars)
  const span = Math.max(0.001, domainMax - domainMin)
  const headerW = measure_header_width(node.children)
  const trackX = headerW > 0 ? headerW + HEADER_GAP : 0
  const trackW = compute_track_width(node, node.ticks, headerW, bars, span)
  const scale: _Scale = { domainMin, span, trackX, trackW }
  const pairGaps = buildLabeledPairGaps(node.children, ctx.wires, false)
  const { children, headers, endY } = layout_lanes_rows(
    node,
    scale,
    headerW,
    gap,
    pairGaps,
    ctx,
  )
  const axisY = endY > 0 ? endY + 0.75 : 0.75
  const totalH = axisY + AXIS_HEIGHT
  const axisMark = build_axis_spec(node, scale, axisY)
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
  collect_bars(node, bars)
  const { domainMin, domainMax } = compute_domain(undefined, bars)
  const span = Math.max(0.001, domainMax - domainMin)
  const headerW = lane_header_width_u(node.label)
  const trackX = headerW > 0 ? headerW + HEADER_GAP : 0
  const trackW = compute_track_width(node, undefined, headerW, bars, span)
  const scale: _Scale = { domainMin, span, trackX, trackW }
  const { children, height } = place_lane_children(node, scale, ctx)
  const header = build_lane_header(node, 0, height, headerW)
  return {
    node,
    w: trackX + trackW,
    h: height,
    children,
    meta: { laneHeaders: header ? [header] : [] },
  }
}
