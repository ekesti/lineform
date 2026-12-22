/**
 * Canonical Lineform specification and AST/input types shared by the DSL
 * compiler and direct TypeScript / JSON / TOML consumers.
 */

import type { SymbolDef } from './assets'
import type { ColorValue } from './color'
import type { Span } from './span'

export type Point = readonly [number, number]

export type Side = 'n' | 'e' | 's' | 'w'

export type Variant = 'draft' | 'sketch' | 'technical' | 'minimal'

export type Projection = 'plan' | 'iso'

export type Fill =
  | 'none'
  | 'hatch'
  | 'dots'
  | 'grid'
  | 'solid'
  | 'accent'
  | 'lines'

export type WireCurve = 'ortho' | 'smooth'

export type StateKind = 'initial' | 'terminal'

export type SequenceFrameKind = 'alt' | 'loop' | 'opt'

export type GridMode = 'plan' | 'iso' | 'none'

/**
 * Top-level background paper grid directive (`@grid plan | iso | none
 * [dashed]`).
 */
export interface GridSpec {
  readonly mode: GridMode
  readonly dashed?: boolean
}

export type IsoPlane = 'xy' | 'xz' | 'yz'

export type WallStyle = 'solid' | 'dots' | 'layered'

export type ShadowStyle = 'none' | 'dots' | 'soft'

export type ChromeStyle = 'none' | 'window'

export type RadiusStyle = 'default' | 'sharp' | 'pill' | number

export type AxisDir = 'lr' | 'tb'

export type AxisTickValue = number | string

export type WireMidMarker = 'dot' | 'chevron'

export type WireEndMarker = 'none' | 'arrow' | 'dot'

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
  | 'axis'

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

export type WireStyle = 'line' | 'dashed' | 'dotted' | 'signal'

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
 * A structured field entry on a `record` (`id: "uuid" badge="PK"`) or
 * `packet` (`ver: 4 color=yellow`) shape.
 */
export interface FieldEntry {
  readonly name: string
  readonly type?: string
  readonly bits?: number
  readonly color?: ColorValue
  readonly badge?: string
  readonly detail?: string
  readonly span?: Span
}

/**
 * Reusable `@style <name> { ... }` preset applied via `use=<name>` or
 * `use=[a, b]` on nodes, containers, wires, dims, marks, and phases.
 */
export interface StylePresetSpec {
  readonly name: string
  readonly color?: ColorValue
  readonly accent?: boolean
  readonly fill?: Fill
  readonly border?: GroupBorder
  readonly badge?: string
  readonly style?: WireStyle
  readonly curve?: WireCurve
  readonly arrow?: ArrowKind
  readonly align?: Align
  readonly justify?: Justify
  readonly gap?: number
  readonly colGap?: number
  readonly rowGap?: number
  readonly padding?: number
  readonly layer?: string
  readonly portLabels?: boolean
  readonly depth?: number
  readonly wall?: WallStyle
  readonly shadow?: ShadowStyle
  readonly chrome?: ChromeStyle
  readonly mono?: boolean
  readonly radius?: RadiusStyle
  readonly divider?: boolean
  readonly mid?: WireMidMarker
  readonly start?: WireEndMarker
  readonly end?: WireEndMarker
  readonly span?: Span
}

/**
 * A single chronological item inside a `sequence` container or combined
 * fragment body.
 */
export type SequenceItemSpec =
  | { readonly itemType: 'wire'; readonly wire: WireSpec }
  | { readonly itemType: 'frame'; readonly frame: SequenceFrameSpec }
  | { readonly itemType: 'note'; readonly note: NoteSpec }

/**
 * A single branch inside a multi-branch `alt ... else ...` combined
 * fragment.
 */
export interface SequenceBranchSpec {
  readonly label?: string
  readonly items: readonly SequenceItemSpec[]
  readonly span?: Span
}

/**
 * A combined fragment block (`alt`, `loop`, `opt`) inside a `sequence`
 * container. Multi-branch `alt ... else ...` blocks populate
 * {@link branches}; single-body frames populate {@link items}.
 */
export interface SequenceFrameSpec {
  readonly kind: SequenceFrameKind
  readonly label?: string
  readonly items?: readonly SequenceItemSpec[]
  readonly branches?: readonly SequenceBranchSpec[]
  readonly span?: Span
}

/**
 * A top interval/phase header (`phase "8.3 ms" from=0 to=4 accent`)
 * declared inside a `lanes` timeline container.
 */
export interface LanePhaseSpec {
  readonly label?: string
  readonly from: number
  readonly to: number
  readonly accent?: boolean
  readonly color?: ColorValue
  readonly layer?: string
  readonly use?: readonly string[]
  readonly span?: Span
}

/**
 * Fields common to every shape and container node in a lineform tree.
 */
export interface NodeCommonSpec {
  readonly id?: string
  readonly label?: string
  readonly sub?: string
  readonly detail?: string
  readonly href?: string
  readonly layer?: string
  readonly use?: readonly string[]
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
  readonly shadow?: ShadowStyle
  readonly chrome?: ChromeStyle
  readonly radius?: RadiusStyle
  readonly icon?: string
  readonly art?: string
  readonly span?: Span
}

/**
 * A visual primitive node (`box`, `plate`, `store`, `bus`, `chip`,
 * `circle`, `bar`, `label`, `region`, `diamond`, `cards`, `record`, or
 * `packet`). Isometric `plate` nodes may host nested 2D children and scoped
 * wires.
 */
