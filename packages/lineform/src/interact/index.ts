/**
 * Public entrypoint for the framework-agnostic Lineform interaction state
 * machine, viewport controller, and inspector helpers.
 */

import { ANSI_COLORS, isAnsiColor, isSafeCssColor } from '../ir'
import {
  clearHover,
  clearPin,
  clearStep,
  createInteractionState as createState,
  getInspectorInfo as inspect,
  getInteractionSnapshot as snapshot,
  goToStep as goStep,
  hoverPart,
  hoverWire,
  nextStep,
  pinPart as pin,
  prevStep,
  resetLayers,
  setLayerVisible as setLayer,
  setTraceMode as trace,
  setViewport,
  toggleLayer,
  togglePinPart as togglePin,
} from './state'
import {
  createViewport,
  fitToBox as fit,
  panBy as pan,
  resetViewport,
  viewportTransform as transform,
  zoomAt as zoom,
  zoomIn,
  zoomOut,
} from './viewport'

export {
  ANSI_COLORS,
  clearHover,
  clearPin,
  clearStep,
  createState,
  createViewport,
  fit,
  goStep,
  hoverPart,
  hoverWire,
  inspect,
  isAnsiColor,
  isSafeCssColor,
  nextStep,
  pan,
  pin,
  prevStep,
  resetLayers,
  resetViewport,
  setLayer,
  setViewport,
  snapshot,
  toggleLayer,
  togglePin,
  trace,
  transform,
  zoom,
  zoomIn,
  zoomOut,
}

export type {
  AdjacencyGraph,
  TraceMode,
  TraceResult,
  WireEdge,
} from './graph'
export type {
  InspectorConnection,
  InspectorInfo,
  InteractionSnapshot,
  InteractionState,
} from './state'
export type { BoxSize, ViewportOptions, ViewportState } from './viewport'
