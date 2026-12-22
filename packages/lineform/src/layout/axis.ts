/**
 * Calibrated 1D `axis` Pass-1 layout measurement and local-coordinate
 * `#<key>` anchor resolution for `manual` relative anchors (`below=utc#00`,
 * `above=scale#dsl`, `between=[utc#00, utc#12]`).
 */

import type { Point, ResolvedShapeNode } from '#src/ir'
import {
  UNIT,
  collectAxisTickLayouts,
  estimateTextWidthPx,
  resolveAxisPoint,
} from '#src/route'

const MIN_AXIS_LENGTH = 10
const STOP_SPACING_U = 4.5
const TICK_SPACING_U = 2.5

function snap_half(value: number): number {
  return Math.ceil(value * 2) / 2
}

function max_tick_label_width_u(node: ResolvedShapeNode): number {
  const { ticks } = collectAxisTickLayouts(node)
  let maxPx = 0
  for (const t of ticks) {
    if (t.label) {
      maxPx = Math.max(maxPx, estimateTextWidthPx(t.label, 10.5, false))
    }
  }
  return maxPx / UNIT
}

function unit_width_u(unit: string | undefined): number {
  return unit ? (estimateTextWidthPx(unit, 10.5, true) + 20) / UNIT : 0
}

function default_discrete_length(count: number, maxLabelU: number): number {
  const perStop = Math.max(STOP_SPACING_U, maxLabelU + 2)
  return Math.max(MIN_AXIS_LENGTH, count * perStop)
}

function default_numeric_length(count: number, maxLabelU: number): number {
  const intervals = Math.max(1, count - 1)
  const perTick = Math.max(TICK_SPACING_U, maxLabelU + 1.2)
  return Math.max(MIN_AXIS_LENGTH, intervals * perTick + 2)
}

function compute_axis_length(
  node: ResolvedShapeNode,
  maxLabelU: number,
  isVertical: boolean,
): number {
  const unitExtra = isVertical
    ? node.unit
      ? 1.2
      : 0
    : unit_width_u(node.unit)
  if (node.length !== undefined) {
    return snap_half(Math.max(4, node.length) + unitExtra)
  }
  const { ticks, discrete } = collectAxisTickLayouts(node)
  const base = discrete
    ? default_discrete_length(ticks.length, maxLabelU)
    : default_numeric_length(ticks.length, maxLabelU)
  return snap_half(base + unitExtra)
}

function compute_axis_cross(
  node: ResolvedShapeNode,
  maxLabelU: number,
  isVertical: boolean,
): number {
  if (isVertical) {
    return snap_half(Math.max(2.5, maxLabelU + 1.5))
  }
  const { ticks } = collectAxisTickLayouts(node)
  const hasLabels =
    ticks.some((t) => Boolean(t.label)) || Boolean(node.unit)
  return hasLabels ? 2 : 1.5
}

/**
 * Computes the intrinsic `[width, height]` in grid units for an `axis`
 * shape, supporting both horizontal (`dir=lr`, default) and vertical
 * (`dir=tb`) orientations.
 */
export function measureAxisSize(node: ResolvedShapeNode): Point {
  const isVertical = node.dir === 'tb'
  const maxLabelU = max_tick_label_width_u(node)
  const len = compute_axis_length(node, maxLabelU, isVertical)
  const cross = compute_axis_cross(node, maxLabelU, isVertical)
  return isVertical ? [cross, len] : [len, cross]
}

/**
 * Resolves a `#<key>` tick/stop attachment on an `axis` node to its local
 * grid-unit `[x, y]` coordinate inside `[0..w] x [0..h]`.
 */
export function resolveAxisLocalAnchor(
  node: ResolvedShapeNode,
  w: number,
  h: number,
  key: string,
): Point | undefined {
  const resolved = resolveAxisPoint(
    node,
    { x: 0, y: 0, w: w * UNIT, h: h * UNIT },
    key,
  )
  return resolved
    ? [resolved.at[0] / UNIT, resolved.at[1] / UNIT]
    : undefined
}
