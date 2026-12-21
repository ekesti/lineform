/**
 * Semantic analyzer and IR optimizer transforming a {@link BlueprintSpec}
 * into a fully resolved {@link AnalyzedBlueprint}.
 */

import type {
  AnalyzedBlueprint,
  BlueprintSpec,
  ContainerNodeSpec,
  Diagnostic,
  DimSpec,
  LayerSpec,
  MarkSpec,
  NodeSpec,
  NoteSpec,
  PortSpec,
  RelativeAnchor,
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
  ShapeNodeSpec,
  Span,
  StepSpec,
  WireSpec,
} from '#src/ir/index.ts'

import { validateAnchors } from './cycles.ts'
import type { AnchorRecord } from './cycles.ts'
import {
  resolveEndpoint,
  resolveNodeRef,
  resolveTarget,
} from './endpoints.ts'
import type { LookupContext } from './endpoints.ts'
import {
  mergeRecordFieldPorts,
  parseShapeFields,
  resolveColorAndAccent,
  resolveStateKind,
  resolveWireCurve,
  validateColorValue,
  validateThemeName,
} from './fields.ts'
import { computeBlueprintAnalysis, emitLintWarnings } from './hints.ts'
import { findClosest } from './levenshtein.ts'
import { collectSequenceContents } from './sequence.ts'
import type { ScopedWireEntry } from './sequence.ts'
import { getSubSpan } from './spans.ts'

