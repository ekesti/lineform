/**
 * Intrinsic leaf shape measurement and grid-unit snapping (`0.5` / `1` grid
 * units) for all Blueprint shape kinds.
 */

import type {
  Point,
  ResolvedPortSpec,
  ResolvedShapeNode,
  ShapeKind,
} from '#src/ir/index.ts'
import { MARGIN, UNIT } from '#src/route/index.ts'

import type {
  MeasureContext,
  MeasuredChild,
  MeasuredNode,
} from './types.ts'

const CHAR_WIDTH = 0.43
const NOTE_CHAR_WIDTH = 0.34
const PORT_SPACING = 0.8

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

function lineCount(text: string | undefined): number {
  return text ? text.split('\n').length : 1
}

function countSidePorts(ports: readonly ResolvedPortSpec[]): {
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

function portMinSize(ports: readonly ResolvedPortSpec[]): Point {
  if (ports.length === 0) return [0, 0]
  const { horiz, vert } = countSidePorts(ports)
  const w = horiz > 0 ? (horiz + 1) * PORT_SPACING : 0
  const h = vert > 0 ? (vert + 1) * PORT_SPACING : 0
  return [w, h]
}

interface ShapeBaseMetric {
  readonly minW: number
  readonly minH: number
  readonly padX: number
  readonly noteExtraH: number
}

const SHAPE_METRICS: Record<ShapeKind, ShapeBaseMetric> = {
  box: { minW: 4, minH: 2, padX: 1.4, noteExtraH: 0.5 },
  plate: { minW: 6, minH: 6, padX: 1.5, noteExtraH: 0.5 },
  store: { minW: 4, minH: 2.5, padX: 1.4, noteExtraH: 0.5 },
  bus: { minW: 6, minH: 1.5, padX: 1.2, noteExtraH: 0.5 },
  chip: { minW: 4, minH: 2.5, padX: 1.5, noteExtraH: 0.5 },
  circle: { minW: 2.5, minH: 2.5, padX: 1.0, noteExtraH: 0.5 },
  bar: { minW: 4, minH: 1.5, padX: 0.8, noteExtraH: 0 },
  label: { minW: 2, minH: 1, padX: 0.5, noteExtraH: 0.5 },
  region: { minW: 4, minH: 2, padX: 1.2, noteExtraH: 0.5 },
  diamond: { minW: 3.5, minH: 2.5, padX: 1.8, noteExtraH: 0.5 },
  cards: { minW: 4.5, minH: 2.5, padX: 1.4, noteExtraH: 0.5 },
  record: { minW: 5, minH: 2.5, padX: 1.4, noteExtraH: 0.5 },
  packet: { minW: 6, minH: 2, padX: 1.2, noteExtraH: 0.5 },
}

function textWidthForNode(node: ResolvedShapeNode): number {
  const labelW = estimateTextWidth(node.label, CHAR_WIDTH)
  const noteW = estimateTextWidth(node.note, NOTE_CHAR_WIDTH)
  return Math.max(labelW, noteW)
}

function measureCircleSize(node: ResolvedShapeNode): Point {
  const textW = textWidthForNode(node)
  const extraH = node.note ? 0.5 : 0
  const diam = snapHalf(Math.max(2.5, textW + 1.0, 2.5 + extraH))
  return [diam, diam]
}

function measureBarSize(node: ResolvedShapeNode): Point {
  const hasRange = node.from !== undefined && node.to !== undefined
  const rangeW = hasRange
    ? Math.max(0.5, Math.abs((node.to ?? 0) - (node.from ?? 0)))
    : 4
  return [snapHalf(rangeW), 1.5]
}

function measureStandardShape(node: ResolvedShapeNode): Point {
  const metric = SHAPE_METRICS[node.shape]
  const textW = textWidthForNode(node)
  const [portW, portH] = portMinSize(node.ports)
  const lines = lineCount(node.label)
  const extraLinesH = Math.max(0, lines - 1) * 0.75
  const noteH = node.note ? metric.noteExtraH : 0
  const w = snapHalf(Math.max(metric.minW, textW + metric.padX, portW))
  const h = snapHalf(Math.max(metric.minH + extraLinesH + noteH, portH))
  return [w, h]
}

/**
 * Computes the intrinsic `[width, height]` in grid units for a leaf shape,
 * always honoring explicit `node.size` verbatim when present.
 */
export function measureShapeSize(node: ResolvedShapeNode): Point {
  if (node.size) return [node.size[0], node.size[1]]
  if (node.shape === 'circle') return measureCircleSize(node)
  if (node.shape === 'bar') return measureBarSize(node)
  return measureStandardShape(node)
}

function measurePlateChildren(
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

function offsetPlateChildren(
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

function measureCompositePlate(
  node: ResolvedShapeNode,
  ctx: MeasureContext,
): MeasuredNode {
  const pad = 1
  const headerH = node.label ? 1.25 : 0
  const padTop = pad + headerH
  const { children, contentW, contentH } = measurePlateChildren(node, ctx)
  const minW = Math.max(6, estimateTextWidth(node.label) + 2)
  const autoW = snapHalf(Math.max(minW, contentW + pad * 2))
  const autoH = snapHalf(Math.max(6, contentH + padTop + pad))
  const w = node.size ? node.size[0] : autoW
  const h = node.size ? node.size[1] : autoH
  return {
    node,
    w,
    h,
    children: offsetPlateChildren(children, pad, padTop),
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
    return measureCompositePlate(node, ctx)
  }
  const [w, h] = measureShapeSize(node)
  return { node, w, h, children: [] }
}

export { MARGIN, UNIT }
