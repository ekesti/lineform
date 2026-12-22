/**
 * Semantic analyzer and IR optimizer transforming a {@link LineformSpec}
 * into a fully resolved {@link AnalyzedLineform}.
 */

import type {
  AnalyzedLineform,
  ContainerNodeSpec,
  Diagnostic,
  DimSpec,
  LanePhaseSpec,
  LayerSpec,
  LineformSpec,
  MarkSpec,
  NodeSpec,
  NoteSpec,
  PortSpec,
  RelativeAnchor,
  ResolvedContainerNode,
  ResolvedDim,
  ResolvedLanePhase,
  ResolvedLayer,
  ResolvedMark,
  ResolvedNode,
  ResolvedNodeCommon,
  ResolvedNote,
  ResolvedPortSpec,
  ResolvedShapeNode,
  ResolvedStep,
  ResolvedWire,
  ShapeNodeSpec,
  Span,
  StepSpec,
  StylePresetSpec,
  WireSpec,
} from '#src/ir'

import { validateAnchors } from './cycles'
import type { AnchorRecord } from './cycles'
import { resolveEndpoint, resolveNodeRef, resolveTarget } from './endpoints'
import type { LookupContext } from './endpoints'
import {
  mergeRecordFieldPorts,
  parseShapeFields,
  resolveColorAndAccent,
  resolveStateKind,
  resolveWireCurve,
  validateAxisDir,
  validateChromeStyle,
  validateColorValue,
  validateGridSpec,
  validateIsoPlane,
  validatePositiveNumber,
  validateRadius,
  validateShadowStyle,
  validateStateMarker,
  validateSymbols,
  validateThemeName,
  validateWallStyle,
  validateWireEndMarker,
  validateWireMidMarker,
} from './fields'
import { computeLineformAnalysis, emitLintWarnings } from './hints'
import { resolveLanesRegionRefs, validateOutOfLanesRegion } from './lanes'
import { findClosest } from './levenshtein'
import { collectSequenceContents } from './sequence'
import type { ScopedNoteEntry, ScopedWireEntry } from './sequence'
import { getSubSpan } from './spans'
import {
  buildStyleMap,
  mergeAnnotationStyle,
  mergeContainerStyle,
  mergeNodeStyle,
  mergeShapeStyle,
  mergeWireStyle,
  resolveStylePresets,
} from './styles'

interface _ScopedDimEntry {
  readonly dim: DimSpec
  readonly scopeId?: string
}

interface _ScopedMarkEntry {
  readonly mark: MarkSpec
  readonly scopeId?: string
}

interface _BuildState {
  readonly nodeIndex: Map<string, ResolvedNode>
  readonly specObjects: Map<string, object>
  readonly firstIdSpans: Map<string, Span>
  readonly shortIdIndex: Map<string, string[]>
  readonly userNodeIds: string[]
  readonly scopedWires: ScopedWireEntry[]
  readonly scopedDims: _ScopedDimEntry[]
  readonly scopedNotes: ScopedNoteEntry[]
  readonly scopedMarks: _ScopedMarkEntry[]
  readonly sequenceWireIds: Set<string>
  readonly anchors: AnchorRecord[]
  readonly usedLayers: Set<string>
  readonly layerIds: ReadonlySet<string>
  readonly styleMap: ReadonlyMap<string, StylePresetSpec>
  readonly diagnostics: Diagnostic[]
  anonCounter: number
}

function compact<T extends object>(raw: Record<string, unknown>): T {
  const out: Record<string, unknown> = {}
  for (const [key, val] of Object.entries(raw)) {
    if (val !== undefined) out[key] = val
  }
  return out as T
}

function normalize_port(port: PortSpec): ResolvedPortSpec {
  if (typeof port === 'string') return { id: port }
  return compact<ResolvedPortSpec>({
    id: port.id,
    side: port.side,
    label: port.label,
    along: port.along,
  })
}

