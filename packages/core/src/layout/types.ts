/**
 * Internal two-pass layout types shared across all Blueprint containers.
 */

import type {
  ColorValue,
  Diagnostic,
  Point,
  Rect,
  ResolvedNode,
  ResolvedWire,
  SequenceFrameKind,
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
 * Local grid-unit lifeline specification emitted by a `sequence` container.
 */
export interface SequenceLifelineSpec {
  readonly partId: string
  readonly x: number
  readonly y1: number
  readonly y2: number
  readonly color?: ColorValue
  readonly layer?: string
}

/**
 * Local grid-unit combined fragment frame emitted by a `sequence`
 * container.
 */
export interface SequenceFrameLayoutSpec {
  readonly key: string
  readonly kind: SequenceFrameKind
  readonly rect: Rect
  readonly label?: string
  readonly dividerYs?: readonly number[]
  readonly dividerLabels?: readonly string[]
  readonly color?: ColorValue
  readonly layer?: string
}

/**
 * Local grid-unit horizontal message row emitted by a `sequence` container.
 */
export interface SequenceWireLayoutSpec {
  readonly wireId: string
  readonly fromX: number
  readonly toX: number
  readonly y: number
  readonly isSelf: boolean
}

/**
 * Complete sequence layout metadata produced during Pass 1 measurement.
 */
export interface SequenceLayoutMeta {
  readonly lifelines: readonly SequenceLifelineSpec[]
  readonly frames: readonly SequenceFrameLayoutSpec[]
  readonly wireRows: readonly SequenceWireLayoutSpec[]
}

/**
 * Optional container-specific metadata produced during Pass 1 measurement
 * and consumed during Pass 2 placement.
 */
export interface MeasuredMeta {
  readonly laneHeaders?: readonly LaneHeaderSpec[]
  readonly laneAxis?: LaneAxisSpec
  readonly isoStack?: boolean
  readonly sequence?: SequenceLayoutMeta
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
