/**
 * Multi-column `grid` container layout supporting `cols`, `gap`,
 * `colGap`/`rowGap`, explicit 1-based sparse `row`/`col` placement, child
 * `colSpan`/`rowSpan`, per-cell `align`, automatic track sizing, and
 * labeled-wire column/row gutter expansion.
 */

import type {
  Align,
  ResolvedContainerNode,
  ResolvedNode,
  ResolvedWire,
} from '#src/ir'

import type { MeasureContext, MeasuredChild, MeasuredNode } from './types'
import { requiredLabelGap } from './wire-gap'

const DEFAULT_COLS = 2
const DEFAULT_GAP = 2

interface _GridCell {
  readonly measured: MeasuredNode
  readonly row: number
  readonly col: number
  readonly rowSpan: number
  readonly colSpan: number
}

interface _GridMetrics {
  readonly colW: readonly number[]
  readonly rowH: readonly number[]
  readonly colGaps: readonly number[]
  readonly rowGaps: readonly number[]
  readonly colX: readonly number[]
  readonly rowY: readonly number[]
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

function find_slot_in_col(
  occupied: ReadonlySet<string>,
  col: number,
  rowSpan: number,
  colSpan: number,
): { row: number; col: number } {
  for (let row = 0; row < 10_000; row += 1) {
    if (block_fits(occupied, row, col, rowSpan, colSpan)) {
      return { row, col }
    }
  }
  return { row: 0, col }
}

function find_slot_in_row(
  occupied: ReadonlySet<string>,
  row: number,
  cols: number,
  rowSpan: number,
  colSpan: number,
): { row: number; col: number } | undefined {
  const maxCol = cols - colSpan
  for (let col = 0; col <= maxCol; col += 1) {
    if (block_fits(occupied, row, col, rowSpan, colSpan)) {
      return { row, col }
    }
  }
  return undefined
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

function parse_pinned_index(
  value: number | undefined,
  max?: number,
): number | undefined {
  if (value === undefined) return undefined
  const idx = Math.max(0, Math.floor(value) - 1)
  return max === undefined ? idx : Math.min(max, idx)
}

function resolve_row_slot(
  occupied: ReadonlySet<string>,
  expRow: number,
  cols: number,
  rowSpan: number,
  colSpan: number,
): { row: number; col: number } {
  return (
    find_slot_in_row(occupied, expRow, cols, rowSpan, colSpan) ??
    find_slot(occupied, cols, rowSpan, colSpan)
  )
}

function resolve_pinned_slot(
  child: ResolvedNode,
  occupied: ReadonlySet<string>,
  cols: number,
  rowSpan: number,
  colSpan: number,
): { row: number; col: number } {
  const expRow = parse_pinned_index(child.row)
  const expCol = parse_pinned_index(child.col, Math.max(0, cols - colSpan))
  if (expRow !== undefined && expCol !== undefined) {
    return { row: expRow, col: expCol }
  }
  if (expCol !== undefined) {
    return find_slot_in_col(occupied, expCol, rowSpan, colSpan)
  }
  if (expRow !== undefined) {
    return resolve_row_slot(occupied, expRow, cols, rowSpan, colSpan)
  }
  return find_slot(occupied, cols, rowSpan, colSpan)
}

function is_pinned_child(child: ResolvedNode): boolean {
  return child.row !== undefined || child.col !== undefined
}

function place_single_child(
  child: ResolvedNode,
  cols: number,
  occupied: Set<string>,
  ctx: MeasureContext,
): _GridCell {
  const measured = ctx.measure(child, false)
  const colSpan = clamp_span(child.colSpan, cols)
  const rowSpan = Math.max(1, Math.floor(child.rowSpan ?? 1))
  const { row, col } = resolve_pinned_slot(
    child,
    occupied,
    cols,
    rowSpan,
    colSpan,
  )
  mark_occupied(occupied, row, col, rowSpan, colSpan)
  return { measured, row, col, rowSpan, colSpan }
}

function place_cells(
  node: ResolvedContainerNode,
  cols: number,
  ctx: MeasureContext,
): { cells: _GridCell[]; rowCount: number } {
  const occupied = new Set<string>()
  const placed = new Map<number, _GridCell>()
  const order = [
    ...node.children
      .map((c, idx) => ({ c, idx }))
      .filter((e) => is_pinned_child(e.c)),
    ...node.children
      .map((c, idx) => ({ c, idx }))
      .filter((e) => !is_pinned_child(e.c)),
  ]
  let rowCount = 0
  for (const { c, idx } of order) {
    const cell = place_single_child(c, cols, occupied, ctx)
    placed.set(idx, cell)
    rowCount = Math.max(rowCount, cell.row + cell.rowSpan)
  }
  const cells = node.children.map((_, idx) => placed.get(idx)!)
  return { cells, rowCount }
}

function collect_descendant_ids(
  node: ResolvedNode,
  out: Set<string>,
): void {
  out.add(node.scopedId)
  for (const child of node.children) collect_descendant_ids(child, out)
}

function build_cell_lookup(
  cells: readonly _GridCell[],
): Map<string, _GridCell> {
  const map = new Map<string, _GridCell>()
  for (const cell of cells) {
    const ids = new Set<string>()
    collect_descendant_ids(cell.measured.node, ids)
    for (const id of ids) map.set(id, cell)
  }
  return map
}

function set_gutter_min(
  gaps: number[],
  index: number,
  needed: number,
): void {
  if (index >= 0 && index < gaps.length) {
    gaps[index] = Math.max(gaps[index] ?? 0, needed)
  }
}

function bump_adjacent_gutter(
  gaps: number[],
  aStart: number,
  aSpan: number,
  bStart: number,
  bSpan: number,
  needed: number,
): void {
  const aEnd = aStart + aSpan - 1
  const bEnd = bStart + bSpan - 1
  if (bStart === aEnd + 1) set_gutter_min(gaps, aEnd, needed)
  else if (aStart === bEnd + 1) set_gutter_min(gaps, bEnd, needed)
}

function expand_gutter_for_wire(
  wire: ResolvedWire,
  cellByNode: ReadonlyMap<string, _GridCell>,
  colGaps: number[],
  rowGaps: number[],
): void {
  if (!wire.label) return
  const ca = cellByNode.get(wire.from.nodeId)
  const cb = cellByNode.get(wire.to.nodeId)
  if (!ca || !cb || ca === cb) return
  bump_adjacent_gutter(
    colGaps,
    ca.col,
    ca.colSpan,
    cb.col,
    cb.colSpan,
    requiredLabelGap(wire.label, true),
  )
  bump_adjacent_gutter(
    rowGaps,
    ca.row,
    ca.rowSpan,
    cb.row,
    cb.rowSpan,
    requiredLabelGap(wire.label, false),
  )
}

function compute_grid_gaps(
  cells: readonly _GridCell[],
  cols: number,
  rowCount: number,
  baseColGap: number,
  baseRowGap: number,
  wires: readonly ResolvedWire[],
): { readonly colGaps: number[]; readonly rowGaps: number[] } {
  const colGaps = Array.from(
    { length: Math.max(0, cols - 1) },
    () => baseColGap,
  )
  const rowGaps = Array.from(
    { length: Math.max(0, rowCount - 1) },
    () => baseRowGap,
  )
  const cellByNode = build_cell_lookup(cells)
  for (const wire of wires) {
    expand_gutter_for_wire(wire, cellByNode, colGaps, rowGaps)
  }
  return { colGaps, rowGaps }
}

function span_sum(
  tracks: readonly number[],
  gaps: readonly number[],
  start: number,
  span: number,
): number {
  let sum = 0
  for (let i = 0; i < span; i += 1) {
    sum += tracks[start + i] ?? 0
    if (i < span - 1) sum += gaps[start + i] ?? 0
  }
  return sum
}

function expand_tracks(
  tracks: number[],
  gaps: readonly number[],
  start: number,
  span: number,
  needed: number,
): void {
  const deficit = needed - span_sum(tracks, gaps, start, span)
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

function size_tracks(
  cells: readonly _GridCell[],
  cols: number,
  rowCount: number,
  colGaps: readonly number[],
  rowGaps: readonly number[],
): { colW: number[]; rowH: number[] } {
  const colW = Array.from({ length: cols }, () => 0)
  const rowH = Array.from({ length: rowCount }, () => 0)
  for (const cell of cells) apply_single_cell(cell, colW, rowH)
  for (const cell of cells) {
    if (cell.colSpan > 1) {
      expand_tracks(colW, colGaps, cell.col, cell.colSpan, cell.measured.w)
    }
    if (cell.rowSpan > 1) {
      expand_tracks(rowH, rowGaps, cell.row, cell.rowSpan, cell.measured.h)
    }
  }
  return { colW, rowH }
}

function track_offsets(
  tracks: readonly number[],
  gaps: readonly number[],
): number[] {
  const offsets: number[] = []
  let cursor = 0
  for (let i = 0; i < tracks.length; i += 1) {
    offsets.push(cursor)
    cursor += (tracks[i] ?? 0) + (gaps[i] ?? 0)
  }
  return offsets
}

function total_track_size(
  tracks: readonly number[],
  gaps: readonly number[],
): number {
  return tracks.length === 0 ? 0 : span_sum(tracks, gaps, 0, tracks.length)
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
  metrics: _GridMetrics,
  gridAlign: Align,
): MeasuredChild {
  const align = cell.measured.node.align ?? gridAlign
  const cellW = span_sum(
    metrics.colW,
    metrics.colGaps,
    cell.col,
    cell.colSpan,
  )
  const cellH = span_sum(
    metrics.rowH,
    metrics.rowGaps,
    cell.row,
    cell.rowSpan,
  )
  const baseX = metrics.colX[cell.col] ?? 0
  const baseY = metrics.rowY[cell.row] ?? 0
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

function resolve_grid_gaps(node: ResolvedContainerNode): {
  readonly baseColGap: number
  readonly baseRowGap: number
} {
  const gap = node.gap ?? DEFAULT_GAP
  return {
    baseColGap: node.colGap ?? gap,
    baseRowGap: node.rowGap ?? gap,
  }
}

function resolve_grid_config(node: ResolvedContainerNode): {
  readonly cols: number
  readonly baseColGap: number
  readonly baseRowGap: number
  readonly align: Align
} {
  return {
    cols: Math.max(1, Math.floor(node.cols ?? DEFAULT_COLS)),
    ...resolve_grid_gaps(node),
    align: node.align ?? 'start',
  }
}

/**
 * Measures a `grid` container with auto-placed or explicitly pinned
 * (`row`/`col`) cells, spans, per-cell alignment, track sizing, and
 * labeled-wire gutter expansion.
 */
export function measureGrid(
  node: ResolvedContainerNode,
  ctx: MeasureContext,
): MeasuredNode {
  const { cols, baseColGap, baseRowGap, align } = resolve_grid_config(node)
  const { cells, rowCount } = place_cells(node, cols, ctx)
  const { colGaps, rowGaps } = compute_grid_gaps(
    cells,
    cols,
    rowCount,
    baseColGap,
    baseRowGap,
    ctx.wires,
  )
  const { colW, rowH } = size_tracks(
    cells,
    cols,
    rowCount,
    colGaps,
    rowGaps,
  )
  const metrics: _GridMetrics = {
    colW,
    rowH,
    colGaps,
    rowGaps,
    colX: track_offsets(colW, colGaps),
    rowY: track_offsets(rowH, rowGaps),
  }
  const children = cells.map((cell) =>
    build_grid_child(cell, metrics, align),
  )
  const { w, h } = grid_final_size(
    node.size,
    total_track_size(colW, colGaps),
    total_track_size(rowH, rowGaps),
  )
  return { node, w, h, children }
}