function emit_unknown_layer(
  state: _BuildState,
  layer: string,
  span?: Span,
): void {
  const suggestion = findClosest(layer, state.layerIds)
  const hint = suggestion
    ? `did you mean '${suggestion}'?`
    : 'declare this layer with a top-level `@layer <id>` statement'
  const fix =
    suggestion && span
      ? {
          message: `replace '${layer}' with '${suggestion}'`,
          span,
          replacement: suggestion,
        }
      : undefined
  state.diagnostics.push({
    code: 'LF2005',
    severity: 'error',
    message: `unknown layer '${layer}'`,
    span,
    hint,
    fix,
  })
}

function validate_layer_ref(
  state: _BuildState,
  layer: string | undefined,
  span?: Span,
): void {
  if (layer === undefined) return
  if (state.layerIds.has(layer)) {
    state.usedLayers.add(layer)
    return
  }
  emit_unknown_layer(state, layer, span)
}

function index_short_id(state: _BuildState, node: ResolvedNode): void {
  if (node.shortId === undefined) return
  state.userNodeIds.push(node.scopedId)
  const list = state.shortIdIndex.get(node.shortId) ?? []
  list.push(node.scopedId)
  state.shortIdIndex.set(node.shortId, list)
  if (list.length === 1 && node.shortId !== node.scopedId) {
    state.userNodeIds.push(node.shortId)
  }
}

function register_node_ids(
  state: _BuildState,
  node: ResolvedNode,
  specObj: object,
): void {
  const idSpan = getSubSpan(specObj, 'id', node.span)
  const prev = state.nodeIndex.get(node.scopedId)
  if (prev) {
    const prevSpan = state.firstIdSpans.get(node.scopedId) ?? prev.span
    state.diagnostics.push({
      code: 'LF2001',
      severity: 'error',
      message: `duplicate node id '${node.scopedId}'`,
      span: idSpan,
      related: prevSpan
        ? [{ message: 'first defined here', span: prevSpan }]
        : undefined,
    })
    return
  }
  state.nodeIndex.set(node.scopedId, node)
  if (idSpan) state.firstIdSpans.set(node.scopedId, idSpan)
  index_short_id(state, node)
}

function allocate_node_id(
  state: _BuildState,
  explicitId: string | undefined,
  kind: string,
  scopePrefix?: string,
): { readonly scopedId: string; readonly shortId?: string } {
  if (explicitId !== undefined) {
    const scopedId = scopePrefix
      ? `${scopePrefix}.${explicitId}`
      : explicitId
    return { scopedId, shortId: explicitId }
  }
  state.anonCounter += 1
  return { scopedId: `__${kind}_${state.anonCounter}` }
}

function resolve_common_fields(
  state: _BuildState,
  spec: NodeSpec,
  preset: Partial<StylePresetSpec>,
  scopedId: string,
  shortId: string | undefined,
  parentId: string | undefined,
): ResolvedNodeCommon {
  const styled = mergeNodeStyle(spec, preset)
  const layerSpan = getSubSpan(spec, 'layer', spec.span)
  validate_layer_ref(state, styled.layer, layerSpan)
  const { color, accent } = resolveColorAndAccent(
    styled.color,
    styled.accent,
    state.diagnostics,
    getSubSpan(spec, 'color', spec.span),
  )
  return compact<ResolvedNodeCommon>({
    scopedId,
    shortId,
    parentId,
    label: spec.label,
    sub: spec.sub,
    detail: spec.detail,
    href: spec.href,
    layer: styled.layer,
    at: spec.at,
    size: spec.size,
    nudge: spec.nudge,
    anchor: spec.anchor,
    row: spec.row,
    col: spec.col,
    colSpan: spec.colSpan,
    rowSpan: spec.rowSpan,
    fill: styled.fill ?? 'none',
    accent,
    color,
    badge: styled.badge,
    align: styled.align,
    border: styled.border,
    portLabels: styled.portLabels,
    ports: (spec.ports ?? []).map(normalize_port),
    shadow: validateShadowStyle(
      styled.shadow,
      state.diagnostics,
      spec.span,
    ),
    chrome: validateChromeStyle(
      styled.chrome,
      state.diagnostics,
      spec.span,
    ),
    radius: validateRadius(styled.radius, state.diagnostics, spec.span),
    icon: spec.icon,
    art: spec.art,
    span: spec.span,
  })
}

