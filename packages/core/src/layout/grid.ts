/**
 * Multi-column `grid` container layout supporting `cols`, `gap`, child
 * `colSpan`/`rowSpan`, and automatic track sizing.
 */

import type { Align, ResolvedContainerNode } from '#src/ir/index.ts'

import type {
  MeasureContext,
  MeasuredChild,
  MeasuredNode,
} from './types.ts'

const DEFAULT_COLS = 2
const DEFAULT_GAP = 2

interface GridCell {
  readonly measured: MeasuredNode
  readonly row: number
  readonly col: number
  readonly rowSpan: number
  readonly colSpan: number
}

function clampSpan(value: number | undefined, max: number): number {
  const raw = Math.max(1, Math.floor(value ?? 1))
  return Math.min(raw, max)
}

function cellKey(row: number, col: number): string {
  return `${row}:${col}`
}

function blockFits(
  occupied: ReadonlySet<string>,
  row: number,
  col: number,
  rowSpan: number,
  colSpan: number,
): boolean {
  for (let dr = 0; dr < rowSpan; dr += 1) {
    for (let dc = 0; dc < colSpan; dc += 1) {
      if (occupied.has(cellKey(row + dr, col + dc))) return false
    }
  }
  return true
}

function markOccupied(
  occupied: Set<string>,
  row: number,
  col: number,
  rowSpan: number,
  colSpan: number,
): void {
  for (let dr = 0; dr < rowSpan; dr += 1) {
    for (let dc = 0; dc < colSpan; dc += 1) {
      occupied.add(cellKey(row + dr, col + dc))
    }
  }
}

function findSlot(
  occupied: ReadonlySet<string>,
  cols: number,
  rowSpan: number,
  colSpan: number,
): { row: number; col: number } {
  const maxCol = cols - colSpan
  for (let row = 0; row < 10_000; row += 1) {
    for (let col = 0; col <= maxCol; col += 1) {
      if (blockFits(occupied, row, col, rowSpan, colSpan)) {
        return { row, col }
      }
    }
  }
  return { row: 0, col: 0 }
}

function placeCells(
  node: ResolvedContainerNode,
  cols: number,
  ctx: MeasureContext,
): { cells: GridCell[]; rowCount: number } {
  const occupied = new Set<string>()
  const cells: GridCell[] = []
  let rowCount = 0
  for (const child of node.children) {
    const measured = ctx.measure(child, false)
    const colSpan = clampSpan(child.colSpan, cols)
    const rowSpan = Math.max(1, Math.floor(child.rowSpan ?? 1))
    const { row, col } = findSlot(occupied, cols, rowSpan, colSpan)
    markOccupied(occupied, row, col, rowSpan, colSpan)
    cells.push({ measured, row, col, rowSpan, colSpan })
    rowCount = Math.max(rowCount, row + rowSpan)
  }
  return { cells, rowCount }
}

function spanSum(
  tracks: readonly number[],
  start: number,
  span: number,
  gap: number,
): number {
  let sum = 0
  for (let i = 0; i < span; i += 1) {
    sum += tracks[start + i] ?? 0
  }
  return sum + gap * Math.max(0, span - 1)
}

function expandTracks(
  tracks: number[],
  start: number,
  span: number,
  needed: number,
  gap: number,
): void {
  const current = spanSum(tracks, start, span, gap)
  const deficit = needed - current
  if (deficit <= 0) return
  const add = deficit / span
  for (let i = 0; i < span; i += 1) {
    tracks[start + i] = (tracks[start + i] ?? 0) + add
  }
}

function applySingleCell(
  cell: GridCell,
  colW: number[],
  rowH: number[],
): void {
  if (cell.colSpan === 1) {
    colW[cell.col] = Math.max(colW[cell.col] ?? 0, cell.measured.w)
  }
  if (cell.rowSpan === 1) {
    rowH[cell.row] = Math.max(rowH[cell.row] ?? 0, cell.measured.h)
  }
}

