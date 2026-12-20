/**
 * Internal two-pass layout types shared across all Blueprint containers.
 */

import type {
  Diagnostic,
  Point,
  ResolvedNode,
  ResolvedWire,
  Span,
} from '#src/ir/index.ts'

/**
 * A left-aligned header label emitted by a `lanes` timeline container.
 */
export interface LaneHeaderSpec {
  readonly id: string
  readonly label: string
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly layer?: string
  readonly span?: Span
}

/**
 * A calibrated axis mark emitted by a `lanes` timeline container.
 */
export interface LaneAxisSpec {
  readonly id: string
  readonly from: Point
  readonly to: Point
  readonly ticks: number
  readonly labels: readonly string[]
  readonly layer?: string
}

/**
 * Optional container-specific metadata produced during Pass 1 measurement
 * and consumed during Pass 2 placement.
 */
export interface MeasuredMeta {
  readonly laneHeaders?: readonly LaneHeaderSpec[]
  readonly laneAxis?: LaneAxisSpec
  readonly isoStack?: boolean
}

/**
 * A measured child positioned in its parent container's local grid frame.
 */
export interface MeasuredChild {
  readonly node: ResolvedNode
  readonly x: number
  readonly y: number
  readonly measured: MeasuredNode
  readonly w?: number
  readonly h?: number
  readonly z?: number
}

/**
 * Pass 1 measurement result for any shape or container node, expressed in
 * local grid units.
 */
export interface MeasuredNode {
  readonly node: ResolvedNode
  readonly w: number
  readonly h: number
  readonly children: readonly MeasuredChild[]
  readonly meta?: MeasuredMeta
}

/**
 * Shared context threaded through Pass 1 recursive measurement.
 */
export interface MeasureContext {
  readonly wires: readonly ResolvedWire[]
  readonly iso: boolean
  readonly diagnostics: Diagnostic[]
  readonly measure: (node: ResolvedNode, isRoot?: boolean) => MeasuredNode
}