function record_node(
  state: _BuildState,
  node: ResolvedNode,
  spec: NodeSpec,
  scopePrefix?: string,
): void {
  register_node_ids(state, node, spec)
  state.specObjects.set(node.scopedId, spec)
  if (spec.anchor) {
    state.anchors.push({
      node,
      specObj: spec,
      scopeId: scopePrefix,
      anchor: spec.anchor,
    })
  }
}

interface _ScopedAnnotationHost {
  readonly dims?: readonly DimSpec[]
  readonly notes?: readonly NoteSpec[]
  readonly marks?: readonly MarkSpec[]
}

function push_scoped<T, E>(
  items: readonly T[] | undefined,
  out: E[],
  wrap: (item: T) => E,
): void {
  for (const item of items ?? []) out.push(wrap(item))
}

function collect_scoped_annotations(
  state: _BuildState,
  host: _ScopedAnnotationHost,
  scopeId: string | undefined,
): void {
  push_scoped(host.dims, state.scopedDims, (dim) => ({ dim, scopeId }))
  push_scoped(host.notes, state.scopedNotes, (note) => ({ note, scopeId }))
  push_scoped(host.marks, state.scopedMarks, (mark) => ({ mark, scopeId }))
}

function collect_shape_scoped_items(
  state: _BuildState,
  spec: ShapeNodeSpec,
  childScope: string | undefined,
): void {
  for (const wire of spec.wires ?? []) {
    state.scopedWires.push({ wire, scopeId: childScope })
  }
  collect_scoped_annotations(state, spec, childScope)
}

function strip_state_marker_text(
  common: ResolvedNodeCommon,
  stateKind: ResolvedShapeNode['state'],
): ResolvedNodeCommon {
  if (stateKind === undefined) return common
  const { label: _l, sub: _s, ...rest } = common
  return rest
}

function resolve_shape_tree(
  state: _BuildState,
  spec: ShapeNodeSpec,
  parentId?: string,
  scopePrefix?: string,
  parentLayout?: string,
): ResolvedShapeNode {
  const { scopedId, shortId } = allocate_node_id(
    state,
    spec.id,
    spec.shape,
    scopePrefix,
  )
  const childScope = shortId !== undefined ? scopedId : scopePrefix
  const children = (spec.children ?? []).map((child) =>
    resolve_node_tree(state, child, scopedId, childScope, spec.shape),
  )
  collect_shape_scoped_items(state, spec, childScope)
  const preset = resolveStylePresets(
    spec.use,
    state.styleMap,
    state.diagnostics,
    spec,
    spec.span,
  )
  const common = resolve_common_fields(
    state,
    spec,
    preset,
    scopedId,
    shortId,
    parentId,
  )
  const parsedFields = parseShapeFields(
    spec,
    state.diagnostics,
    getSubSpan(spec, 'fields', spec.span),
  )
  const ports = mergeRecordFieldPorts(spec, common.ports, parsedFields)
  const stateKind = resolveStateKind(
    spec.state,
    state.diagnostics,
    getSubSpan(spec, 'state', spec.span),
  )
  validateStateMarker(spec, stateKind, state.diagnostics)
  const cleanedCommon = strip_state_marker_text(common, stateKind)
  const shapeStyled = mergeShapeStyle(spec, preset)
  const node = compact<ResolvedShapeNode>({
    ...cleanedCommon,
    ports,
    nodeType: 'shape',
    shape: spec.shape,
    z: spec.z,
    plane: validateIsoPlane(spec.plane, state.diagnostics, spec.span),
    depth: validatePositiveNumber(
      shapeStyled.depth,
      'depth',
      state.diagnostics,
      spec.span,
    ),
    wall: validateWallStyle(shapeStyled.wall, state.diagnostics, spec.span),
    mono: shapeStyled.mono,
    divider: shapeStyled.divider,
    from: spec.from,
    to: spec.to,
    step: validatePositiveNumber(
      spec.step,
      'step',
      state.diagnostics,
      spec.span,
    ),
    ticks: spec.ticks,
    labels: spec.labels,
    stops: spec.stops,
    unit: spec.unit,
    dir: validateAxisDir(spec.dir, state.diagnostics, spec.span),
    arrow: shapeStyled.arrow,
    length: validatePositiveNumber(
      spec.length,
      'length',
      state.diagnostics,
      spec.span,
    ),
    lanes: spec.lanes,
    state: stateKind,
    parsedFields,
    children,
  })
  validateOutOfLanesRegion(node, parentLayout, state.diagnostics)
  record_node(state, node, spec, scopePrefix)
  return node
}