export interface ShapeNodeSpec extends NodeCommonSpec {
  readonly nodeType: 'shape'
  readonly shape: ShapeKind
  /**
   * Elevation above the base plane in isometric projection (grid units).
   */
  readonly z?: number
  /**
   * Isometric orientation plane (`xy` floor, `xz` front-left wall, or `yz`
   * front-right wall) on `plate` and `box` shapes.
   */
  readonly plane?: IsoPlane
  /**
   * Custom extrusion height in grid units on isometric `plate` and `box`
   * shapes.
   */
  readonly depth?: number
  /**
   * Extrusion side-wall finish (`solid`, `dots`, or `layered`) on isometric
   * `plate` and `box` shapes.
   */
  readonly wall?: WallStyle
  /**
   * Renders the primary label in a monospace font family.
   */
  readonly mono?: boolean
  /**
   * Renders a hairline rule separating `label` and `sub` on `box`, `plate`,
   * and `cards` shapes.
   */
  readonly divider?: boolean
  /**
   * Start coordinate along a timeline lane (`bar` or `region`) or
   * calibrated `axis`.
   */
  readonly from?: number
  /**
   * End coordinate along a timeline lane (`bar` or `region`) or calibrated
   * `axis`.
   */
  readonly to?: number
  /**
   * Tick increment on a calibrated `axis` shape.
   */
  readonly step?: number
  /**
   * Explicit tick values on a calibrated `axis` shape.
   */
  readonly ticks?: readonly AxisTickValue[]
  /**
   * Explicit tick labels on a calibrated `axis` shape.
   */
  readonly labels?: readonly string[]
  /**
   * Discrete labeled stops on an `axis` shape.
   */
  readonly stops?: readonly string[]
  /**
   * Optional unit caption on a calibrated `axis` shape (e.g. `"UTC"`).
   */
  readonly unit?: string
  /**
   * Orientation direction (`lr` or `tb`) on an `axis` shape.
   */
  readonly dir?: AxisDir
  /**
   * Arrowhead style (`none`, `end`, `start`, or `both`) on an `axis` shape.
   */
  readonly arrow?: ArrowKind
  /**
   * Explicit rail length in grid units on an `axis` shape.
   */
  readonly length?: number
  /**
   * Optional subset of lane IDs spanned by a `region` inside a `lanes`
   * container.
   */
  readonly lanes?: readonly string[]
  /**
   * Structured field definitions on `record` or `packet` shapes.
   */
  readonly fields?: readonly FieldEntry[]
  /**
   * State-machine marker variant (`initial` filled dot or `terminal`
   * double-ring) on `circle` shapes (canonical aliases `start` / `end`).
   */
  readonly state?: StateKind
  /**
   * Optional nested layout children (for isometric `plate` surfaces).
   */
  readonly children?: readonly NodeSpec[]
  /**
   * Optional scoped wires declared inside an isometric `plate`.
   */
  readonly wires?: readonly WireSpec[]
  /**
   * Optional scoped dimensions declared inside an isometric `plate`.
   */
  readonly dims?: readonly DimSpec[]
  /**
   * Optional scoped notes declared inside an isometric `plate`.
   */
  readonly notes?: readonly NoteSpec[]
  /**
   * Optional scoped construction marks declared inside an isometric
   * `plate`.
   */
  readonly marks?: readonly MarkSpec[]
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
   * Ordered chronological items (wires, combined fragments, and notes)
   * declared inside a `sequence` container.
   */
  readonly items?: readonly SequenceItemSpec[]
  /**
   * Top phase/interval header brackets declared inside a `lanes` container.
   */
  readonly phases?: readonly LanePhaseSpec[]
  /**
   * Scoped dimension callouts declared inside this container.
   */
  readonly dims?: readonly DimSpec[]
  /**
   * Scoped annotation callouts declared inside this container.
   */
  readonly notes?: readonly NoteSpec[]
  /**
   * Scoped geometric construction marks declared inside this container.
   */
  readonly marks?: readonly MarkSpec[]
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
  readonly mid?: WireMidMarker
  readonly start?: WireEndMarker
  readonly end?: WireEndMarker
  readonly label?: string
  readonly via?: readonly Point[]
  /**
   * Isometric only: plate-local riser drop point between stacked plates.
   */
  readonly at?: Point
  readonly layer?: string
  readonly accent?: boolean
  readonly color?: ColorValue
  readonly use?: readonly string[]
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
  readonly use?: readonly string[]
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
  readonly use?: readonly string[]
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
  readonly caption?: string
  readonly variant?: Variant
  readonly theme?: string
  readonly accent?: ColorValue
  readonly projection?: Projection
  readonly grid?: GridSpec
  readonly canvas?: Point
  readonly origin?: Point
  readonly seed?: number
  readonly portLabels?: boolean
  readonly symbols?: Readonly<Record<string, SymbolDef>>
  readonly styles?: readonly StylePresetSpec[]
  readonly nodes: readonly NodeSpec[]
  readonly wires?: readonly WireSpec[]
  readonly dims?: readonly DimSpec[]
  readonly notes?: readonly NoteSpec[]
  readonly marks?: readonly MarkSpec[]
  readonly steps?: readonly StepSpec[]
  readonly layers?: readonly LayerSpec[]
}
