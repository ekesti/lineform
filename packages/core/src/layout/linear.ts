/**
 * Linear `row` and `col` container layout with `gap`, `align`, `justify`,
 * and optional `wrap`.
 */

import type {
  Align,
  Justify,
  ResolvedContainerNode,
} from '#src/ir/index.ts'

import type {
  MeasureContext,
  MeasuredChild,
  MeasuredNode,
} from './types.ts'
import { buildLabeledPairGaps, pairGapBetween } from './wire-gap.ts'

const DEFAULT_GAP = 2
const DEFAULT_WRAP_LIMIT = 24

interface LineItem {
  readonly index: number
  readonly measured: MeasuredNode
  readonly main: number
  readonly cross: number
}

interface Line {
  readonly items: readonly LineItem[]
  readonly gaps: readonly number[]
  readonly mainSum: number
  readonly crossMax: number
}

function dimsFor(
  measured: MeasuredNode,
  isRow: boolean,
): { main: number; cross: number } {
  return isRow
    ? { main: measured.w, cross: measured.h }
    : { main: measured.h, cross: measured.w }
}

function wrapLimit(node: ResolvedContainerNode, isRow: boolean): number {
  if (node.size) return isRow ? node.size[0] : node.size[1]
  return node.cols ? node.cols * 6 : DEFAULT_WRAP_LIMIT
}

function computeLineGaps(
  items: readonly LineItem[],
  gap: number,
  pairGaps: ReadonlyMap<string, number>,
): number[] {
  const gaps: number[] = []
  for (let i = 0; i < items.length - 1; i += 1) {
    const a = items[i]
    const b = items[i + 1]
    if (a && b) gaps.push(pairGapBetween(a.index, b.index, gap, pairGaps))
  }
  return gaps
}

function flushLine(
  items: LineItem[],
  gap: number,
  pairGaps: ReadonlyMap<string, number>,
): Line {
  const gaps = computeLineGaps(items, gap, pairGaps)
  let mainSum = 0
  let crossMax = 0
  for (const item of items) {
    mainSum += item.main
    crossMax = Math.max(crossMax, item.cross)
  }
  for (const g of gaps) mainSum += g
  return { items, gaps, mainSum, crossMax }
}

function canFitInLine(
  currLen: number,
  currMain: number,
  itemMain: number,
  nextGap: number,
  limit: number,
): boolean {
  if (currLen === 0) return true
  return currMain + nextGap + itemMain <= limit
}

function nextBucketGap(
  bucket: readonly LineItem[],
  item: LineItem,
  gap: number,
  pairGaps: ReadonlyMap<string, number>,
): number {
  const prev = bucket.at(-1)
  if (!prev) return 0
  return pairGapBetween(prev.index, item.index, gap, pairGaps)
}

function buildWrappedLines(
  items: readonly LineItem[],
  gap: number,
  limit: number,
  pairGaps: ReadonlyMap<string, number>,
): Line[] {
  const lines: Line[] = []
  let bucket: LineItem[] = []
  let currMain = 0
  for (const item of items) {
    const stepGap = nextBucketGap(bucket, item, gap, pairGaps)
    if (!canFitInLine(bucket.length, currMain, item.main, stepGap, limit)) {
      lines.push(flushLine(bucket, gap, pairGaps))
      bucket = []
      currMain = 0
    }
    const addedGap = nextBucketGap(bucket, item, gap, pairGaps)
    currMain += addedGap + item.main
    bucket.push(item)
  }
  if (bucket.length > 0) lines.push(flushLine(bucket, gap, pairGaps))
  return lines
}

function buildLines(
  node: ResolvedContainerNode,
  items: readonly LineItem[],
  isRow: boolean,
  gap: number,
  pairGaps: ReadonlyMap<string, number>,
): Line[] {
  if (items.length === 0) return []
  if (!node.wrap) return [flushLine([...items], gap, pairGaps)]
  return buildWrappedLines(items, gap, wrapLimit(node, isRow), pairGaps)
}

function alignOffset(
  align: Align,
  lineCross: number,
  itemCross: number,
): number {
  if (align === 'center') return (lineCross - itemCross) / 2
  if (align === 'end') return lineCross - itemCross
  return 0
}

function justifyParams(
  justify: Justify,
  containerMain: number,
  line: Line,
): { start: number; extraGap: number } {
  const extra = Math.max(0, containerMain - line.mainSum)
  if (justify === 'center') return { start: extra / 2, extraGap: 0 }
  if (justify === 'end') return { start: extra, extraGap: 0 }
  if (justify === 'between' && line.items.length > 1) {
    return { start: 0, extraGap: extra / (line.items.length - 1) }
  }
  return { start: 0, extraGap: 0 }
}