function collect_container_wires_and_frames(
  state: _BuildState,
  spec: ContainerNodeSpec,
  children: readonly ResolvedNode[],
  childScope: string | undefined,
) {
  collect_scoped_annotations(state, spec, childScope)
  if (spec.layout === 'sequence') {
    return collectSequenceContents(
      spec,
      children,
      childScope,
      state.diagnostics,
      state.scopedWires,
      state.scopedNotes,
    )
  }
  for (const wire of spec.wires ?? []) {
    state.scopedWires.push({ wire, scopeId: childScope })
  }
  return undefined
}

function resolve_one_phase(
  state: _BuildState,
  phase: LanePhaseSpec,
  scopedId: string,
  idx: number,
): ResolvedLanePhase {
  const preset = resolveStylePresets(
    phase.use,
    state.styleMap,
    state.diagnostics,
    phase,
    phase.span,
  )
  const styled = mergeAnnotationStyle(phase, preset)
  validate_layer_ref(
    state,
    styled.layer,
    getSubSpan(phase, 'layer', phase.span),
  )
  const { color, accent } = resolveColorAndAccent(
    styled.color,
    styled.accent,
    state.diagnostics,
    getSubSpan(phase, 'color', phase.span),
  )
  return compact<ResolvedLanePhase>({
    id: `${scopedId}-phase-${idx + 1}`,
    label: phase.label,
    from: phase.from,
    to: phase.to,
    accent,
    color,
    layer: styled.layer,
    span: phase.span,
  })
}

function resolve_lane_phases(
  state: _BuildState,
  phases: readonly LanePhaseSpec[] | undefined,
  scopedId: string,
): ResolvedLanePhase[] | undefined {
  if (!phases?.length) return undefined
  return phases.map((phase, idx) =>
    resolve_one_phase(state, phase, scopedId, idx),
  )
}

function resolve_container_tree(
  state: _BuildState,
  spec: ContainerNodeSpec,
  parentId?: string,
  scopePrefix?: string,
): ResolvedContainerNode {
  const { scopedId, shortId } = allocate_node_id(
    state,
    spec.id,
    spec.layout,
    scopePrefix,
  )
  const childScope = shortId !== undefined ? scopedId : scopePrefix
  const rawChildren = spec.children.map((child) =>
    resolve_node_tree(state, child, scopedId, childScope, spec.layout),
  )
  const children =
    spec.layout === 'lanes'
      ? resolveLanesRegionRefs(
          rawChildren,
          state.nodeIndex,
          state.specObjects,
          state.diagnostics,
        )
      : rawChildren
  const frames = collect_container_wires_and_frames(
    state,
    spec,
    children,
    childScope,
  )
  const phases = resolve_lane_phases(state, spec.phases, scopedId)
  const preset = resolveStylePresets(
    spec.use,
    state.styleMap,
    state.diagnostics,
    spec,
    spec.span,
  )
  const common = resolve_common_fields(
    state,
    spec,
    preset,
    scopedId,
    shortId,
    parentId,
  )
  const layoutStyled = mergeContainerStyle(spec, preset)
  const node = compact<ResolvedContainerNode>({
    ...common,
    nodeType: 'container',
    layout: spec.layout,
    children,
    gap: layoutStyled.gap,
    colGap: layoutStyled.colGap,
    rowGap: layoutStyled.rowGap,
    padding: layoutStyled.padding,
    justify: layoutStyled.justify,
    cols: spec.cols,
    wrap: spec.wrap,
    dir: spec.dir,
    dz: spec.dz,
    ticks: spec.ticks,
    frames,
    phases,
  })
  record_node(state, node, spec, scopePrefix)
  return node
}

