/**
 * Intrinsic leaf shape measurement and grid-unit snapping (`0.5` / `1` grid
 * units) for all Lineform shape kinds.
 */

import type {
  FieldEntry,
  Point,
  ResolvedPortSpec,
  ResolvedShapeNode,
  ShapeKind,
} from '#src/ir'
import { MARGIN, UNIT, badgeWidthPx, estimateTextWidthPx } from '#src/route'

import { measureAxisSize } from './axis'
import type { MeasureContext, MeasuredChild, MeasuredNode } from './types'

const CHAR_WIDTH = 0.43
const MONO_CHAR_WIDTH = 0.5
const NOTE_CHAR_WIDTH = 0.34
const FIELD_CHAR_WIDTH = 0.42
const PORT_SPACING = 0.8
const HREF_EXTRA_W = 0.6
const ICON_EXTRA_W = 1.4
const ISO_EXTRA_PAD_W = 0.5
const DIVIDER_EXTRA_H = 0.35
const CARDS_STACK_PAD = 0.4

/**
 * Default grid-unit height of a `record` header band when labeled.
 */
export const RECORD_HEADER_H = 1.4

/**
 * Default grid-unit height of each field row in a `record` shape.
 */
export const RECORD_ROW_H = 1.1

/**
 * Snaps a positive grid dimension upward to the nearest half grid unit.
 */
export function snapHalf(value: number): number {
  return Math.ceil(value * 2) / 2
}

/**
 * Snaps a positive grid dimension upward to the nearest whole grid unit.
 */
export function snapUnit(value: number): number {
  return Math.ceil(value)
}

/**
 * Estimates text width in grid units for labels and sub-notes.
 */
export function estimateTextWidth(
  text: string | undefined,
  charWidth = CHAR_WIDTH,
): number {
  if (!text) return 0
  let maxLen = 0
  for (const line of text.split('\n')) {
    maxLen = Math.max(maxLen, line.length)
  }
  return maxLen * charWidth
}

function line_count(text: string | undefined): number {
  return text ? text.split('\n').length : 1
}

function count_side_ports(ports: readonly ResolvedPortSpec[]): {
  horiz: number
  vert: number
} {
  let horiz = 0
  let vert = 0
  for (const port of ports) {
    if (port.side === 'n' || port.side === 's') horiz += 1
    else vert += 1
  }
  return { horiz, vert }
}

function port_min_size(ports: readonly ResolvedPortSpec[]): Point {
  if (ports.length === 0) return [0, 0]
  const { horiz, vert } = count_side_ports(ports)
  const w = horiz > 0 ? (horiz + 1) * PORT_SPACING : 0
  const h = vert > 0 ? (vert + 1) * PORT_SPACING : 0
  return [w, h]
}

interface _ShapeBaseMetric {
  readonly minW: number
  readonly minH: number
  readonly padX: number
  readonly noteExtraH: number
}

const SHAPE_METRICS: Record<ShapeKind, _ShapeBaseMetric> = {
  box: { minW: 4, minH: 2, padX: 1.4, noteExtraH: 0.5 },
  plate: { minW: 6, minH: 6, padX: 1.5, noteExtraH: 0.5 },
  store: { minW: 4, minH: 2.5, padX: 1.4, noteExtraH: 0.5 },
  bus: { minW: 6, minH: 1.5, padX: 1.2, noteExtraH: 0.5 },
  chip: { minW: 4, minH: 2.5, padX: 1.5, noteExtraH: 0.5 },
  circle: { minW: 2.5, minH: 2.5, padX: 1.0, noteExtraH: 0.5 },
  bar: { minW: 4, minH: 1.5, padX: 0.8, noteExtraH: 0.75 },
  label: { minW: 2, minH: 1, padX: 0.5, noteExtraH: 0.5 },
  region: { minW: 4, minH: 2, padX: 1.2, noteExtraH: 0.5 },
  diamond: { minW: 5, minH: 3, padX: 1.8, noteExtraH: 0.65 },
  cards: { minW: 4.5, minH: 2.5, padX: 1.4, noteExtraH: 0.5 },
  record: { minW: 5, minH: 2.5, padX: 1.6, noteExtraH: 0.5 },
  packet: { minW: 12, minH: 2.5, padX: 1.2, noteExtraH: 0.5 },
  axis: { minW: 10, minH: 2, padX: 0.8, noteExtraH: 0 },
}

function href_pad(node: ResolvedShapeNode): number {
  return node.href ? HREF_EXTRA_W : 0
}

function icon_extra_width(node: ResolvedShapeNode): number {
  return node.icon && node.label ? ICON_EXTRA_W : 0
}

