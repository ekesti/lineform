/**
 * Public entrypoint for the framework-agnostic Blueprint interaction state
 * machine, adjacency tracer, and viewport transform utilities.
 */

import {
  buildAdjacencyGraph,
  traceFromPart,
  traceFromWire,
} from './graph.ts'
import {
  clearHover,
  clearPin,
  clearStep,
  createInteractionState,
  getInspectorInfo,
  getInteractionSnapshot,
  goToStep,
  hoverPart,
  hoverWire,
  nextStep,
  pinPart,
  prevStep,
  resetLayers,
  setLayerVisible,
  setTraceMode,
  setViewport,
  toggleLayer,
  togglePinPart,
} from './state.ts'
import {
  DEFAULT_MAX_SCALE,
  DEFAULT_MIN_SCALE,
  DEFAULT_ZOOM_FACTOR,
  clampScale,
  createViewport,
  fitToBox,
  isIdentityViewport,
  panBy,
  resetViewport,
  viewportTransform,
  zoomAt,
  zoomIn,
  zoomOut,
} from './viewport.ts'

export const INTERACT_MODULE_READY = true as const

export {
  DEFAULT_MAX_SCALE,
  DEFAULT_MIN_SCALE,
  DEFAULT_ZOOM_FACTOR,
  buildAdjacencyGraph,
  clampScale,
  clearHover,
  clearPin,
  clearStep,
  createInteractionState,
  createViewport,
  fitToBox,
  getInspectorInfo,
  getInteractionSnapshot,
  goToStep,
  hoverPart,
  hoverWire,
  isIdentityViewport,
  nextStep,
  panBy,
  pinPart,
  prevStep,
  resetLayers,
  resetViewport,
  setLayerVisible,
  setTraceMode,
  setViewport,
  toggleLayer,
  togglePinPart,
  traceFromPart,
  traceFromWire,
  viewportTransform,
  zoomAt,
  zoomIn,
  zoomOut,
}

export type {
  AdjacencyGraph,
  TraceMode,
  TraceResult,
  WireEdge,
} from './graph.ts'
export type {
  InspectorConnection,
  InspectorInfo,
  InteractionSnapshot,
  InteractionState,
} from './state.ts'
export type { BoxSize, ViewportOptions, ViewportState } from './viewport.ts'