function resolve_node_tree(
  state: _BuildState,
  spec: NodeSpec,
  parentId?: string,
  scopePrefix?: string,
  parentLayout?: string,
): ResolvedNode {
  if (spec.nodeType === 'shape') {
    return resolve_shape_tree(
      state,
      spec,
      parentId,
      scopePrefix,
      parentLayout,
    )
  }
  return resolve_container_tree(state, spec, parentId, scopePrefix)
}

function patch_anchors(
  nodes: readonly ResolvedNode[],
  anchorMap: ReadonlyMap<string, RelativeAnchor>,
  nodeIndex: Map<string, ResolvedNode>,
): ResolvedNode[] {
  return nodes.map((node) => {
    const children = patch_anchors(node.children, anchorMap, nodeIndex)
    const anchor = anchorMap.get(node.scopedId) ?? node.anchor
    const updated = compact<ResolvedNode>({ ...node, anchor, children })
    nodeIndex.set(updated.scopedId, updated)
    return updated
  })
}

function resolve_layers(
  layers: readonly LayerSpec[] | undefined,
): ResolvedLayer[] {
  return (layers ?? []).map((layer) =>
    compact<ResolvedLayer>({
      id: layer.id,
      label: layer.label ?? layer.id,
      visible: layer.visible ?? true,
      span: layer.span,
    }),
  )
}

function register_sequence_wire(
  state: _BuildState,
  entry: ScopedWireEntry,
  id: string,
): void {
  if (entry.frameWireIds) entry.frameWireIds.push(id)
  if (entry.isSequence) state.sequenceWireIds.add(id)
}

function resolve_one_wire(
  state: _BuildState,
  ctx: LookupContext,
  entry: ScopedWireEntry,
  idx: number,
): ResolvedWire {
  const { wire, scopeId } = entry
  const lookup = entry.sequenceCtx ?? ctx
  const preset = resolveStylePresets(
    wire.use,
    state.styleMap,
    state.diagnostics,
    wire,
    wire.span,
  )
  const styled = mergeWireStyle(wire, preset)
  validate_layer_ref(
    state,
    styled.layer,
    getSubSpan(wire, 'layer', wire.span),
  )
  const { color, accent } = resolveColorAndAccent(
    styled.color,
    styled.accent,
    state.diagnostics,
    getSubSpan(wire, 'color', wire.span),
  )
  const curve = resolveWireCurve(
    styled.curve,
    state.diagnostics,
    getSubSpan(wire, 'curve', wire.span),
  )
  const id = wire.id ?? `w${idx + 1}`
  register_sequence_wire(state, entry, id)
  return compact<ResolvedWire>({
    id,
    from: resolveEndpoint(
      lookup,
      wire.from,
      scopeId,
      getSubSpan(wire, 'from', wire.span),
    ),
    to: resolveEndpoint(
      lookup,
      wire.to,
      scopeId,
      getSubSpan(wire, 'to', wire.span),
    ),
    scopeId,
    style: styled.style ?? 'line',
    curve,
    arrow: styled.arrow ?? 'end',
    mid: validateWireMidMarker(styled.mid, state.diagnostics, wire.span),
    start: validateWireEndMarker(
      styled.start,
      'wire start marker',
      state.diagnostics,
      wire.span,
    ),
    end: validateWireEndMarker(
      styled.end,
      'wire end marker',
      state.diagnostics,
      wire.span,
    ),
    label: wire.label,
    via: wire.via,
    at: wire.at,
    layer: styled.layer,
    accent,
    color,
    span: wire.span,
  })
}

