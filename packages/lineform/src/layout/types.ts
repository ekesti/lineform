/**
 * Internal two-pass layout types shared across all Lineform containers.
 */

import type {
  ColorValue,
  Diagnostic,
  Fill,
  GroupBorder,
  Point,
  Rect,
  ResolvedNode,
  ResolvedWire,
  SequenceFrameKind,
  Span,
} from '#src/ir'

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
 * A cross-lane spanning region overlay emitted by a `lanes` container.
 */
export interface LaneOverlaySpec {
  readonly id: string
  readonly shortId?: string
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly label?: string
  readonly badge?: string
  readonly fill: Fill
  readonly accent: boolean
  readonly color?: ColorValue
  readonly border?: GroupBorder
  readonly layer?: string
  readonly span?: Span
}

/**
 * A top phase/interval dimension bracket emitted by a `lanes` container.
 */
export interface LanePhaseDimSpec {
  readonly id: string
  readonly from: Point
  readonly to: Point
  readonly label?: string
  readonly accent: boolean
  readonly color?: ColorValue
  readonly layer?: string
  readonly span?: Span
}

/**
 * A vertical phase boundary guide hairline emitted by a `lanes` container.
 */
export interface LaneGuideSpec {
  readonly id: string
  readonly from: Point
  readonly to: Point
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
  readonly laneOverlays?: readonly LaneOverlaySpec[]
  readonly lanePhases?: readonly LanePhaseDimSpec[]
  readonly laneGuides?: readonly LaneGuideSpec[]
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
  readonly portLabels?: boolean
  readonly diagnostics: Diagnostic[]
  readonly measure: (node: ResolvedNode, isRoot?: boolean) => MeasuredNode
}
