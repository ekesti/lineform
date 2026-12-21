/**
 * Pure, framework-agnostic interaction state machine for Blueprint
 * diagrams: hover preview, click-to-pin tracing, stepped walkthroughs,
 * layer toggles, inspector resolution, and pan/zoom viewport state.
 */

import type {
  BlueprintScene,
  ColorValue,
  FieldEntry,
  PlannedPart,
  PlannedPort,
  PlannedStep,
  ShapeKind,
  StateKind,
} from '../ir'
import { buildAdjacencyGraph, traceFromPart, traceFromWire } from './graph'
import type { AdjacencyGraph, TraceMode, TraceResult } from './graph'
import { createViewport } from './viewport'
import type { ViewportOptions, ViewportState } from './viewport'

/**
 * Connected neighbor summary displayed in a part inspector.
 */
export interface InspectorConnection {
  readonly partId: string
  readonly label: string
  readonly wireId: string
  readonly wireLabel?: string
}

/**
 * Rich metadata assembled for inspecting a selected or hovered part.
 */
export interface InspectorInfo {
  readonly id: string
  readonly label: string
  readonly note?: string
  readonly detail?: string
  readonly shape: ShapeKind
  readonly color?: ColorValue
  readonly badge?: string
  readonly state?: StateKind
  readonly fields?: readonly FieldEntry[]
  readonly layer?: string
  readonly href?: string
  readonly ports: readonly PlannedPort[]
  readonly incoming: readonly InspectorConnection[]
  readonly outgoing: readonly InspectorConnection[]
}

/**
 * Immutable interaction controller state.
 */
export interface InteractionState {
  readonly scene: BlueprintScene
  readonly graph: AdjacencyGraph
  readonly hoveredPart?: string
  readonly hoveredWire?: string
  readonly pinnedPart?: string
  readonly traceMode: TraceMode
  readonly activeStepIndex: number
  readonly hiddenLayers: ReadonlySet<string>
  readonly viewport: ViewportState
}

/**
 * Derived interaction snapshot consumed by renderers and UI overlays.
 */
export interface InteractionSnapshot {
  readonly activeParts: ReadonlySet<string>
  readonly activeWires: ReadonlySet<string>
  readonly hiddenLayers: ReadonlySet<string>
  readonly dimmed: boolean
  readonly pinnedPart?: string
  readonly hoveredPart?: string
  readonly hoveredWire?: string
  readonly traceMode: TraceMode
  readonly activeStepIndex: number
  readonly activeStep?: PlannedStep
  readonly inspectedPart?: InspectorInfo
  readonly viewport: ViewportState
}

function default_hidden_layers(scene: BlueprintScene): ReadonlySet<string> {
  const hidden = new Set<string>()
  for (const layer of scene.layers) {
    if (!layer.visible) hidden.add(layer.id)
  }
  return hidden
}

/**
 * Creates the initial {@link InteractionState} for a {@link BlueprintScene}.
 */
export function createInteractionState(
  scene: BlueprintScene,
  viewport?: ViewportOptions,
): InteractionState {
  return {
    scene,
    graph: buildAdjacencyGraph(scene),
    traceMode: 'direct',
    activeStepIndex: -1,
    hiddenLayers: default_hidden_layers(scene),
    viewport: createViewport(viewport),
  }
}

/**
 * Updates hover preview to `partId` (clears any hovered wire).
 */
export function hoverPart(
  state: InteractionState,
  partId: string | undefined,
): InteractionState {
  if (state.hoveredPart === partId && state.hoveredWire === undefined) {
    return state
  }
  return { ...state, hoveredPart: partId, hoveredWire: undefined }
}

/**
 * Updates hover preview to `wireId` (clears any hovered part).
 */
export function hoverWire(
  state: InteractionState,
  wireId: string | undefined,
): InteractionState {
  if (state.hoveredWire === wireId && state.hoveredPart === undefined) {
    return state
  }
  return { ...state, hoveredPart: undefined, hoveredWire: wireId }
}

/**
 * Clears both hovered part and hovered wire.
 */
export function clearHover(state: InteractionState): InteractionState {
  if (state.hoveredPart === undefined && state.hoveredWire === undefined) {
    return state
  }
  return { ...state, hoveredPart: undefined, hoveredWire: undefined }
}

/**
 * Pins focus onto `partId` (or clears the pin when `undefined`).
 */
export function pinPart(
  state: InteractionState,
  partId: string | undefined,
): InteractionState {
  if (state.pinnedPart === partId) return state
  return { ...state, pinnedPart: partId }
}

/**
 * Toggles pinned focus for `partId`.
 */
export function togglePinPart(
  state: InteractionState,
  partId: string,
): InteractionState {
  const next = state.pinnedPart === partId ? undefined : partId
  return { ...state, pinnedPart: next }
}

