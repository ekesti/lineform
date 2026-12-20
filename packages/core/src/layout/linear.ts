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

const DEFAULT_GAP = 2
const DEFAULT_WRAP_LIMIT = 24

interface LineItem {
  readonly measured: MeasuredNode
  readonly main: number
  readonly cross: number
}

interface Line {
  readonly items: readonly LineItem[]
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

function flushLine(items: LineItem[], gap: number): Line {
  let mainSum = 0
  let crossMax = 0
  for (const item of items) {
    mainSum += item.main
    crossMax = Math.max(crossMax, item.cross)
  }
  const totalMain =
    items.length > 1 ? mainSum + gap * (items.length - 1) : mainSum
  return { items, mainSum: totalMain, crossMax }
}

function canFitInLine(
  currLen: number,
  currMain: number,
  itemMain: number,
  gap: number,
  limit: number,
): boolean {
  if (currLen === 0) return true
  return currMain + gap + itemMain <= limit
}

function buildWrappedLines(
  items: readonly LineItem[],
  gap: number,
  limit: number,
): Line[] {
  const lines: Line[] = []
  let bucket: LineItem[] = []
  let currMain = 0
  for (const item of items) {
    if (!canFitInLine(bucket.length, currMain, item.main, gap, limit)) {
      lines.push(flushLine(bucket, gap))
      bucket = []
      currMain = 0
    }
    currMain += (bucket.length > 0 ? gap : 0) + item.main
    bucket.push(item)
  }
  if (bucket.length > 0) lines.push(flushLine(bucket, gap))
  return lines
}

function buildLines(
  node: ResolvedContainerNode,
  items: readonly LineItem[],
  isRow: boolean,
  gap: number,
): Line[] {
  if (items.length === 0) return []
  if (!node.wrap) return [flushLine([...items], gap)]
  return buildWrappedLines(items, gap, wrapLimit(node, isRow))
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
  gap: number,
): { start: number; stepGap: number } {
  const extra = Math.max(0, containerMain - line.mainSum)
  if (justify === 'center') return { start: extra / 2, stepGap: gap }
  if (justify === 'end') return { start: extra, stepGap: gap }
  if (justify === 'between' && line.items.length > 1) {
    return { start: 0, stepGap: gap + extra / (line.items.length - 1) }
  }
  return { start: 0, stepGap: gap }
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
  const { start, stepGap } = justifyParams(
    cfg.justify,
    cfg.containerMain,
    line,
    cfg.gap,
  )
  const stretch = cfg.align === 'stretch'
  let cursor = start
  const out: MeasuredChild[] = []
  for (const item of line.items) {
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
    cursor += item.main + stepGap
  }
  return out
}

function measureItems(
  node: ResolvedContainerNode,
  isRow: boolean,
  ctx: MeasureContext,
): LineItem[] {
  return node.children.map((child) => {
    const measured = ctx.measure(child, false)
    const { main, cross } = dimsFor(measured, isRow)
    return { measured, main, cross }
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
  const items = measureItems(node, isRow, ctx)
  const lines = buildLines(node, items, isRow, gap)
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