interface BuildState {
  readonly nodeIndex: Map<string, ResolvedNode>
  readonly firstIdSpans: Map<string, Span>
  readonly shortIdIndex: Map<string, string[]>
  readonly userNodeIds: string[]
  readonly scopedWires: ScopedWireEntry[]
  readonly sequenceWireIds: Set<string>
  readonly anchors: AnchorRecord[]
  readonly usedLayers: Set<string>
  readonly layerIds: ReadonlySet<string>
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

function normalizePort(port: PortSpec): ResolvedPortSpec {
  if (typeof port === 'string') return { id: port }
  return compact<ResolvedPortSpec>({
    id: port.id,
    side: port.side,
    label: port.label,
    along: port.along,
  })
}

function emitUnknownLayer(
  state: BuildState,
  layer: string,
  span?: Span,
): void {
  const suggestion = findClosest(layer, state.layerIds)
  const hint = suggestion
    ? `did you mean '${suggestion}'?`
    : 'declare this layer with a top-level `layer <id>` statement'
  const fix =
    suggestion && span
      ? {
          message: `replace '${layer}' with '${suggestion}'`,
          span,
          replacement: suggestion,
        }
      : undefined
  state.diagnostics.push({
    code: 'BP2005',
    severity: 'error',
    message: `unknown layer '${layer}'`,
    span,
    hint,
    fix,
  })
}

function validateLayerRef(
  state: BuildState,
  layer: string | undefined,
  span?: Span,
): void {
  if (layer === undefined) return
  if (state.layerIds.has(layer)) {
    state.usedLayers.add(layer)
    return
  }
  emitUnknownLayer(state, layer, span)
}

function indexShortId(state: BuildState, node: ResolvedNode): void {
  if (node.shortId === undefined) return
  state.userNodeIds.push(node.scopedId)
  const list = state.shortIdIndex.get(node.shortId) ?? []
  list.push(node.scopedId)
  state.shortIdIndex.set(node.shortId, list)
  if (list.length === 1 && node.shortId !== node.scopedId) {
    state.userNodeIds.push(node.shortId)
  }
}

function registerNodeIds(
  state: BuildState,
  node: ResolvedNode,
  specObj: object,
): void {
  const idSpan = getSubSpan(specObj, 'id', node.span)
  const prev = state.nodeIndex.get(node.scopedId)
  if (prev) {
    const prevSpan = state.firstIdSpans.get(node.scopedId) ?? prev.span
    state.diagnostics.push({
      code: 'BP2001',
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
  indexShortId(state, node)
}

function allocateNodeId(
  state: BuildState,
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

function resolveCommonFields(
  state: BuildState,
  spec: NodeSpec,
  scopedId: string,
  shortId: string | undefined,
  parentId: string | undefined,
): ResolvedNodeCommon {
  const layerSpan = getSubSpan(spec, 'layer', spec.span)
  validateLayerRef(state, spec.layer, layerSpan)
  const { color, accent } = resolveColorAndAccent(
    spec.color,
    spec.accent,
    state.diagnostics,
    getSubSpan(spec, 'color', spec.span),
  )
  return compact<ResolvedNodeCommon>({
    scopedId,
    shortId,
    parentId,
    label: spec.label,
    note: spec.note,
    detail: spec.detail,
    href: spec.href,
    layer: spec.layer,
    at: spec.at,
    size: spec.size,
    nudge: spec.nudge,
    anchor: spec.anchor,
    colSpan: spec.colSpan,
    rowSpan: spec.rowSpan,
    fill: spec.fill ?? 'none',
    accent,
    color,
    badge: spec.badge,
    align: spec.align,
    border: spec.border,
    portLabels: spec.portLabels,
    ports: (spec.ports ?? []).map(normalizePort),
    span: spec.span,
  })
}

function recordNode(
  state: BuildState,
  node: ResolvedNode,
  spec: NodeSpec,
  scopePrefix?: string,
): void {
  registerNodeIds(state, node, spec)
  if (spec.anchor) {
    state.anchors.push({
      node,
      specObj: spec,
      scopeId: scopePrefix,
      anchor: spec.anchor,
    })
  }
}

function resolveShapeTree(
  state: BuildState,
  spec: ShapeNodeSpec,
  parentId?: string,
  scopePrefix?: string,
): ResolvedShapeNode {
  const { scopedId, shortId } = allocateNodeId(
    state,
    spec.id,
    spec.shape,
    scopePrefix,
  )
  const childScope = shortId !== undefined ? scopedId : scopePrefix
  const children = (spec.children ?? []).map((child) =>
    resolveNodeTree(state, child, scopedId, childScope),
  )
  const common = resolveCommonFields(
    state,
    spec,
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
  const node = compact<ResolvedShapeNode>({
    ...common,
    ports,
    nodeType: 'shape',
    shape: spec.shape,
    z: spec.z,
    from: spec.from,
    to: spec.to,
    state: stateKind,
    parsedFields,
    children,
  })
  recordNode(state, node, spec, scopePrefix)
  return node
}

function collectContainerWiresAndFrames(
  state: BuildState,
  spec: ContainerNodeSpec,
  children: readonly ResolvedNode[],
  childScope: string | undefined,
) {
  if (spec.layout === 'sequence') {
    return collectSequenceContents(
      spec,
      children,
      childScope,
      state.diagnostics,
      state.scopedWires,
    )
  }
  for (const wire of spec.wires ?? []) {
    state.scopedWires.push({ wire, scopeId: childScope })
  }
  return undefined
}

function resolveContainerTree(
  state: BuildState,
  spec: ContainerNodeSpec,
  parentId?: string,
  scopePrefix?: string,
): ResolvedContainerNode {
  const { scopedId, shortId } = allocateNodeId(
    state,
    spec.id,
    spec.layout,
    scopePrefix,
  )
  const childScope = shortId !== undefined ? scopedId : scopePrefix
  const children = spec.children.map((child) =>
    resolveNodeTree(state, child, scopedId, childScope),
  )
  const frames = collectContainerWiresAndFrames(
    state,
    spec,
    children,
    childScope,
  )
  const common = resolveCommonFields(
    state,
    spec,
    scopedId,
    shortId,
    parentId,
  )
  const node = compact<ResolvedContainerNode>({
    ...common,
    nodeType: 'container',
    layout: spec.layout,
    children,
    gap: spec.gap,
    padding: spec.padding,
    justify: spec.justify,
    cols: spec.cols,
    wrap: spec.wrap,
    dir: spec.dir,
    dz: spec.dz,
    ticks: spec.ticks,
    frames,
  })
  recordNode(state, node, spec, scopePrefix)
  return node
}

function resolveNodeTree(
  state: BuildState,
  spec: NodeSpec,
  parentId?: string,
  scopePrefix?: string,
): ResolvedNode {
  if (spec.nodeType === 'shape') {
    return resolveShapeTree(state, spec, parentId, scopePrefix)
  }
  return resolveContainerTree(state, spec, parentId, scopePrefix)
}

function patchAnchors(
  nodes: readonly ResolvedNode[],
  anchorMap: ReadonlyMap<string, RelativeAnchor>,
  nodeIndex: Map<string, ResolvedNode>,
): ResolvedNode[] {
  return nodes.map((node) => {
    const children = patchAnchors(node.children, anchorMap, nodeIndex)
    const anchor = anchorMap.get(node.scopedId) ?? node.anchor
    const updated = compact<ResolvedNode>({ ...node, anchor, children })
    nodeIndex.set(updated.scopedId, updated)
    return updated
  })
}

function resolveLayers(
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

function registerSequenceWire(
  state: BuildState,
  entry: ScopedWireEntry,
  id: string,
): void {
  if (entry.frameWireIds) entry.frameWireIds.push(id)
  if (entry.isSequence) state.sequenceWireIds.add(id)
}

function resolveOneWire(
  state: BuildState,
  ctx: LookupContext,
  entry: ScopedWireEntry,
  idx: number,
): ResolvedWire {
  const { wire, scopeId } = entry
  const lookup = entry.sequenceCtx ?? ctx
  validateLayerRef(state, wire.layer, getSubSpan(wire, 'layer', wire.span))
  const { color, accent } = resolveColorAndAccent(
    wire.color,
    wire.accent,
    state.diagnostics,
    getSubSpan(wire, 'color', wire.span),
  )
  const curve = resolveWireCurve(
    wire.curve,
    state.diagnostics,
    getSubSpan(wire, 'curve', wire.span),
  )
  const id = wire.id ?? `w${idx + 1}`
  registerSequenceWire(state, entry, id)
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
    style: wire.style ?? 'line',
    curve,
    arrow: wire.arrow ?? 'end',
    label: wire.label,
    via: wire.via,
    at: wire.at,
    layer: wire.layer,
    accent,
    color,
    span: wire.span,
  })
}

function resolveAllWires(
  state: BuildState,
  ctx: LookupContext,
  topWires: readonly WireSpec[] | undefined,
): ResolvedWire[] {
  const combined: ScopedWireEntry[] = [
    ...state.scopedWires,
    ...(topWires ?? []).map((wire) => ({ wire })),
  ]
  return combined.map((entry, idx) =>
    resolveOneWire(state, ctx, entry, idx),
  )
}

function resolveOneDim(
  state: BuildState,
  ctx: LookupContext,
  dim: DimSpec,
  idx: number,
): ResolvedDim {
  validateLayerRef(state, dim.layer, getSubSpan(dim, 'layer', dim.span))
  const { color, accent } = resolveColorAndAccent(
    dim.color,
    dim.accent,
    state.diagnostics,
    getSubSpan(dim, 'color', dim.span),
  )
  return compact<ResolvedDim>({
    id: `dim-${idx + 1}`,
    from: resolveTarget(
      ctx,
      dim.from,
      undefined,
      getSubSpan(dim, 'from', dim.span),
    ),
    to: resolveTarget(
      ctx,
      dim.to,
      undefined,
      getSubSpan(dim, 'to', dim.span),
    ),
    label: dim.label,
    offset: dim.offset,
    accent,
    color,
    layer: dim.layer,
    span: dim.span,
  })
}

function resolveOneNote(
  state: BuildState,
  ctx: LookupContext,
  note: NoteSpec,
  idx: number,
): ResolvedNote {
  validateLayerRef(state, note.layer, getSubSpan(note, 'layer', note.span))
  return compact<ResolvedNote>({
    id: `note-${idx + 1}`,
    to: resolveTarget(
      ctx,
      note.to,
      undefined,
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

function resolveOneMark(
  state: BuildState,
  ctx: LookupContext,
  mark: MarkSpec,
  idx: number,
): ResolvedMark {
  validateLayerRef(state, mark.layer, getSubSpan(mark, 'layer', mark.span))
  const { color, accent } = resolveColorAndAccent(
    mark.color,
    mark.accent,
    state.diagnostics,
    getSubSpan(mark, 'color', mark.span),
  )
  const to =
    mark.to !== undefined
      ? resolveTarget(
          ctx,
          mark.to,
          undefined,
          getSubSpan(mark, 'to', mark.span),
        )
      : undefined
  return compact<ResolvedMark>({
    id: `mark-${idx + 1}`,
    kind: mark.kind,
    at: resolveTarget(
      ctx,
      mark.at,
      undefined,
      getSubSpan(mark, 'at', mark.span),
    ),
    r: mark.r,
    to,
    ticks: mark.ticks,
    labels: mark.labels,
    accent,
    color,
    layer: mark.layer,
    span: mark.span,
  })
}

const WIRE_REF_SPLIT = /\s*(<->|->|<-|--)\s*/

function matchWirePair(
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
    code: 'BP2003',
    severity: 'error',
    message: `no wire connects '${from.nodeId}' to '${to.nodeId}'`,
    span,
  })
  return []
}

function matchStepWireRef(
  ctx: LookupContext,
  ref: string,
  wires: readonly ResolvedWire[],
  span?: Span,
): string[] {
  const byId = wires.find((w) => w.id === ref)
  if (byId) return [byId.id]

  const parts = ref.split(WIRE_REF_SPLIT)
  if (parts.length === 3) {
    return matchWirePair(ctx, parts[0]!, parts[2]!, wires, span)
  }
  const suggestion = findClosest(
    ref,
    wires.map((w) => w.id),
  )
  ctx.diagnostics.push({
    code: 'BP2003',
    severity: 'error',
    message: `unknown wire reference '${ref}' in step`,
    span,
    hint: suggestion ? `did you mean '${suggestion}'?` : undefined,
  })
  return []
}

function resolveStepFocus(
  ctx: LookupContext,
  refs: readonly string[],
  span?: Span,
): string[] {
  const out: string[] = []
  for (const ref of refs) {
    const id = resolveNodeRef(ctx, ref, undefined, 'BP2003', span)
    if (id) out.push(id)
  }
  return out
}

function resolveStepWires(
  ctx: LookupContext,
  refs: readonly string[] | undefined,
  wires: readonly ResolvedWire[],
  span?: Span,
): string[] {
  const out: string[] = []
  for (const ref of refs ?? []) {
    out.push(...matchStepWireRef(ctx, ref, wires, span))
  }
  return out
}

function resolveStepLayers(
  state: BuildState,
  refs: readonly string[] | undefined,
  span?: Span,
): string[] {
  const out = [...(refs ?? [])]
  for (const layerId of out) {
    validateLayerRef(state, layerId, span)
  }
  return out
}

function resolveOneStep(
  state: BuildState,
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
    focus: resolveStepFocus(ctx, step.focus ?? [], step.span),
    wires: resolveStepWires(ctx, step.wires, wires, step.span),
    layers: resolveStepLayers(state, step.layers, step.span),
    span: step.span,
  })
}

function resolveAnnotations(
  state: BuildState,
  ctx: LookupContext,
  spec: BlueprintSpec,
  wires: readonly ResolvedWire[],
) {
  return {
    dims: (spec.dims ?? []).map((d, i) => resolveOneDim(state, ctx, d, i)),
    notes: (spec.notes ?? []).map((n, i) =>
      resolveOneNote(state, ctx, n, i),
    ),
    marks: (spec.marks ?? []).map((m, i) =>
      resolveOneMark(state, ctx, m, i),
    ),
    steps: (spec.steps ?? []).map((s, i) =>
      resolveOneStep(state, ctx, s, i, wires),
    ),
  }
}

function applyResolvedAnchors(
  rawNodes: readonly ResolvedNode[],
  ctx: LookupContext,
  anchors: readonly AnchorRecord[],
  nodeIndex: Map<string, ResolvedNode>,
): readonly ResolvedNode[] {
  const anchorMap = validateAnchors(ctx, anchors)
  if (anchorMap.size === 0) return rawNodes
  return patchAnchors(rawNodes, anchorMap, nodeIndex)
}

function resolveSpecDefaults(spec: BlueprintSpec) {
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
 * {@link BlueprintSpec}.
 */
export function analyzeBlueprint(
  spec: BlueprintSpec,
  inputDiagnostics: readonly Diagnostic[] = [],
  customThemeNames?: ReadonlySet<string>,
): AnalyzedBlueprint {
  const layers = resolveLayers(spec.layers)
  const state: BuildState = {
    nodeIndex: new Map(),
    firstIdSpans: new Map(),
    shortIdIndex: new Map(),
    userNodeIds: [],
    scopedWires: [],
    sequenceWireIds: new Set(),
    anchors: [],
    usedLayers: new Set(),
    layerIds: new Set(layers.map((l) => l.id)),
    diagnostics: [...inputDiagnostics],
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

  const rawNodes = spec.nodes.map((n) => resolveNodeTree(state, n))
  const ctx: LookupContext = {
    nodeIndex: state.nodeIndex,
    shortIdIndex: state.shortIdIndex,
    userNodeIds: state.userNodeIds,
    diagnostics: state.diagnostics,
  }

  const nodes = applyResolvedAnchors(
    rawNodes,
    ctx,
    state.anchors,
    state.nodeIndex,
  )
  const wires = resolveAllWires(state, ctx, spec.wires)
  const { dims, notes, marks, steps } = resolveAnnotations(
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

  const defaults = resolveSpecDefaults(spec)
  const analysis = computeBlueprintAnalysis({
    projection: defaults.projection,
    nodes,
    wires,
    dims,
    notes,
    marks,
    steps,
    layers,
  })

  return compact<AnalyzedBlueprint>({
    spec,
    ...defaults,
    theme,
    accent,
    title: spec.title,
    label: spec.label,
    grid: spec.grid,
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
