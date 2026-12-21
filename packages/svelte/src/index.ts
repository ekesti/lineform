import {
  BLUEPRINT_CORE_VERSION,
  BLUEPRINT_CSS,
  MARGIN,
  STYLE_VARIANTS,
  UNIT,
  analyzeBlueprint,
  applyFix,
  compileBlueprint,
  compileBlueprintSvg,
  createInteractionState,
  createVariant,
  formatBlueprint,
  formatDiagnostic,
  getInspectorInfo,
  getInteractionSnapshot,
  layoutBlueprint,
  parseBlueprint,
  renderSvg,
  resolveVariant,
  viewportTransform,
} from '@ekesti/blueprint-core'
import type { Component } from 'svelte'

import BlueprintComponent from './blueprint.svelte'
import {
  findBlueprintTarget,
  resolveBlueprintInput,
  resolveLabels,
  syncSvgClasses,
} from './dom.ts'
import { createHoverScheduler } from './hover.ts'
import {
  backdropFade,
  captionSwap,
  expandAndRotate,
  hudSlide,
  motionDuration,
  readViewportMetrics,
  slideFade,
  wheelZoomFactor,
} from './motion.ts'
import ShotComponent from './shot.svelte'
import type { BlueprintProps, ShotProps } from './types.ts'

export const BLUEPRINT_SVELTE_VERSION = BLUEPRINT_CORE_VERSION
export const Blueprint: Component<BlueprintProps> = BlueprintComponent
export const Shot: Component<ShotProps> = ShotComponent

export {
  BLUEPRINT_CSS,
  MARGIN,
  STYLE_VARIANTS,
  UNIT,
  analyzeBlueprint,
  applyFix,
  backdropFade,
  captionSwap,
  compileBlueprint,
  compileBlueprintSvg,
  createHoverScheduler,
  createInteractionState,
  createVariant,
  expandAndRotate,
  findBlueprintTarget,
  formatBlueprint,
  formatDiagnostic,
  getInspectorInfo,
  getInteractionSnapshot,
  hudSlide,
  layoutBlueprint,
  motionDuration,
  parseBlueprint,
  readViewportMetrics,
  renderSvg,
  resolveBlueprintInput,
  resolveLabels,
  resolveVariant,
  slideFade,
  syncSvgClasses,
  viewportTransform,
  wheelZoomFactor,
}

export type {
  BlueprintScene,
  BlueprintSpec,
  CompileOptions,
  CompileResult,
  ContainerNodeSpec,
  Diagnostic,
  DimSpec,
  Fill,
  FixSuggestion,
  InspectorConnection,
  InspectorInfo,
  InteractionSnapshot,
  InteractionState,
  LayerSpec,
  LayoutKind,
  MarkSpec,
  NodeSpec,
  NoteSpec,
  PlannedDim,
  PlannedLayer,
  PlannedMark,
  PlannedNote,
  PlannedPart,
  PlannedPort,
  PlannedStep,
  PlannedWire,
  Point,
  PortSpec,
  Projection,
  Rect,
  RenderSvgOptions,
  ShapeKind,
  ShapeNodeSpec,
  Side,
  StepSpec,
  StyleVariantConfig,
  TraceMode,
  Variant,
  ViewportState,
  WireSpec,
  WireStyle,
} from '@ekesti/blueprint-core'
export type { BlueprintTarget, ClassListLike, ElementLike } from './dom.ts'
export type {
  HoverScheduler,
  HoverSchedulerOptions,
  TimerHandle,
} from './hover.ts'
export type {
  CaptionSwapParams,
  ExpandRotateParams,
  HudSlideParams,
  SlideFadeParams,
  ViewportMetrics,
} from './motion.ts'
export type {
  BlueprintLabels,
  BlueprintProps,
  ResolvedBlueprintLabels,
  ShotNote,
  ShotProps,
} from './types.ts'