function divider_extra_height(node: ResolvedShapeNode): number {
  return node.divider && node.label && node.sub ? DIVIDER_EXTRA_H : 0
}

function max_line_px_u(
  text: string | undefined,
  fontSize: number,
  mono: boolean,
  scale: number,
): number {
  if (!text) return 0
  let maxPx = 0
  for (const line of text.split('\n')) {
    maxPx = Math.max(
      maxPx,
      estimateTextWidthPx(line, fontSize, mono) * scale,
    )
  }
  return maxPx / UNIT
}

function label_width_u(node: ResolvedShapeNode): number {
  const charW = node.mono ? MONO_CHAR_WIDTH : CHAR_WIDTH
  return Math.max(
    estimateTextWidth(node.label, charW),
    max_line_px_u(node.label, 13.5, Boolean(node.mono), 1.1),
  )
}

function note_width_u(node: ResolvedShapeNode): number {
  return Math.max(
    estimateTextWidth(node.sub, NOTE_CHAR_WIDTH),
    max_line_px_u(node.sub, 11, false, 1.08),
  )
}

function text_width_for_node(node: ResolvedShapeNode): number {
  return Math.max(
    label_width_u(node) + icon_extra_width(node),
    note_width_u(node),
  )
}

function is_compact_state_circle(node: ResolvedShapeNode): boolean {
  return node.state === 'initial' || node.state === 'terminal'
}

function measure_circle_size(node: ResolvedShapeNode): Point {
  if (is_compact_state_circle(node)) return [1, 1]
  const textW = text_width_for_node(node) + href_pad(node)
  const extraH = node.sub ? 0.5 : 0
  const diam = snapHalf(Math.max(2.5, textW + 1.0, 2.5 + extraH))
  return [diam, diam]
}

function bar_width(node: ResolvedShapeNode): number {
  if (node.from !== undefined && node.to !== undefined) {
    return Math.max(0.5, Math.abs(node.to - node.from))
  }
  return Math.max(4, text_width_for_node(node) + 0.8 + href_pad(node))
}

function measure_bar_size(node: ResolvedShapeNode): Point {
  const h = node.sub ? 1.5 + SHAPE_METRICS.bar.noteExtraH : 1.5
  return [snapHalf(bar_width(node)), h]
}

function measure_diamond_size(node: ResolvedShapeNode): Point {
  const textW = text_width_for_node(node) + href_pad(node)
  const [portW, portH] = port_min_size(node.ports)
  const lines = line_count(node.label)
  const noteH = node.sub ? SHAPE_METRICS.diamond.noteExtraH : 0
  const textH = lines * 0.85 + noteH + 0.55
  const w = snapHalf(Math.max(5, textW * 1.45 + 1.2, portW))
  const h = snapHalf(Math.max(3, textH * 1.6 + 0.4, portH))
  return [w, h]
}

function field_row_text(field: FieldEntry): string {
  return field.type ? `${field.name}  ${field.type}` : field.name
}

function field_badge_extra_u(field: FieldEntry): number {
  return field.badge ? (badgeWidthPx(field.badge) + 8) / UNIT : 0
}

function max_record_field_width(fields: readonly FieldEntry[]): number {
  let maxW = 0
  for (const field of fields) {
    const rowW =
      estimateTextWidth(field_row_text(field), FIELD_CHAR_WIDTH) +
      field_badge_extra_u(field)
    maxW = Math.max(maxW, rowW)
  }
  return maxW
}

function measure_record_size(node: ResolvedShapeNode): Point {
  const fields = node.parsedFields ?? []
  const headerH = node.label ? RECORD_HEADER_H : 0
  const rowsH = fields.length * RECORD_ROW_H
  const textW = Math.max(
    estimateTextWidth(node.label, CHAR_WIDTH),
    max_record_field_width(fields),
  )
  const w = snapHalf(Math.max(5, textW + 1.6 + href_pad(node)))
  const h = snapHalf(Math.max(2.5, headerH + rowsH))
  return [w, h]
}

function packet_total_bits(fields: readonly FieldEntry[]): number {
  let total = 0
  for (const field of fields) {
    total += Math.max(1, field.bits ?? 8)
  }
  return Math.max(1, total)
}

function packet_needed_width(
  fields: readonly FieldEntry[],
  totalBits: number,
): number {
  let needed = 12
  for (const field of fields) {
    const bits = Math.max(1, field.bits ?? 8)
    const minCellW = Math.max(
      2.2,
      estimateTextWidth(field.name, 0.38) + 0.8,
    )
    needed = Math.max(needed, (minCellW * totalBits) / bits)
  }
  return needed
}

