import { applyFix, formatDiagnostic, hasErrors } from './ir/diagnostics.ts'
import { IR_SCHEMA_VERSION } from './ir/index.ts'
import { LineIndex, mergeSpans } from './ir/span.ts'

export const BLUEPRINT_CORE_VERSION = '0.1.0'

export {
  IR_SCHEMA_VERSION,
  LineIndex,
  applyFix,
  formatDiagnostic,
  hasErrors,
  mergeSpans,
}

export type { Position, Span } from './ir/span.ts'
export type {
  Diagnostic,
  FixSuggestion,
  RelatedInfo,
  Severity,
} from './ir/diagnostics.ts'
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
} from './ir/spec.ts'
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
} from './ir/scene.ts'