function applySingleSpanSizes(
  cells: readonly GridCell[],
  colW: number[],
  rowH: number[],
): void {
  for (const cell of cells) {
    applySingleCell(cell, colW, rowH)
  }
}

function applyMultiSpanSizes(
  cells: readonly GridCell[],
  colW: number[],
  rowH: number[],
  gap: number,
): void {
  for (const cell of cells) {
    if (cell.colSpan > 1) {
      expandTracks(colW, cell.col, cell.colSpan, cell.measured.w, gap)
    }
    if (cell.rowSpan > 1) {
      expandTracks(rowH, cell.row, cell.rowSpan, cell.measured.h, gap)
    }
  }
}

function sizeTracks(
  cells: readonly GridCell[],
  cols: number,
  rowCount: number,
  gap: number,
): { colW: number[]; rowH: number[] } {
  const colW = Array.from({ length: cols }, () => 0)
  const rowH = Array.from({ length: rowCount }, () => 0)
  applySingleSpanSizes(cells, colW, rowH)
  applyMultiSpanSizes(cells, colW, rowH, gap)
  return { colW, rowH }
}

function trackOffsets(tracks: readonly number[], gap: number): number[] {
  const offsets: number[] = []
  let cursor = 0
  for (const size of tracks) {
    offsets.push(cursor)
    cursor += size + gap
  }
  return offsets
}

function totalTrackSize(tracks: readonly number[], gap: number): number {
  if (tracks.length === 0) return 0
  let sum = 0
  for (const size of tracks) sum += size
  return sum + gap * (tracks.length - 1)
}

function alignInCell(
  align: Align,
  cellSize: number,
  itemSize: number,
): number {
  if (align === 'center') return (cellSize - itemSize) / 2
  if (align === 'end') return cellSize - itemSize
  return 0
}

function buildGridChild(
  cell: GridCell,
  colX: readonly number[],
  rowY: readonly number[],
  colW: readonly number[],
  rowH: readonly number[],
  gap: number,
  align: Align,
): MeasuredChild {
  const cellW = spanSum(colW, cell.col, cell.colSpan, gap)
  const cellH = spanSum(rowH, cell.row, cell.rowSpan, gap)
  const baseX = colX[cell.col] ?? 0
  const baseY = rowY[cell.row] ?? 0
  if (align === 'stretch') {
    return {
      node: cell.measured.node,
      x: baseX,
      y: baseY,
      w: cellW,
      h: cellH,
      measured: cell.measured,
    }
  }
  return {
    node: cell.measured.node,
    x: baseX + alignInCell(align, cellW, cell.measured.w),
    y: baseY + alignInCell(align, cellH, cell.measured.h),
    measured: cell.measured,
  }
}

function gridFinalSize(
  explicit: readonly [number, number] | undefined,
  naturalW: number,
  naturalH: number,
): { w: number; h: number } {
  return explicit
    ? {
        w: Math.max(explicit[0], naturalW),
        h: Math.max(explicit[1], naturalH),
      }
    : { w: naturalW, h: naturalH }
}

/**
 * Measures a `grid` container with auto-placed cells, spans, and track
 * sizing.
 */
export function measureGrid(
  node: ResolvedContainerNode,
  ctx: MeasureContext,
): MeasuredNode {
  const cols = Math.max(1, Math.floor(node.cols ?? DEFAULT_COLS))
  const gap = node.gap ?? DEFAULT_GAP
  const align = node.align ?? 'center'
  const { cells, rowCount } = placeCells(node, cols, ctx)
  const { colW, rowH } = sizeTracks(cells, cols, rowCount, gap)
  const colX = trackOffsets(colW, gap)
  const rowY = trackOffsets(rowH, gap)
  const children = cells.map((cell) =>
    buildGridChild(cell, colX, rowY, colW, rowH, gap, align),
  )
  const { w, h } = gridFinalSize(
    node.size,
    totalTrackSize(colW, gap),
    totalTrackSize(rowH, gap),
  )
  return { node, w, h, children }
}