/**
 * Changes the graph trace traversal mode (`direct`, `upstream`,
 * `downstream`, `all`).
 */
export function setTraceMode(
  state: InteractionState,
  traceMode: TraceMode,
): InteractionState {
  if (state.traceMode === traceMode) return state
  return { ...state, traceMode }
}

/**
 * Clears the currently pinned part.
 */
export function clearPin(state: InteractionState): InteractionState {
  return pinPart(state, undefined)
}

/**
 * Navigates to a specific step index (or clears step mode when `< 0`).
 */
export function goToStep(
  state: InteractionState,
  index: number,
): InteractionState {
  const count = state.scene.steps.length
  if (count === 0 || index < 0) {
    return state.activeStepIndex === -1
      ? state
      : { ...state, activeStepIndex: -1 }
  }
  const clamped = Math.min(index, count - 1)
  if (state.activeStepIndex === clamped) return state
  return { ...state, activeStepIndex: clamped }
}

/**
 * Advances to the next walkthrough step, wrapping around to step `0`.
 */
export function nextStep(state: InteractionState): InteractionState {
  const count = state.scene.steps.length
  if (count === 0) return state
  const next =
    state.activeStepIndex < 0 ? 0 : (state.activeStepIndex + 1) % count
  return { ...state, activeStepIndex: next }
}

/**
 * Moves to the previous walkthrough step, wrapping to the last step.
 */
export function prevStep(state: InteractionState): InteractionState {
  const count = state.scene.steps.length
  if (count === 0) return state
  const prev =
    state.activeStepIndex <= 0 ? count - 1 : state.activeStepIndex - 1
  return { ...state, activeStepIndex: prev }
}

/**
 * Exits active walkthrough step mode.
 */
export function clearStep(state: InteractionState): InteractionState {
  return goToStep(state, -1)
}

/**
 * Toggles visibility for `layerId`.
 */
export function toggleLayer(
  state: InteractionState,
  layerId: string,
): InteractionState {
  const next = new Set(state.hiddenLayers)
  if (next.has(layerId)) {
    next.delete(layerId)
  } else {
    next.add(layerId)
  }
  return { ...state, hiddenLayers: next }
}

/**
 * Explicitly sets visibility for `layerId`.
 */
export function setLayerVisible(
  state: InteractionState,
  layerId: string,
  visible: boolean,
): InteractionState {
  const isHidden = state.hiddenLayers.has(layerId)
  if (visible && !isHidden) return state
  if (!visible && isHidden) return state
  return toggleLayer(state, layerId)
}

/**
 * Restores all layers to their default visibility declared in the scene.
 */
export function resetLayers(state: InteractionState): InteractionState {
  return { ...state, hiddenLayers: default_hidden_layers(state.scene) }
}

/**
 * Replaces the viewport transform in `state`.
 */
export function setViewport(
  state: InteractionState,
  viewport: ViewportState,
): InteractionState {
  return { ...state, viewport }
}

function find_part_by_id(
  scene: BlueprintScene,
  partId: string,
): PlannedPart | undefined {
  return (
    scene.parts.find(
      (part) => part.scopedId === partId || part.key === partId,
    ) ??
    scene.groups.find(
      (group) => group.scopedId === partId || group.key === partId,
    )
  )
}

function label_for_part(scene: BlueprintScene, partId: string): string {
  const found = find_part_by_id(scene, partId)
  if (!found) return partId
  return found.label ?? found.shortId ?? found.scopedId
}

function make_connection(
  scene: BlueprintScene,
  partId: string,
  wireId: string,
  wireLabel: string | undefined,
): InspectorConnection {
  const base: InspectorConnection = {
    partId,
    label: label_for_part(scene, partId),
    wireId,
  }
  return wireLabel === undefined ? base : { ...base, wireLabel }
}

function collect_connections(
  scene: BlueprintScene,
  partId: string,
): {
  readonly incoming: readonly InspectorConnection[]
  readonly outgoing: readonly InspectorConnection[]
} {
  const incoming: InspectorConnection[] = []
  const outgoing: InspectorConnection[] = []

  for (const wire of scene.wires) {
    const [from, to] = wire.ends
    if (to === partId) {
      incoming.push(make_connection(scene, from, wire.id, wire.label))
    }
    if (from === partId) {
      outgoing.push(make_connection(scene, to, wire.id, wire.label))
    }
  }

  return { incoming, outgoing }
}

function optional_entry<K extends string, V>(
  key: K,
  value: V | undefined,
): Partial<Record<K, V>> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, V>)
}

