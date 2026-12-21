/**
 * Canonical Lineform specification and AST/input types shared by the DSL
 * compiler and direct TypeScript / JSON / TOML consumers.
 */

import type { ColorValue } from './color'
import type { Span } from './span'

export type Point = readonly [number, number]

export type Side = 'n' | 'e' | 's' | 'w'

export type Variant = 'draft' | 'sketch' | 'technical' | 'minimal'

export type Projection = 'plan' | 'iso'

export type Fill = 'none' | 'hatch' | 'dots' | 'grid' | 'solid' | 'accent'

export type WireCurve = 'ortho' | 'smooth'

export type StateKind = 'initial' | 'terminal'

export type SequenceFrameKind = 'alt' | 'else' | 'loop' | 'opt'

export type ShapeKind =
  | 'box'
  | 'plate'
  | 'store'
  | 'bus'
  | 'chip'
  | 'circle'
  | 'bar'
  | 'label'
  | 'region'
  | 'diamond'
  | 'cards'
  | 'record'
  | 'packet'

export type LayoutKind =
  | 'row'
  | 'col'
  | 'grid'
  | 'group'
  | 'lanes'
  | 'lane'
  | 'stack'
  | 'auto'
  | 'manual'
  | 'sequence'

export type Align = 'start' | 'center' | 'end' | 'stretch'

export type Justify = 'start' | 'center' | 'end' | 'between'

export type AutoDir = 'lr' | 'tb' | 'rl' | 'bt'

export type WireStyle = 'line' | 'dashed' | 'signal'

export type ArrowKind = 'end' | 'start' | 'both' | 'none'

export type GroupBorder = 'dashed' | 'solid' | 'none'

export type NoteSide = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'

export type MarkKind = 'orbit' | 'target' | 'cross' | 'axis'

/**
 * Places a node relative to one or two sibling/peer node IDs.
 */
export interface RelativeAnchor {
  readonly rightOf?: string
  readonly leftOf?: string
  readonly above?: string
  readonly below?: string
  readonly between?: readonly [string, string]
  readonly align?: Align
  readonly gap?: number
}

/**
 * Structured port declaration attached to a node boundary.
 */
export interface PortObjectSpec {
  readonly id: string
  readonly side?: Side
  readonly label?: string
  readonly along?: number
}

/**
 * Either a shorthand port name or a structured {@link PortObjectSpec}.
 */
export type PortSpec = string | PortObjectSpec

/**
 * A parsed structured field entry on a `record` (`"id: uuid"`) or `packet`
 * (`"magic:16"`) shape.
 */
export interface FieldEntry {
  readonly name: string
  readonly type?: string
  readonly bits?: number
  readonly color?: ColorValue
}

/**
 * A combined fragment block (`alt`, `else`, `loop`, `opt`) inside a
 * `sequence` container.
 */
export interface SequenceFrameSpec {
  readonly kind: SequenceFrameKind
  readonly label?: string
  readonly wires?: readonly WireSpec[]
  readonly frames?: readonly SequenceFrameSpec[]
  readonly span?: Span
}

/**
 * A top interval/phase header (`phase "8.3 ms" from=0 to=4 [accent]`)
 * declared inside a `lanes` timeline container.
 */
export interface LanePhaseSpec {
  readonly label?: string
  readonly from: number
  readonly to: number
  readonly accent?: boolean
  readonly color?: ColorValue
  readonly layer?: string
  readonly span?: Span
}

/**
 * Fields common to every shape and container node in a lineform tree.
 */
export interface NodeCommonSpec {
  readonly id?: string
  readonly label?: string
  readonly note?: string
  readonly detail?: string
  readonly href?: string
  readonly layer?: string
  readonly at?: Point
  readonly size?: Point
  readonly nudge?: Point
  readonly anchor?: RelativeAnchor
  readonly row?: number
  readonly col?: number
  readonly colSpan?: number
  readonly rowSpan?: number
  readonly fill?: Fill
  readonly accent?: boolean
  readonly color?: ColorValue
  readonly badge?: string
  readonly align?: Align
  readonly border?: GroupBorder
  readonly portLabels?: boolean
  readonly ports?: readonly PortSpec[]
  readonly span?: Span
}

/**
 * A visual primitive node (`box`, `plate`, `store`, `bus`, `chip`,
 * `circle`, `bar`, `label`, `region`, `diamond`, `cards`, `record`, or
 * `packet`). Isometric `plate` nodes may host nested 2D children.
 */
