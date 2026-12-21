import {
  LINEFORM_VERSION,
  LINEFORM_CSS,
  MARGIN,
  STYLE_VARIANTS,
  UNIT,
  analyzeLineform,
  applyFix,
  compileLineform,
  compileLineformSvg,
  createInteractionState,
  createVariant,
  formatLineform,
  formatDiagnostic,
  getInspectorInfo,
  getInteractionSnapshot,
  layoutLineform,
  parseLineform,
  renderSvg,
  resolveVariant,
  viewportTransform,
} from 'lineform'
import type { Component } from 'svelte'

import {
  findLineformTarget,
  resolveLineformInput,
  resolveLabels,
  syncSvgClasses,
} from './dom'
import { createHoverScheduler } from './hover'
import LineformComponent from './lineform.svelte'
import {
  backdropFade,
  captionSwap,
  computeMorphDelta,
  expandAndRotate,
  hudSlide,
  motionDuration,
  readViewportMetrics,
  slideFade,
  wheelZoomFactor,
} from './motion'
import { computeScrollFade, scrollFade } from './scroll-fade'
import ShotComponent from './shot.svelte'
import type { LineformProps, ShotProps } from './types'

export const LINEFORM_SVELTE_VERSION = LINEFORM_VERSION
export const Lineform: Component<LineformProps> = LineformComponent
export const Shot: Component<ShotProps> = ShotComponent

export {
  LINEFORM_CSS,
  MARGIN,
  STYLE_VARIANTS,
  UNIT,
  analyzeLineform,
  applyFix,
  backdropFade,
  captionSwap,
  compileLineform,
  compileLineformSvg,
  computeMorphDelta,
  computeScrollFade,
  createHoverScheduler,
  createInteractionState,
  createVariant,
  expandAndRotate,
  findLineformTarget,
  formatLineform,
  formatDiagnostic,
  getInspectorInfo,
  getInteractionSnapshot,
  hudSlide,
  layoutLineform,
  motionDuration,
  parseLineform,
  readViewportMetrics,
  renderSvg,
  resolveLineformInput,
  resolveLabels,
  resolveVariant,
  scrollFade,
  slideFade,
  syncSvgClasses,
  viewportTransform,
  wheelZoomFactor,
}

export type {
  LineformScene,
  LineformSpec,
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
} from 'lineform'
export type { LineformTarget, ClassListLike, ElementLike } from './dom'
export type {
  HoverScheduler,
  HoverSchedulerOptions,
  TimerHandle,
} from './hover'
export type {
  CaptionSwapParams,
  ExpandRotateParams,
  HudSlideParams,
  MorphDelta,
  MorphDeltaOptions,
  MorphRect,
  SlideFadeParams,
  ViewportMetrics,
} from './motion'
export type {
  ScrollFadeElement,
  ScrollFadeHost,
  ScrollFadeState,
} from './scroll-fade'
export type {
  LineformLabels,
  LineformProps,
  ResolvedLineformLabels,
  ShotNote,
  ShotProps,
} from './types'