function resolve_all_wires(
  state: _BuildState,
  ctx: LookupContext,
  topWires: readonly WireSpec[] | undefined,
): ResolvedWire[] {
  const combined: ScopedWireEntry[] = [
    ...state.scopedWires,
    ...(topWires ?? []).map((wire) => ({ wire })),
  ]
  return combined.map((entry, idx) =>
    resolve_one_wire(state, ctx, entry, idx),
  )
}

function resolve_one_dim(
  state: _BuildState,
  ctx: LookupContext,
  entry: _ScopedDimEntry,
  idx: number,
): ResolvedDim {
  const { dim, scopeId } = entry
  const preset = resolveStylePresets(
    dim.use,
    state.styleMap,
    state.diagnostics,
    dim,
    dim.span,
  )
  const styled = mergeAnnotationStyle(dim, preset)
  validate_layer_ref(
    state,
    styled.layer,
    getSubSpan(dim, 'layer', dim.span),
  )
  const { color, accent } = resolveColorAndAccent(
    styled.color,
    styled.accent,
    state.diagnostics,
    getSubSpan(dim, 'color', dim.span),
  )
  return compact<ResolvedDim>({
    id: `dim-${idx + 1}`,
    from: resolveTarget(
      ctx,
      dim.from,
      scopeId,
      getSubSpan(dim, 'from', dim.span),
    ),
    to: resolveTarget(
      ctx,
      dim.to,
      scopeId,
      getSubSpan(dim, 'to', dim.span),
    ),
    label: dim.label,
    offset: dim.offset,
    accent,
    color,
    layer: styled.layer,
    span: dim.span,
  })
}

function resolve_one_note(
  state: _BuildState,
  ctx: LookupContext,
  entry: ScopedNoteEntry,
  idx: number,
): ResolvedNote {
  const { note, scopeId } = entry
  const lookup = entry.sequenceCtx ?? ctx
  validate_layer_ref(
    state,
    note.layer,
    getSubSpan(note, 'layer', note.span),
  )
  const id = `note-${idx + 1}`
  if (entry.frameNoteIds) entry.frameNoteIds.push(id)
  return compact<ResolvedNote>({
    id,
    to: resolveTarget(
      lookup,
      note.to,
      scopeId,
      getSubSpan(note, 'to', note.span),
    ),
    at: note.at,
    side: note.side,
    dist: note.dist,
    text: note.text,
    n: note.n !== undefined ? String(note.n) : undefined,
    layer: note.layer,
    span: note.span,
  })
}

function resolve_one_mark(
  state: _BuildState,
  ctx: LookupContext,
  entry: _ScopedMarkEntry,
  idx: number,
): ResolvedMark {
  const { mark, scopeId } = entry
  const preset = resolveStylePresets(
    mark.use,
    state.styleMap,
    state.diagnostics,
    mark,
    mark.span,
  )
  const styled = mergeAnnotationStyle(mark, preset)
  validate_layer_ref(
    state,
    styled.layer,
    getSubSpan(mark, 'layer', mark.span),
  )
  const { color, accent } = resolveColorAndAccent(
    styled.color,
    styled.accent,
    state.diagnostics,
    getSubSpan(mark, 'color', mark.span),
  )
  const to =
    mark.to !== undefined
      ? resolveTarget(
          ctx,
          mark.to,
          scopeId,
          getSubSpan(mark, 'to', mark.span),
        )
      : undefined
  return compact<ResolvedMark>({
    id: `mark-${idx + 1}`,
    kind: mark.kind,
    at: resolveTarget(
      ctx,
      mark.at,
      scopeId,
      getSubSpan(mark, 'at', mark.span),
    ),
    r: mark.r,
    to,
    ticks: mark.ticks,
    labels: mark.labels,
    accent,
    color,
    layer: styled.layer,
    span: mark.span,
  })
}