export interface ShapeNodeSpec extends NodeCommonSpec {
  readonly nodeType: 'shape'
  readonly shape: ShapeKind
  /**
   * Elevation above the base plane in isometric projection (grid units).
   */
  readonly z?: number
  /**
   * Start coordinate along a timeline lane (`bar` or `region` shape).
   */
  readonly from?: number
  /**
   * End coordinate along a timeline lane (`bar` or `region` shape).
   */
  readonly to?: number
  /**
   * Structured field definitions on `record` (`"id: uuid"`) or `packet`
   * (`"magic:16"`) shapes.
   */
  readonly fields?: readonly string[]
  /**
   * State-machine marker variant (`initial` filled dot or `terminal`
   * double-ring) on `circle` shapes.
   */
  readonly state?: StateKind
  /**
   * Optional nested layout children (for isometric `plate` surfaces).
   */
  readonly children?: readonly NodeSpec[]
}

/**
 * A layout container node capable of arbitrarily nesting any shapes or
 * other containers.
 */
export interface ContainerNodeSpec extends NodeCommonSpec {
  readonly nodeType: 'container'
  readonly layout: LayoutKind
  readonly children: readonly NodeSpec[]
  readonly gap?: number
  readonly colGap?: number
  readonly rowGap?: number
  readonly padding?: number
  readonly justify?: Justify
  readonly cols?: number
  readonly wrap?: boolean
  readonly dir?: AutoDir
  /**
   * Vertical elevation step between children in an isometric `stack`.
   */
  readonly dz?: number
  /**
   * Axis tick labels for a `lanes` timeline container.
   */
  readonly ticks?: readonly string[]
  /**
   * Scoped wires declared inside this container.
   */
  readonly wires?: readonly WireSpec[]
  /**
   * Combined fragment blocks (`alt`, `else`, `loop`, `opt`) inside a
   * `sequence` container.
   */
  readonly frames?: readonly SequenceFrameSpec[]
  /**
   * Top phase/interval header brackets declared inside a `lanes` container.
   */
  readonly phases?: readonly LanePhaseSpec[]
}

/**
 * Discriminated union of all node kinds in a lineform tree.
 */
export type NodeSpec = ShapeNodeSpec | ContainerNodeSpec

/**
 * A routed wire/connection between two node or port references.
 */
export interface WireSpec {
  readonly id?: string
  readonly from: string
  readonly to: string
  readonly style?: WireStyle
  readonly curve?: WireCurve
  readonly arrow?: ArrowKind
  readonly label?: string
  readonly via?: readonly Point[]
  /**
   * Isometric only: plate-local riser drop point between stacked plates.
   */
  readonly at?: Point
  readonly layer?: string
  readonly accent?: boolean
  readonly color?: ColorValue
  readonly span?: Span
}

/**
 * An engineering dimension callout between two nodes or grid points.
 */
export interface DimSpec {
  readonly from: string | Point
  readonly to: string | Point
  readonly label?: string
  readonly offset?: number
  readonly accent?: boolean
  readonly color?: ColorValue
  readonly layer?: string
  readonly span?: Span
}

/**
 * An annotation callout pointing to a node or grid point.
 */
export interface NoteSpec {
  readonly to: string | Point
  readonly at?: Point
  readonly side?: NoteSide
  readonly dist?: number
  readonly text: string
  readonly n?: number | string
  readonly layer?: string
  readonly span?: Span
}

/**
 * A geometric construction mark (`orbit`, `target`, `cross`, or `axis`).
 */
export interface MarkSpec {
  readonly kind: MarkKind
  readonly at: string | Point
  readonly r?: number
  readonly to?: string | Point
  readonly ticks?: number
  readonly labels?: readonly string[]
  readonly accent?: boolean
  readonly color?: ColorValue
  readonly layer?: string
  readonly span?: Span
}

/**
 * A walkthrough/presentation step highlighting specific nodes, wires, and
 * layers.
 */
export interface StepSpec {
  readonly id?: string
  readonly title: string
  readonly caption?: string
  readonly focus?: readonly string[]
  readonly wires?: readonly string[]
  readonly layers?: readonly string[]
  readonly span?: Span
}

/**
 * A toggleable visibility layer definition.
 */
export interface LayerSpec {
  readonly id: string
  readonly label?: string
  readonly visible?: boolean
  readonly span?: Span
}

/**
 * Top-level Lineform diagram specification accepted by the analyzer and
 * emitted by the DSL parser.
 */
export interface LineformSpec {
  readonly title?: string
  readonly label?: string
  readonly variant?: Variant
  readonly theme?: string
  readonly accent?: ColorValue
  readonly projection?: Projection
  readonly grid?: Point
  readonly origin?: Point
  readonly seed?: number
  readonly portLabels?: boolean
  readonly nodes: readonly NodeSpec[]
  readonly wires?: readonly WireSpec[]
  readonly dims?: readonly DimSpec[]
  readonly notes?: readonly NoteSpec[]
  readonly marks?: readonly MarkSpec[]
  readonly steps?: readonly StepSpec[]
  readonly layers?: readonly LayerSpec[]
}
