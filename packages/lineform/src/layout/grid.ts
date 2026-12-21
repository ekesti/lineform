/**
 * Multi-column `grid` container layout supporting `cols`, `gap`, child
 * `colSpan`/`rowSpan`, and automatic track sizing.
 */

import type { Align, ResolvedContainerNode } from '#src/ir'

import type { MeasureContext, MeasuredChild, MeasuredNode } from './types'

const DEFAULT_COLS = 2
const DEFAULT_GAP = 2

interface _GridCell {
  readonly measured: MeasuredNode
  readonly row: number
  readonly col: number
  readonly rowSpan: number
  readonly colSpan: number
}

function clamp_span(value: number | undefined, max: number): number {
  const raw = Math.max(1, Math.floor(value ?? 1))
  return Math.min(raw, max)
}

function cell_key(row: number, col: number): string {
  return `${row}:${col}`
}

function block_fits(
  occupied: ReadonlySet<string>,
  row: number,
  col: number,
  rowSpan: number,
  colSpan: number,
): boolean {
  for (let dr = 0; dr < rowSpan; dr += 1) {
    for (let dc = 0; dc < colSpan; dc += 1) {
      if (occupied.has(cell_key(row + dr, col + dc))) return false
    }
  }
  return true
}

function mark_occupied(
  occupied: Set<string>,
  row: number,
  col: number,
  rowSpan: number,
  colSpan: number,
): void {
  for (let dr = 0; dr < rowSpan; dr += 1) {
    for (let dc = 0; dc < colSpan; dc += 1) {
      occupied.add(cell_key(row + dr, col + dc))
    }
  }
}

function find_slot(
  occupied: ReadonlySet<string>,
  cols: number,
  rowSpan: number,
  colSpan: number,
): { row: number; col: number } {
  const maxCol = cols - colSpan
  for (let row = 0; row < 10_000; row += 1) {
    for (let col = 0; col <= maxCol; col += 1) {
      if (block_fits(occupied, row, col, rowSpan, colSpan)) {
        return { row, col }
      }
    }
  }
  return { row: 0, col: 0 }
}

function place_cells(
  node: ResolvedContainerNode,
  cols: number,
  ctx: MeasureContext,
): { cells: _GridCell[]; rowCount: number } {
  const occupied = new Set<string>()
  const cells: _GridCell[] = []
  let rowCount = 0
  for (const child of node.children) {
    const measured = ctx.measure(child, false)
    const colSpan = clamp_span(child.colSpan, cols)
    const rowSpan = Math.max(1, Math.floor(child.rowSpan ?? 1))
    const { row, col } = find_slot(occupied, cols, rowSpan, colSpan)
    mark_occupied(occupied, row, col, rowSpan, colSpan)
    cells.push({ measured, row, col, rowSpan, colSpan })
    rowCount = Math.max(rowCount, row + rowSpan)
  }
  return { cells, rowCount }
}

function span_sum(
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

function expand_tracks(
  tracks: number[],
  start: number,
  span: number,
  needed: number,
  gap: number,
): void {
  const current = span_sum(tracks, start, span, gap)
  const deficit = needed - current
  if (deficit <= 0) return
  const add = deficit / span
  for (let i = 0; i < span; i += 1) {
    tracks[start + i] = (tracks[start + i] ?? 0) + add
  }
}

function apply_single_cell(
  cell: _GridCell,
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

function apply_single_span_sizes(
  cells: readonly _GridCell[],
  colW: number[],
  rowH: number[],
): void {
  for (const cell of cells) {
    apply_single_cell(cell, colW, rowH)
  }
}

function apply_multi_span_sizes(
  cells: readonly _GridCell[],
  colW: number[],
  rowH: number[],
  gap: number,
): void {
  for (const cell of cells) {
    if (cell.colSpan > 1) {
      expand_tracks(colW, cell.col, cell.colSpan, cell.measured.w, gap)
    }
    if (cell.rowSpan > 1) {
      expand_tracks(rowH, cell.row, cell.rowSpan, cell.measured.h, gap)
    }
  }
}

function size_tracks(
  cells: readonly _GridCell[],
  cols: number,
  rowCount: number,
  gap: number,
): { colW: number[]; rowH: number[] } {
  const colW = Array.from({ length: cols }, () => 0)
  const rowH = Array.from({ length: rowCount }, () => 0)
  apply_single_span_sizes(cells, colW, rowH)
  apply_multi_span_sizes(cells, colW, rowH, gap)
  return { colW, rowH }
}

function track_offsets(tracks: readonly number[], gap: number): number[] {
  const offsets: number[] = []
  let cursor = 0
  for (const size of tracks) {
    offsets.push(cursor)
    cursor += size + gap
  }
  return offsets
}

function total_track_size(tracks: readonly number[], gap: number): number {
  if (tracks.length === 0) return 0
  let sum = 0
  for (const size of tracks) sum += size
  return sum + gap * (tracks.length - 1)
}

function align_in_cell(
  align: Align,
  cellSize: number,
  itemSize: number,
): number {
  if (align === 'center') return (cellSize - itemSize) / 2
  if (align === 'end') return cellSize - itemSize
  return 0
}

function build_grid_child(
  cell: _GridCell,
  colX: readonly number[],
  rowY: readonly number[],
  colW: readonly number[],
  rowH: readonly number[],
  gap: number,
  align: Align,
): MeasuredChild {
  const cellW = span_sum(colW, cell.col, cell.colSpan, gap)
  const cellH = span_sum(rowH, cell.row, cell.rowSpan, gap)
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
    x: baseX + align_in_cell(align, cellW, cell.measured.w),
    y: baseY + align_in_cell(align, cellH, cell.measured.h),
    measured: cell.measured,
  }
}

function grid_final_size(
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
  const { cells, rowCount } = place_cells(node, cols, ctx)
  const { colW, rowH } = size_tracks(cells, cols, rowCount, gap)
  const colX = track_offsets(colW, gap)
  const rowY = track_offsets(rowH, gap)
  const children = cells.map((cell) =>
    build_grid_child(cell, colX, rowY, colW, rowH, gap, align),
  )
  const { w, h } = grid_final_size(
    node.size,
    total_track_size(colW, gap),
    total_track_size(rowH, gap),
  )
  return { node, w, h, children }
}
