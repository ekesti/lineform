import { analyzeLineform as analyze } from './analyze'
import { compile, render } from './compile'
import {
  formatLineform as format,
  lexLineform as lex,
  parseLineform as parse,
} from './dsl'
import {
  applyFix as fix,
  formatDiagnostic as report,
} from './ir/diagnostics'
import { layoutLineform as layout } from './layout'
import {
  BUILTIN_THEMES_CSS as THEMES_CSS,
  LINEFORM_CSS as CSS,
  LINEFORM_THEMES as THEMES,
  STYLE_VARIANTS as VARIANTS,
  createTheme as theme,
  createVariant as variant,
  renderThemeCss as themeCss,
  resolveTheme,
  resolveVariant,
} from './svg'

export const VERSION = '0.3.0'

export {
  CSS,
  THEMES,
  THEMES_CSS,
  VARIANTS,
  analyze,
  compile,
  fix,
  format,
  layout,
  lex,
  parse,
  render,
  report,
  resolveTheme,
  resolveVariant,
  theme,
  themeCss,
  variant,
}

export type { Options, Result } from './compile'
export type { LexResult, ParseResult, Token, TokenKind } from './dsl'
export type { InteractionSnapshot } from './interact'
export type {
  Diagnostic,
  FixSuggestion as Fix,
  RelatedInfo,
  Severity,
} from './ir/diagnostics'
export type {
  AnalyzedLineform as Analyzed,
  EndpointRef,
  LineformAnalysis as Analysis,
  LineformScene as Scene,
  MarkerKind,
  PlannedDim,
  PlannedExternalLabel,
  PlannedLayer,
  PlannedLifeline,
  PlannedMark,
  PlannedMarkTick,
  PlannedNote,
  PlannedPart,
  PlannedPartTextFit,
  PlannedPort,
  PlannedSequenceFrame,
  PlannedStep,
  PlannedWire,
  Rect,
  ResolvedContainerNode,
  ResolvedDim,
  ResolvedLanePhase,
  ResolvedLayer,
  ResolvedMark,
  ResolvedNode,
  ResolvedNodeCommon,
  ResolvedNote,
  ResolvedPortSpec,
  ResolvedSequenceBranch,
  ResolvedSequenceFrame,
  ResolvedShapeNode,
  ResolvedStep,
  ResolvedWire,
  RoutingComplexity,
} from './ir/scene'
export type {
  AnsiColor,
  BuiltinThemeName as ThemeName,
  ColorName,
  ColorValue as Color,
} from './ir/color'
export type { Position, Span } from './ir/span'
export type {
  Align,
  ArrowKind,
  AutoDir,
  ContainerNodeSpec,
  DimSpec,
  FieldEntry,
  Fill,
  GroupBorder,
  Justify,
  LanePhaseSpec,
  LayerSpec,
  LayoutKind,
  LineformSpec as Spec,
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
  SequenceBranchSpec,
  SequenceFrameKind,
  SequenceFrameSpec,
  SequenceItemSpec,
  ShapeKind,
  ShapeNodeSpec,
  Side,
  StateKind,
  StepSpec,
  StylePresetSpec,
  Variant,
  WireCurve,
  WireSpec,
  WireStyle,
} from './ir/spec'
export type {
  CreateThemeOverrides as ThemeOverrides,
  LineformTheme as Theme,
  ShapeRenderContext,
  SketchOptions,
  StyleVariantConfig as VariantConfig,
  ThemePalette,
} from './svg'
