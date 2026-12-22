/**
 * Canonical resolved IR (`AnalyzedLineform`), static optimization hints
 * (`LineformAnalysis`), and laid-out/routed scene (`LineformScene`).
 */

import type { SymbolDef } from './assets'
import type { ColorValue } from './color'
import type { Diagnostic } from './diagnostics'
import type { Span } from './span'
import type {
  Align,
  ArrowKind,
  AutoDir,
  AxisDir,
  AxisTickValue,
  ChromeStyle,
  FieldEntry,
  Fill,
  GridSpec,
  GroupBorder,
  IsoPlane,
  Justify,
  LayoutKind,
  LineformSpec,
  MarkKind,
  NoteSide,
  Point,
  Projection,
  RadiusStyle,
  RelativeAnchor,
  SequenceFrameKind,
  ShadowStyle,
  ShapeKind,
  Side,
  StateKind,
  Variant,
  WallStyle,
  WireCurve,
  WireEndMarker,
  WireMidMarker,
  WireStyle,
} from './spec'

/**
 * Axis-aligned rectangle in SVG pixel coordinates.
 */
export interface Rect {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

export type MarkerKind = 'arrow' | 'arrow-accent' | 'dot'

export type RoutingComplexity = 'trivial' | 'moderate' | 'dense'

/**
 * Static optimization hints and structural statistics computed during
 * semantic analysis to guide layout, routing, and minimal SVG emission.
 */
export interface LineformAnalysis {
  readonly staticOnly: boolean
  readonly hasAnimations: boolean
  readonly hasSignals: boolean
  readonly hasIso: boolean
  readonly hasSteps: boolean
  readonly hasLayers: boolean
  readonly hasLinks: boolean
  readonly hasDetails: boolean
  readonly usedPatterns: readonly Fill[]
  readonly usedMarkers: readonly MarkerKind[]
  readonly usedShapes: readonly ShapeKind[]
  readonly usedColors: readonly ColorValue[]
  readonly usedIcons?: readonly string[]
  readonly usedArt?: readonly string[]
  readonly hasSequence: boolean
  readonly hasSmoothCurves: boolean
  readonly nodeCount: number
  readonly wireCount: number
  readonly groupCount: number
  readonly routingComplexity: RoutingComplexity
}

/**
 * Normalized port specification on a resolved IR node.
 */
export interface ResolvedPortSpec {
  readonly id: string
  readonly side?: Side
  readonly label?: string
  readonly along?: number
}

/**
 * Resolved reference to a node, optional port, side, and normalized offset
 * along that side.
 */
export interface EndpointRef {
  readonly raw: string
  readonly nodeId: string
  readonly portId?: string
  readonly side?: Side
  readonly along?: number
}

/**
 * Fields common to every semantically resolved IR node.
 */
export interface ResolvedNodeCommon {
  readonly scopedId: string
  readonly shortId?: string
  readonly parentId?: string
  readonly label?: string
  readonly sub?: string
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
  readonly fill: Fill
  readonly accent: boolean
  readonly color?: ColorValue
  readonly badge?: string
  readonly align?: Align
  readonly border?: GroupBorder
  readonly portLabels?: boolean
  readonly ports: readonly ResolvedPortSpec[]
  readonly shadow?: ShadowStyle
  readonly chrome?: ChromeStyle
  readonly radius?: RadiusStyle
  readonly icon?: string
  readonly art?: string
  readonly span?: Span
}

/**
 * Semantically resolved shape node in the IR tree.
 */
export interface ResolvedShapeNode extends ResolvedNodeCommon {
  readonly nodeType: 'shape'
  readonly shape: ShapeKind
  readonly z?: number
  readonly plane?: IsoPlane
  readonly depth?: number
  readonly wall?: WallStyle
  readonly mono?: boolean
  readonly divider?: boolean
  readonly from?: number
  readonly to?: number
  readonly step?: number
  readonly ticks?: readonly AxisTickValue[]
  readonly labels?: readonly string[]
  readonly stops?: readonly string[]
  readonly unit?: string
  readonly dir?: AxisDir
  readonly arrow?: ArrowKind
  readonly length?: number
  readonly lanes?: readonly string[]
  readonly state?: StateKind
  readonly parsedFields?: readonly FieldEntry[]
  readonly children: readonly ResolvedNode[]
}

/**
 * Semantically resolved branch inside a multi-branch `alt ... else ...`
 * combined fragment.
 */
export interface ResolvedSequenceBranch {
  readonly label?: string
  readonly wireIds: readonly string[]
  readonly noteIds?: readonly string[]
  readonly frames: readonly ResolvedSequenceFrame[]
  readonly span?: Span
}

/**
 * Semantically resolved combined fragment block (`alt`, `loop`, `opt`)
 * inside a `sequence` container.
 */
export interface ResolvedSequenceFrame {
  readonly id: string
  readonly kind: SequenceFrameKind
  readonly label?: string
  readonly wireIds: readonly string[]
  readonly noteIds?: readonly string[]
  readonly frames: readonly ResolvedSequenceFrame[]
  readonly branches?: readonly ResolvedSequenceBranch[]
  readonly span?: Span
}

/**
 * Semantically resolved top phase/interval header inside a `lanes` timeline
 * container.
 */
export interface ResolvedLanePhase {
  readonly id: string
  readonly label?: string
  readonly from: number
  readonly to: number
  readonly accent: boolean
  readonly color?: ColorValue
  readonly layer?: string
  readonly span?: Span
}

/**
 * Semantically resolved container node in the IR tree.
 */
export interface ResolvedContainerNode extends ResolvedNodeCommon {
  readonly nodeType: 'container'
  readonly layout: LayoutKind
  readonly children: readonly ResolvedNode[]
  readonly gap?: number
  readonly colGap?: number
  readonly rowGap?: number
  readonly padding?: number
  readonly justify?: Justify
  readonly cols?: number
  readonly wrap?: boolean
  readonly dir?: AutoDir
  readonly dz?: number
  readonly ticks?: readonly string[]
  readonly frames?: readonly ResolvedSequenceFrame[]
  readonly phases?: readonly ResolvedLanePhase[]
}

export type ResolvedNode = ResolvedShapeNode | ResolvedContainerNode

/**
 * Semantically resolved wire hoisted from top-level or container scope.
 */
export interface ResolvedWire {
  readonly id: string
  readonly from: EndpointRef
  readonly to: EndpointRef
  readonly scopeId?: string
  readonly style: WireStyle
  readonly curve?: WireCurve
  readonly arrow: ArrowKind
  readonly mid?: WireMidMarker
  readonly start?: WireEndMarker
  readonly end?: WireEndMarker
  readonly label?: string
  readonly via?: readonly Point[]
  readonly at?: Point
  readonly layer?: string
  readonly accent: boolean
  readonly color?: ColorValue
  readonly span?: Span
}

/**
 * Semantically resolved dimension callout.
 */
export interface ResolvedDim {
  readonly id: string
  readonly from: EndpointRef | Point
  readonly to: EndpointRef | Point
  readonly label?: string
  readonly offset?: number
  readonly accent: boolean
  readonly color?: ColorValue
  readonly layer?: string
  readonly span?: Span
}

/**
 * Semantically resolved annotation note.
 */
export interface ResolvedNote {
  readonly id: string
  readonly to: EndpointRef | Point
  readonly at?: Point
  readonly side?: NoteSide
  readonly dist?: number
  readonly text: string
  readonly n?: string
  readonly layer?: string
  readonly span?: Span
}

/**
 * Semantically resolved geometric mark.
 */
export interface ResolvedMark {
  readonly id: string
  readonly kind: MarkKind
  readonly at: EndpointRef | Point
  readonly r?: number
  readonly to?: EndpointRef | Point
  readonly ticks?: number
  readonly labels?: readonly string[]
  readonly accent: boolean
  readonly color?: ColorValue
  readonly layer?: string
  readonly span?: Span
}

/**
 * Semantically resolved presentation step.
 */
export interface ResolvedStep {
  readonly id: string
  readonly index: number
  readonly title: string
  readonly caption?: string
  readonly focus: readonly string[]
  readonly wires: readonly string[]
  readonly layers: readonly string[]
  readonly span?: Span
}

/**
 * Semantically resolved visibility layer.
 */
export interface ResolvedLayer {
  readonly id: string
  readonly label: string
  readonly visible: boolean
  readonly span?: Span
}

/**
 * Canonical resolved IR produced by semantic analysis before layout and
 * routing.
 */
export interface AnalyzedLineform {
  readonly spec: LineformSpec
  readonly variant: Variant
  readonly theme?: string
  readonly accent?: ColorValue
  readonly projection: Projection
  readonly grid?: GridSpec
  readonly seed: number
  readonly title?: string
  readonly caption?: string
  readonly canvas?: Point
  readonly origin?: Point
  readonly portLabels?: boolean
  readonly symbols?: Readonly<Record<string, SymbolDef>>
  readonly nodes: readonly ResolvedNode[]
  readonly nodeIndex: ReadonlyMap<string, ResolvedNode>
  readonly shortIdIndex: ReadonlyMap<string, readonly string[]>
  readonly wires: readonly ResolvedWire[]
  readonly dims: readonly ResolvedDim[]
  readonly notes: readonly ResolvedNote[]
  readonly marks: readonly ResolvedMark[]
  readonly steps: readonly ResolvedStep[]
  readonly layers: readonly ResolvedLayer[]
  readonly analysis: LineformAnalysis
  readonly diagnostics: readonly Diagnostic[]
}

/**
 * Concrete positioned port on a {@link PlannedPart}.
 */
export interface PlannedPort {
  readonly id: string
  readonly side: Side
  readonly at: Point
  readonly along: number
  readonly label?: string
}

/**
 * External label anchor for narrow shapes (e.g. timeline `bar` or `region`
 * slivers) whose label cannot legibly fit inside the box.
 */
export interface PlannedExternalLabel {
  readonly at: Point
  readonly anchor: 'start' | 'middle' | 'end'
  readonly rect: Rect
}

/**
 * Computed overflow-safe typography fit for a laid-out {@link PlannedPart}
 * when its label exceeds the inner box width.
 */
export interface PlannedPartTextFit {
  readonly labelLines?: readonly string[]
  readonly fontSize?: number
  readonly lineHeight?: number
  readonly maxTextWidth?: number
  readonly external?: PlannedExternalLabel
}

/**
 * A single calibrated tick or discrete stop along a laid-out `axis` part.
 */
export interface PlannedAxisTick {
  readonly key: string
  readonly at: Point
  readonly along: number
  readonly value?: number
  readonly label?: string
}

/**
 * Planned geometry and calibration metadata for a laid-out `axis` shape.
 */
export interface PlannedAxis {
  readonly dir: AxisDir
  readonly start: Point
  readonly end: Point
  readonly arrow: ArrowKind
  readonly ticks: readonly PlannedAxisTick[]
  readonly unit?: string
  readonly discrete?: boolean
}

/**
 * Laid-out visual part or group frame ready for rendering.
 */
export interface PlannedPart {
  readonly key: string
  readonly scopedId: string
  readonly shortId?: string
  readonly parentId?: string
  readonly shape: ShapeKind
  readonly rect: Rect
  readonly fill: Fill
  readonly accent: boolean
  readonly color?: ColorValue
  readonly label?: string
  readonly sub?: string
  readonly detail?: string
  readonly href?: string
  readonly layer?: string
  readonly align?: Align
  readonly portLabels?: boolean
  readonly state?: StateKind
  readonly parsedFields?: readonly FieldEntry[]
  readonly ports: readonly PlannedPort[]
  readonly textFit?: PlannedPartTextFit
  /**
   * Isometric only: SVG transform laying the part on its plane.
   */
  readonly plane?: string
  /**
   * Isometric only: semantic orientation of the part (`xy`, `xz`, or `yz`).
   */
  readonly planeOrientation?: IsoPlane
  /**
   * Isometric only: custom extrusion height in grid units.
   */
  readonly depth?: number
  /**
   * Isometric only: extrusion wall finish (`solid`, `dots`, or `layered`).
   */
  readonly wall?: WallStyle
  /**
   * Elevation drop shadow style (`none`, `dots`, or `soft`).
   */
  readonly shadow?: ShadowStyle
  /**
   * Container/shape titlebar chrome (`none` or `window`).
   */
  readonly chrome?: ChromeStyle
  /**
   * Renders the primary label in a monospace font family.
   */
  readonly mono?: boolean
  /**
   * Corner radius preset (`default`, `sharp`, `pill`) or explicit px value.
   */
  readonly radius?: RadiusStyle
  /**
   * Renders a hairline rule separating `label` and `sub`.
   */
  readonly divider?: boolean
  /**
   * Pluggable compact glyph key resolved via host `icons` or `@symbol`.
   */
  readonly icon?: string
  /**
   * Pluggable full-interior SVG artwork key resolved via host `art` or
   * `@symbol`.
   */
  readonly art?: string
  /**
   * Calibrated 1D axis rail, ticks/stops, arrow, and unit metadata for
   * `axis` shapes.
   */
  readonly axis?: PlannedAxis
  /**
   * Isometric only: slab thickness beneath the top face, in SVG pixels.
   */
  readonly drop?: number
  /**
   * Isometric only: elevation in grid units.
   */
  readonly z?: number
  readonly isGroup?: boolean
  readonly border?: GroupBorder
  readonly badge?: string
  readonly span?: Span
}

/**
 * Routed wire polyline and SVG path ready for rendering.
 */
export interface PlannedWire {
  readonly id: string
  readonly points: readonly Point[]
  readonly d: string
  readonly style: WireStyle
  readonly curve?: WireCurve
  readonly arrow: ArrowKind
  readonly mid?: WireMidMarker
  readonly start?: WireEndMarker
  readonly end?: WireEndMarker
  readonly midAt?: Point
  readonly midAngle?: number
  readonly ends: readonly [string, string]
  readonly label?: string
  readonly labelAt?: Point
  /**
   * Isometric only: upper plate scopedId to draw this wire under.
   */
  readonly under?: string
  readonly layer?: string
  readonly accent: boolean
  readonly color?: ColorValue
  readonly span?: Span
}

/**
 * Laid-out dimension line with extension lines and label anchor.
 */
export interface PlannedDim {
  readonly key: string
  readonly line: readonly [Point, Point]
  readonly extensions: readonly (readonly [Point, Point])[]
  readonly label?: string
  readonly labelAt: Point
  readonly vertical: boolean
  readonly accent: boolean
  readonly color?: ColorValue
  readonly layer?: string
}

/**
 * Laid-out annotation callout with leader target and text anchor.
 */
export interface PlannedNote {
  readonly key: string
  readonly target: Point
  readonly anchor: Point
  readonly text: string
  readonly n?: string
  readonly part?: string
  readonly flip: boolean
  readonly layer?: string
}

/**
 * A single tick mark along a planned `axis` mark.
 */
export interface PlannedMarkTick {
  readonly at: Point
  readonly label?: string
}

/**
 * Laid-out geometric construction mark.
 */
export interface PlannedMark {
  readonly key: string
  readonly kind: MarkKind
  readonly at: Point
  readonly r: number
  readonly to?: Point
  readonly ticks: readonly PlannedMarkTick[]
  readonly accent: boolean
  readonly color?: ColorValue
  readonly layer?: string
}

/**
 * Laid-out vertical lifeline beneath a `sequence` participant.
 */
export interface PlannedLifeline {
  readonly partId: string
  readonly x: number
  readonly y1: number
  readonly y2: number
  readonly color?: ColorValue
  readonly layer?: string
}

/**
 * Laid-out combined fragment frame (`alt`, `loop`, `opt`) in a `sequence`
 * diagram, with optional dashed divider Y coordinates for `else` branches.
 */
export interface PlannedSequenceFrame {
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
 * Interactive walkthrough step bound to scene IDs.
 */
export interface PlannedStep {
  readonly id: string
  readonly index: number
  readonly title: string
  readonly caption?: string
  readonly focus: readonly string[]
  readonly wires: readonly string[]
  readonly layers: readonly string[]
}

/**
 * Toggleable layer metadata bound to scene elements.
 */
export interface PlannedLayer {
  readonly id: string
  readonly label: string
  readonly visible: boolean
}

/**
 * Complete laid-out and routed scene graph consumed by the SVG renderer and
 * interactive controllers.
 */
export interface LineformScene {
  readonly width: number
  readonly height: number
  readonly field: Rect
  readonly variant: Variant
  readonly theme?: string
  readonly accent?: ColorValue
  readonly iso: boolean
  readonly grid?: GridSpec
  readonly symbols?: Readonly<Record<string, SymbolDef>>
  readonly seed: number
  readonly title?: string
  readonly caption?: string
  readonly portLabels?: boolean
  readonly parts: readonly PlannedPart[]
  readonly groups: readonly PlannedPart[]
  readonly wires: readonly PlannedWire[]
  readonly dims: readonly PlannedDim[]
  readonly notes: readonly PlannedNote[]
  readonly marks: readonly PlannedMark[]
  readonly lifelines?: readonly PlannedLifeline[]
  readonly frames?: readonly PlannedSequenceFrame[]
  readonly steps: readonly PlannedStep[]
  readonly layers: readonly PlannedLayer[]
  readonly analysis: LineformAnalysis
  readonly diagnostics: readonly Diagnostic[]
}