const WIRE_REF_SPLIT = /\s*(<-->|-->|<--|<->|->|<-|--)\s*/

function match_wire_pair(
  ctx: LookupContext,
  fromRaw: string,
  toRaw: string,
  wires: readonly ResolvedWire[],
  span?: Span,
): string[] {
  const beforeCount = ctx.diagnostics.length
  const from = resolveEndpoint(ctx, fromRaw, undefined, span)
  const to = resolveEndpoint(ctx, toRaw, undefined, span)
  const matched = wires
    .filter(
      (w) => w.from.nodeId === from.nodeId && w.to.nodeId === to.nodeId,
    )
    .map((w) => w.id)
  if (matched.length > 0 || ctx.diagnostics.length > beforeCount) {
    return matched
  }
  ctx.diagnostics.push({
    code: 'LF2003',
    severity: 'error',
    message: `no wire connects '${from.nodeId}' to '${to.nodeId}'`,
    span,
  })
  return []
}

function match_step_wire_ref(
  ctx: LookupContext,
  ref: string,
  wires: readonly ResolvedWire[],
  span?: Span,
): string[] {
  const byId = wires.find((w) => w.id === ref)
  if (byId) return [byId.id]

  const parts = ref.split(WIRE_REF_SPLIT)
  if (parts.length === 3) {
    return match_wire_pair(ctx, parts[0]!, parts[2]!, wires, span)
  }
  const suggestion = findClosest(
    ref,
    wires.map((w) => w.id),
  )
  ctx.diagnostics.push({
    code: 'LF2003',
    severity: 'error',
    message: `unknown wire reference '${ref}' in step`,
    span,
    hint: suggestion ? `did you mean '${suggestion}'?` : undefined,
  })
  return []
}

function resolve_step_focus(
  ctx: LookupContext,
  refs: readonly string[],
  span?: Span,
): string[] {
  const out: string[] = []
  for (const ref of refs) {
    const id = resolveNodeRef(ctx, ref, undefined, 'LF2003', span)
    if (id) out.push(id)
  }
  return out
}

function resolve_step_wires(
  ctx: LookupContext,
  refs: readonly string[] | undefined,
  wires: readonly ResolvedWire[],
  span?: Span,
): string[] {
  const out: string[] = []
  for (const ref of refs ?? []) {
    out.push(...match_step_wire_ref(ctx, ref, wires, span))
  }
  return out
}

function resolve_step_layers(
  state: _BuildState,
  refs: readonly string[] | undefined,
  span?: Span,
): string[] {
  const out = [...(refs ?? [])]
  for (const layerId of out) {
    validate_layer_ref(state, layerId, span)
  }
  return out
}

function resolve_one_step(
  state: _BuildState,
  ctx: LookupContext,
  step: StepSpec,
  index: number,
  wires: readonly ResolvedWire[],
): ResolvedStep {
  return compact<ResolvedStep>({
    id: step.id ?? `step-${index + 1}`,
    index,
    title: step.title,
    caption: step.caption,
    focus: resolve_step_focus(ctx, step.focus ?? [], step.span),
    wires: resolve_step_wires(ctx, step.wires, wires, step.span),
    layers: resolve_step_layers(state, step.layers, step.span),
    span: step.span,
  })
}

function resolve_annotations(
  state: _BuildState,
  ctx: LookupContext,
  spec: LineformSpec,
  wires: readonly ResolvedWire[],
) {
  const allDims: _ScopedDimEntry[] = [
    ...state.scopedDims,
    ...(spec.dims ?? []).map((dim) => ({ dim })),
  ]
  const allNotes: ScopedNoteEntry[] = [
    ...state.scopedNotes,
    ...(spec.notes ?? []).map((note) => ({ note })),
  ]
  const allMarks: _ScopedMarkEntry[] = [
    ...state.scopedMarks,
    ...(spec.marks ?? []).map((mark) => ({ mark })),
  ]
  return {
    dims: allDims.map((d, i) => resolve_one_dim(state, ctx, d, i)),
    notes: allNotes.map((n, i) => resolve_one_note(state, ctx, n, i)),
    marks: allMarks.map((m, i) => resolve_one_mark(state, ctx, m, i)),
    steps: (spec.steps ?? []).map((s, i) =>
      resolve_one_step(state, ctx, s, i, wires),
    ),
  }
}