function measure_packet_size(node: ResolvedShapeNode): Point {
  const fields = node.parsedFields ?? []
  const baseH = node.sub ? 3 : 2.5
  if (fields.length === 0) return [12, baseH]
  const totalBits = packet_total_bits(fields)
  const labelMin =
    estimateTextWidth(node.label, CHAR_WIDTH) + 2 + href_pad(node)
  const rawW = Math.max(labelMin, packet_needed_width(fields, totalBits))
  const w = snapHalf(Math.max(12, Math.min(28, rawW)))
  return [w, baseH]
}

function iso_face_pad(node: ResolvedShapeNode): number {
  const hasIsoMeta =
    node.plane !== undefined ||
    node.depth !== undefined ||
    node.wall !== undefined
  return hasIsoMeta ? ISO_EXTRA_PAD_W : 0
}

function measure_standard_shape(node: ResolvedShapeNode): Point {
  const metric = SHAPE_METRICS[node.shape]
  const textW = text_width_for_node(node) + href_pad(node)
  const [portW, portH] = port_min_size(node.ports)
  const extraLinesH = Math.max(0, line_count(node.label) - 1) * 0.75
  const noteH = node.sub ? metric.noteExtraH : 0
  const decoH = divider_extra_height(node)
  const cardsPad = node.shape === 'cards' ? CARDS_STACK_PAD : 0
  const w = snapHalf(
    Math.max(metric.minW, textW + metric.padX + iso_face_pad(node), portW) +
      cardsPad,
  )
  const h = snapHalf(
    Math.max(metric.minH + extraLinesH + noteH + decoH, portH) + cardsPad,
  )
  return [w, h]
}

const CUSTOM_SHAPE_SIZERS: Partial<
  Record<ShapeKind, (node: ResolvedShapeNode) => Point>
> = {
  circle: measure_circle_size,
  bar: measure_bar_size,
  diamond: measure_diamond_size,
  record: measure_record_size,
  packet: measure_packet_size,
  axis: measureAxisSize,
}

/**
 * Computes the intrinsic `[width, height]` in grid units for a leaf shape,
 * always honoring explicit `node.size` verbatim when present.
 */
export function measureShapeSize(node: ResolvedShapeNode): Point {
  if (node.size) return [node.size[0], node.size[1]]
  const custom = CUSTOM_SHAPE_SIZERS[node.shape]
  return custom ? custom(node) : measure_standard_shape(node)
}

function measure_plate_children(
  node: ResolvedShapeNode,
  ctx: MeasureContext,
): { children: MeasuredChild[]; contentW: number; contentH: number } {
  const gap = 1
  const out: MeasuredChild[] = []
  let cursorY = 0
  let maxW = 0
  for (const child of node.children) {
    const measured = ctx.measure(child, false)
    out.push({ node: child, x: 0, y: cursorY, measured })
    maxW = Math.max(maxW, measured.w)
    cursorY += measured.h + gap
  }
  const contentH = out.length > 0 ? cursorY - gap : 0
  return { children: out, contentW: maxW, contentH }
}

function offset_plate_children(
  children: readonly MeasuredChild[],
  padX: number,
  padTop: number,
): MeasuredChild[] {
  return children.map((child) => ({
    ...child,
    x: child.x + padX,
    y: child.y + padTop,
  }))
}

function measure_composite_plate(
  node: ResolvedShapeNode,
  ctx: MeasureContext,
): MeasuredNode {
  const pad = 1
  const titleRoom = (node.label ? 1.25 : 0) + (node.sub ? 0.5 : 0)
  const padTop = pad
  const padBottom = pad + titleRoom
  const { children, contentW, contentH } = measure_plate_children(node, ctx)
  const fitW = snapHalf(contentW + pad * 2)
  const fitH = snapHalf(contentH + padTop + padBottom)
  const minW = Math.max(6, label_width_u(node) + icon_extra_width(node) + 2)
  const autoW = snapHalf(Math.max(minW, fitW))
  const autoH = snapHalf(Math.max(6, fitH))
  const w = node.size ? Math.max(node.size[0], fitW) : autoW
  const h = node.size ? Math.max(node.size[1], fitH) : autoH
  const offsetX = Math.max(pad, (w - contentW) / 2)
  return {
    node,
    w,
    h,
    children: offset_plate_children(children, offsetX, padTop),
  }
}

/**
 * Measures any shape node (leaf shapes or isometric `plate` hosting nested
 * 2D layout children).
 */
export function measureShape(
  node: ResolvedShapeNode,
  ctx: MeasureContext,
): MeasuredNode {
  if (node.shape === 'plate' && node.children.length > 0) {
    return measure_composite_plate(node, ctx)
  }
  const [w, h] = measureShapeSize(node)
  return { node, w, h, children: [] }
}

export { MARGIN, UNIT }