function makeChildPlacement(
  item: LineItem,
  mainPos: number,
  crossPos: number,
  lineCross: number,
  isRow: boolean,
  stretch: boolean,
): MeasuredChild {
  const x = isRow ? mainPos : crossPos
  const y = isRow ? crossPos : mainPos
  const base: MeasuredChild = {
    node: item.measured.node,
    x,
    y,
    measured: item.measured,
  }
  if (!stretch) return base
  return isRow ? { ...base, h: lineCross } : { ...base, w: lineCross }
}

interface PlaceLineConfig {
  readonly isRow: boolean
  readonly align: Align
  readonly justify: Justify
  readonly containerMain: number
  readonly gap: number
}

function placeLine(
  line: Line,
  crossOffset: number,
  cfg: PlaceLineConfig,
): MeasuredChild[] {
  const { start, extraGap } = justifyParams(
    cfg.justify,
    cfg.containerMain,
    line,
  )
  const stretch = cfg.align === 'stretch'
  let cursor = start
  const out: MeasuredChild[] = []
  for (let i = 0; i < line.items.length; i += 1) {
    const item = line.items[i]
    if (!item) continue
    const cross =
      crossOffset + alignOffset(cfg.align, line.crossMax, item.cross)
    out.push(
      makeChildPlacement(
        item,
        cursor,
        cross,
        line.crossMax,
        cfg.isRow,
        stretch,
      ),
    )
    const stepGap = (line.gaps[i] ?? cfg.gap) + extraGap
    cursor += item.main + stepGap
  }
  return out
}

function measureItems(
  node: ResolvedContainerNode,
  isRow: boolean,
  ctx: MeasureContext,
): LineItem[] {
  return node.children.map((child, index) => {
    const measured = ctx.measure(child, false)
    const { main, cross } = dimsFor(measured, isRow)
    return { index, measured, main, cross }
  })
}

function explicitAxisDims(
  explicitSize: readonly [number, number] | undefined,
  isRow: boolean,
): { expMain: number; expCross: number } {
  if (!explicitSize) return { expMain: 0, expCross: 0 }
  return isRow
    ? { expMain: explicitSize[0], expCross: explicitSize[1] }
    : { expMain: explicitSize[1], expCross: explicitSize[0] }
}

function computeTotals(
  lines: readonly Line[],
  gap: number,
  explicitSize: readonly [number, number] | undefined,
  isRow: boolean,
): { totalMain: number; totalCross: number } {
  let maxMain = 0
  let sumCross = 0
  for (const line of lines) {
    maxMain = Math.max(maxMain, line.mainSum)
    sumCross += line.crossMax
  }
  const naturalCross = sumCross + gap * Math.max(0, lines.length - 1)
  const { expMain, expCross } = explicitAxisDims(explicitSize, isRow)
  return {
    totalMain: Math.max(maxMain, expMain),
    totalCross: Math.max(naturalCross, expCross),
  }
}

function placeAllLines(
  lines: readonly Line[],
  cfg: PlaceLineConfig,
): MeasuredChild[] {
  const children: MeasuredChild[] = []
  let crossCursor = 0
  for (const line of lines) {
    children.push(...placeLine(line, crossCursor, cfg))
    crossCursor += line.crossMax + cfg.gap
  }
  return children
}

function linearBounds(
  totalMain: number,
  totalCross: number,
  isRow: boolean,
): { w: number; h: number } {
  return isRow
    ? { w: totalMain, h: totalCross }
    : { w: totalCross, h: totalMain }
}

/**
 * Measures a `row` or `col` linear container and positions its children.
 */
export function measureLinear(
  node: ResolvedContainerNode,
  ctx: MeasureContext,
): MeasuredNode {
  const isRow = node.layout === 'row'
  const gap = node.gap ?? DEFAULT_GAP
  const pairGaps = buildLabeledPairGaps(node.children, ctx.wires, isRow)
  const items = measureItems(node, isRow, ctx)
  const lines = buildLines(node, items, isRow, gap, pairGaps)
  const { totalMain, totalCross } = computeTotals(
    lines,
    gap,
    node.size,
    isRow,
  )
  const children = placeAllLines(lines, {
    isRow,
    align: node.align ?? 'center',
    justify: node.justify ?? 'start',
    containerMain: totalMain,
    gap,
  })
  return { node, ...linearBounds(totalMain, totalCross, isRow), children }
}