function apply_resolved_anchors(
  rawNodes: readonly ResolvedNode[],
  ctx: LookupContext,
  anchors: readonly AnchorRecord[],
  nodeIndex: Map<string, ResolvedNode>,
): readonly ResolvedNode[] {
  const anchorMap = validateAnchors(ctx, anchors)
  if (anchorMap.size === 0) return rawNodes
  return patch_anchors(rawNodes, anchorMap, nodeIndex)
}

function resolve_spec_defaults(spec: LineformSpec) {
  return {
    variant: spec.variant ?? 'draft',
    projection: spec.projection ?? 'plan',
    seed: spec.seed ?? 1,
    portLabels: spec.portLabels ?? true,
  }
}

/**
 * Performs full semantic analysis, reference & port resolution, cycle
 * detection, IR lint checks, and optimization hint computation on a
 * {@link LineformSpec}.
 */
export function analyzeLineform(
  spec: LineformSpec,
  inputDiagnostics: readonly Diagnostic[] = [],
  customThemeNames?: ReadonlySet<string>,
): AnalyzedLineform {
  const layers = resolve_layers(spec.layers)
  const diagnostics = [...inputDiagnostics]
  const styleMap = buildStyleMap(spec.styles, diagnostics)
  const state: _BuildState = {
    nodeIndex: new Map(),
    specObjects: new Map(),
    firstIdSpans: new Map(),
    shortIdIndex: new Map(),
    userNodeIds: [],
    scopedWires: [],
    scopedDims: [],
    scopedNotes: [],
    scopedMarks: [],
    sequenceWireIds: new Set(),
    anchors: [],
    usedLayers: new Set(),
    layerIds: new Set(layers.map((l) => l.id)),
    styleMap,
    diagnostics,
    anonCounter: 0,
  }

  const theme = validateThemeName(
    spec.theme,
    customThemeNames,
    state.diagnostics,
  )
  const accent = validateColorValue(
    spec.accent,
    'accent',
    state.diagnostics,
  )
  const grid = validateGridSpec(spec.grid, state.diagnostics)
  const symbols = validateSymbols(spec.symbols, state.diagnostics)

  const rawNodes = spec.nodes.map((n) => resolve_node_tree(state, n))
  const ctx: LookupContext = {
    nodeIndex: state.nodeIndex,
    shortIdIndex: state.shortIdIndex,
    userNodeIds: state.userNodeIds,
    diagnostics: state.diagnostics,
  }

  const nodes = apply_resolved_anchors(
    rawNodes,
    ctx,
    state.anchors,
    state.nodeIndex,
  )
  const wires = resolve_all_wires(state, ctx, spec.wires)
  const { dims, notes, marks, steps } = resolve_annotations(
    state,
    ctx,
    spec,
    wires,
  )

  emitLintWarnings(
    nodes,
    state.nodeIndex,
    wires,
    layers,
    state.usedLayers,
    state.diagnostics,
    state.sequenceWireIds,
  )

  const defaults = resolve_spec_defaults(spec)
  const analysis = computeLineformAnalysis({
    projection: defaults.projection,
    grid,
    nodes,
    wires,
    dims,
    notes,
    marks,
    steps,
    layers,
  })

  return compact<AnalyzedLineform>({
    spec,
    ...defaults,
    grid,
    symbols,
    theme,
    accent,
    title: spec.title,
    caption: spec.caption,
    canvas: spec.canvas,
    origin: spec.origin,
    nodes,
    nodeIndex: state.nodeIndex,
    shortIdIndex: state.shortIdIndex,
    wires,
    dims,
    notes,
    marks,
    steps,
    layers,
    analysis,
    diagnostics: state.diagnostics,
  })
}
