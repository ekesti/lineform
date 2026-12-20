import { applyFix, formatDiagnostic, hasErrors } from './diagnostics.ts'
import { LineIndex, mergeSpans } from './span.ts'

export const IR_SCHEMA_VERSION = 1 as const

export { LineIndex, applyFix, formatDiagnostic, hasErrors, mergeSpans }

export type { Position, Span } from './span.ts'
export type {
  Diagnostic,
  FixSuggestion,
  RelatedInfo,
  Severity,
} from './diagnostics.ts'
export type {
  Align,
  ArrowKind,
  AutoDir,
  BlueprintSpec,
  ContainerNodeSpec,
  DimSpec,
  Fill,
  GroupBorder,
  Justify,
  LayerSpec,
  LayoutKind,
  MarkKind,
  MarkSpec,
  NodeCommonSpec,
  NodeSpec,
  NoteSide,
  NoteSpec,
  Point,
  PortObjectSpec,
  PortSpec,
  Projection,
  RelativeAnchor,
  ShapeKind,
  ShapeNodeSpec,
  Side,
  StepSpec,
  Variant,
  WireSpec,
  WireStyle,
} from './spec.ts'
export type {
  AnalyzedBlueprint,
  BlueprintAnalysis,
  BlueprintScene,
  EndpointRef,
  MarkerKind,
  PlannedDim,
  PlannedLayer,
  PlannedMark,
  PlannedMarkTick,
  PlannedNote,
  PlannedPart,
  PlannedPort,
  PlannedStep,
  PlannedWire,
  Rect,
  ResolvedContainerNode,
  ResolvedDim,
  ResolvedLayer,
  ResolvedMark,
  ResolvedNode,
  ResolvedNodeCommon,
  ResolvedNote,
  ResolvedPortSpec,
  ResolvedShapeNode,
  ResolvedStep,
  ResolvedWire,
  RoutingComplexity,
} from './scene.ts'