function optional_part_meta(
  part: PlannedPart,
): Pick<InspectorInfo, 'color' | 'badge' | 'state' | 'fields'> {
  const color = part.color ?? (part.accent ? 'accent' : undefined)
  return {
    ...optional_entry('color', color),
    ...optional_entry('badge', part.badge),
    ...optional_entry('state', part.state),
    ...optional_entry('fields', part.parsedFields),
  }
}

function optional_part_fields(
  part: PlannedPart,
): Pick<InspectorInfo, 'note' | 'detail' | 'layer' | 'href'> {
  const out: {
    note?: string
    detail?: string
    layer?: string
    href?: string
  } = {}
  if (part.note !== undefined) out.note = part.note
  if (part.detail !== undefined) out.detail = part.detail
  if (part.layer !== undefined) out.layer = part.layer
  if (part.href !== undefined) out.href = part.href
  return out
}

/**
 * Builds an {@link InspectorInfo} payload for `partId`, including resolved
 * incoming and outgoing neighbor labels, ANSI/custom color, badge, state,
 * and structured record/packet fields.
 */
export function getInspectorInfo(
  scene: BlueprintScene,
  partId: string,
): InspectorInfo | undefined {
  const part = find_part_by_id(scene, partId)
  if (!part) return undefined
  const { incoming, outgoing } = collect_connections(scene, part.scopedId)
  return {
    id: part.scopedId,
    label: part.label ?? part.shortId ?? part.scopedId,
    ...optional_part_fields(part),
    ...optional_part_meta(part),
    shape: part.shape,
    ports: part.ports,
    incoming,
    outgoing,
  }
}

function resolve_active_step(
  state: InteractionState,
): PlannedStep | undefined {
  if (state.activeStepIndex < 0) return undefined
  return state.scene.steps[state.activeStepIndex]
}

function resolve_step_trace(step: PlannedStep | undefined): TraceResult {
  if (!step) {
    return { parts: new Set<string>(), wires: new Set<string>() }
  }
  return {
    parts: new Set<string>(step.focus),
    wires: new Set<string>(step.wires),
  }
}

function resolve_highlight(
  state: InteractionState,
  activeStep: PlannedStep | undefined,
): TraceResult {
  if (state.pinnedPart !== undefined) {
    return traceFromPart(state.graph, state.pinnedPart, state.traceMode)
  }
  if (state.hoveredPart !== undefined) {
    return traceFromPart(state.graph, state.hoveredPart, state.traceMode)
  }
  if (state.hoveredWire !== undefined) {
    return traceFromWire(state.graph, state.hoveredWire)
  }
  return resolve_step_trace(activeStep)
}

function resolve_effective_hidden_layers(
  state: InteractionState,
  activeStep: PlannedStep | undefined,
): ReadonlySet<string> {
  if (!activeStep || activeStep.layers.length === 0) {
    return state.hiddenLayers
  }
  const visibleInStep = new Set(activeStep.layers)
  const hidden = new Set<string>()
  for (const layer of state.scene.layers) {
    if (!visibleInStep.has(layer.id)) {
      hidden.add(layer.id)
    }
  }
  return hidden
}

function snapshot_pointers(
  state: InteractionState,
): Pick<InteractionSnapshot, 'pinnedPart' | 'hoveredPart' | 'hoveredWire'> {
  const out: {
    pinnedPart?: string
    hoveredPart?: string
    hoveredWire?: string
  } = {}
  if (state.pinnedPart !== undefined) out.pinnedPart = state.pinnedPart
  if (state.hoveredPart !== undefined) out.hoveredPart = state.hoveredPart
  if (state.hoveredWire !== undefined) out.hoveredWire = state.hoveredWire
  return out
}

function resolve_inspected_part(
  state: InteractionState,
): InspectorInfo | undefined {
  const id = state.pinnedPart ?? state.hoveredPart
  return id === undefined ? undefined : getInspectorInfo(state.scene, id)
}

/**
 * Computes the derived {@link InteractionSnapshot} from `state`.
 */
export function getInteractionSnapshot(
  state: InteractionState,
): InteractionSnapshot {
  const activeStep = resolve_active_step(state)
  const trace = resolve_highlight(state, activeStep)
  const inspectedPart = resolve_inspected_part(state)
  const extras: {
    activeStep?: PlannedStep
    inspectedPart?: InspectorInfo
  } = {}
  if (activeStep !== undefined) extras.activeStep = activeStep
  if (inspectedPart !== undefined) extras.inspectedPart = inspectedPart

  return {
    activeParts: trace.parts,
    activeWires: trace.wires,
    hiddenLayers: resolve_effective_hidden_layers(state, activeStep),
    dimmed: trace.parts.size > 0 || trace.wires.size > 0,
    ...snapshot_pointers(state),
    traceMode: state.traceMode,
    activeStepIndex: state.activeStepIndex,
    ...extras,
    viewport: state.viewport,
  }
}
