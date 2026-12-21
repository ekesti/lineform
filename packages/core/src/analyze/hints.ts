/**
 * Static IR optimization hints (`BlueprintAnalysis`) and non-fatal lint
 * warnings (`BP3001`, `BP3002`, `BP3003`, `BP3005`).
 */

import type {
  BlueprintAnalysis,
  ColorValue,
  Diagnostic,
  EndpointRef,
  Fill,
  MarkerKind,
  Projection,
  ResolvedContainerNode,
  ResolvedDim,
  ResolvedLayer,
  ResolvedMark,
  ResolvedNode,
  ResolvedNote,
  ResolvedShapeNode,
  ResolvedStep,
  ResolvedWire,
  RoutingComplexity,
  ShapeKind,
} from '#src/ir/index.ts'

interface WalkStats {
  nodeCount: number
  groupCount: number
  hasIso: boolean
  hasSequence: boolean
  hasLinks: boolean
  hasDetails: boolean
  readonly usedPatterns: Set<Fill>
  readonly usedShapes: Set<ShapeKind>
  readonly usedColors: Set<ColorValue>
}

function visitShape(node: ResolvedShapeNode, stats: WalkStats): void {
  stats.nodeCount += 1
  stats.usedShapes.add(node.shape)
  if (node.shape === 'plate' || node.z !== undefined) stats.hasIso = true
}

function visitContainer(
  node: ResolvedContainerNode,
  stats: WalkStats,
): void {
  if (node.layout === 'group') stats.groupCount += 1
  if (node.layout === 'stack' || node.dz !== undefined) stats.hasIso = true
  if (node.layout === 'sequence') stats.hasSequence = true
}

function visitCommonStats(node: ResolvedNode, stats: WalkStats): void {
  if (node.href !== undefined) stats.hasLinks = true
  if (node.detail !== undefined) stats.hasDetails = true
  if (node.fill !== 'none') stats.usedPatterns.add(node.fill)
  if (node.color !== undefined) stats.usedColors.add(node.color)
}

function collectNodeStats(
  nodes: readonly ResolvedNode[],
  stats: WalkStats,
): void {
  for (const node of nodes) {
    visitCommonStats(node, stats)
    if (node.nodeType === 'shape') visitShape(node, stats)
    else visitContainer(node, stats)
    collectNodeStats(node.children, stats)
  }
}

function isAccentOnlyWire(wire: ResolvedWire): boolean {
  return (
    wire.color === 'accent' || (wire.accent && wire.color === undefined)
  )
}

function addWireMarker(wire: ResolvedWire, markers: Set<MarkerKind>): void {
  if (wire.arrow === 'none') return
  if (isAccentOnlyWire(wire)) {
    markers.add('arrow-accent')
    return
  }
  if (wire.color === undefined) markers.add('arrow')
}

function computeUsedMarkers(
  wires: readonly ResolvedWire[],
  notes: readonly ResolvedNote[],
  hasSignals: boolean,
): MarkerKind[] {
  const markers = new Set<MarkerKind>()
  for (const wire of wires) {
    addWireMarker(wire, markers)
  }
  if (notes.length > 0 || hasSignals) markers.add('dot')
  return [...markers]
}

function isDenseGraph(wireCount: number, nodeCount: number): boolean {
  if (wireCount > 16) return true
  return wireCount > 8 && nodeCount > 0 && wireCount / nodeCount > 1.5
}

function computeRoutingComplexity(
  wireCount: number,
  nodeCount: number,
): RoutingComplexity {
  if (wireCount <= 4) return 'trivial'
  return isDenseGraph(wireCount, nodeCount) ? 'dense' : 'moderate'
}

export interface AnalysisInput {
  readonly projection: Projection
  readonly nodes: readonly ResolvedNode[]
  readonly wires: readonly ResolvedWire[]
  readonly dims?: readonly ResolvedDim[]
  readonly notes: readonly ResolvedNote[]
  readonly marks?: readonly ResolvedMark[]
  readonly steps: readonly ResolvedStep[]
  readonly layers: readonly ResolvedLayer[]
}

function collectColors(
  items: readonly { readonly color?: ColorValue }[] | undefined,
  out: Set<ColorValue>,
): void {
  if (!items) return
  for (const item of items) {
    if (item.color !== undefined) out.add(item.color)
  }
}

function isStaticOnly(
  stats: WalkStats,
  hasSteps: boolean,
  hasLayers: boolean,
  hasAnimations: boolean,
): boolean {
  return ![
    hasSteps,
    hasLayers,
    stats.hasLinks,
    stats.hasDetails,
    hasAnimations,
  ].some(Boolean)
}

/**
 * Computes static optimization hints and structural statistics for
 * downstream layout, routing, and minimal SVG emission.
 */
export function computeBlueprintAnalysis(
  input: AnalysisInput,
): BlueprintAnalysis {
  const stats: WalkStats = {
    nodeCount: 0,
    groupCount: 0,
    hasIso: input.projection === 'iso',
    hasSequence: false,
    hasLinks: false,
    hasDetails: false,
    usedPatterns: new Set(),
    usedShapes: new Set(),
    usedColors: new Set(),
  }
  collectNodeStats(input.nodes, stats)
  collectColors(input.wires, stats.usedColors)
  collectColors(input.dims, stats.usedColors)
  collectColors(input.marks, stats.usedColors)

  const hasSignals = input.wires.some((w) => w.style === 'signal')
  const hasSmoothCurves = input.wires.some((w) => w.curve === 'smooth')
  const hasSteps = input.steps.length > 0
  const hasLayers = input.layers.length > 0

  return {
    staticOnly: isStaticOnly(stats, hasSteps, hasLayers, hasSignals),
    hasAnimations: hasSignals,
    hasSignals,
    hasIso: stats.hasIso,
    hasSteps,
    hasLayers,
    hasLinks: stats.hasLinks,
    hasDetails: stats.hasDetails,
    usedPatterns: [...stats.usedPatterns],
    usedMarkers: computeUsedMarkers(input.wires, input.notes, hasSignals),
    usedShapes: [...stats.usedShapes],
    usedColors: [...stats.usedColors],
    hasSequence: stats.hasSequence,
    hasSmoothCurves,
    nodeCount: stats.nodeCount,
    wireCount: input.wires.length,
    groupCount: stats.groupCount,
    routingComplexity: computeRoutingComplexity(
      input.wires.length,
      stats.nodeCount,
    ),
  }
}

function endpointKey(ep: EndpointRef): string {
  return `${ep.nodeId}|${ep.portId ?? ''}|${ep.side ?? ''}|${ep.along ?? ''}`
}

function markAncestors(
  nodeId: string,
  nodeIndex: ReadonlyMap<string, ResolvedNode>,
  connected: Set<string>,
): void {
  let curr: string | undefined = nodeId
  while (curr !== undefined) {
    connected.add(curr)
    curr = nodeIndex.get(curr)?.parentId
  }
}

const NON_WIREABLE_SHAPES: ReadonlySet<ShapeKind> = new Set([
  'label',
  'bar',
  'region',
])

function isWireableLeafShape(node: ResolvedNode): boolean {
  if (node.nodeType !== 'shape' || node.children.length > 0) return false
  return !NON_WIREABLE_SHAPES.has(node.shape)
}

function checkDisconnectedNodes(
  nodes: readonly ResolvedNode[],
  connected: ReadonlySet<string>,
  diagnostics: Diagnostic[],
): void {
  for (const node of nodes) {
    if (isWireableLeafShape(node) && !connected.has(node.scopedId)) {
      diagnostics.push({
        code: 'BP3001',
        severity: 'warning',
        message: `disconnected node '${node.scopedId}' has no wires`,
        span: node.span,
        hint: 'connect this node with a wire or remove it if unused',
      })
    }
    checkDisconnectedNodes(node.children, connected, diagnostics)
  }
}

function checkEmptyContainers(
  nodes: readonly ResolvedNode[],
  diagnostics: Diagnostic[],
): void {
  for (const node of nodes) {
    if (node.nodeType === 'container' && node.children.length === 0) {
      diagnostics.push({
        code: 'BP3002',
        severity: 'warning',
        message: `empty ${node.layout} container '${node.scopedId}'`,
        span: node.span,
        hint: 'add child nodes or remove the empty container',
      })
    }
    checkEmptyContainers(node.children, diagnostics)
  }
}

function checkUnusedLayers(
  layers: readonly ResolvedLayer[],
  usedLayers: ReadonlySet<string>,
  diagnostics: Diagnostic[],
): void {
  for (const layer of layers) {
    if (!usedLayers.has(layer.id)) {
      diagnostics.push({
        code: 'BP3003',
        severity: 'warning',
        message: `unused layer '${layer.id}'`,
        span: layer.span,
        hint: `assign elements with [layer=${layer.id}] or remove the layer`,
      })
    }
  }
}

function reportDuplicateWire(
  wire: ResolvedWire,
  prev: ResolvedWire,
  diagnostics: Diagnostic[],
): void {
  diagnostics.push({
    code: 'BP3005',
    severity: 'warning',
    message: `duplicate wire from '${wire.from.nodeId}' to '${wire.to.nodeId}'`,
    span: wire.span,
    related: prev.span
      ? [{ message: 'first declared here', span: prev.span }]
      : undefined,
  })
}

function recordOrReportWire(
  wire: ResolvedWire,
  seen: Map<string, ResolvedWire>,
  diagnostics: Diagnostic[],
): void {
  const key = `${endpointKey(wire.from)}->${endpointKey(wire.to)}#${wire.layer ?? ''}`
  const prev = seen.get(key)
  if (prev) reportDuplicateWire(wire, prev, diagnostics)
  else seen.set(key, wire)
}

function checkDuplicateWires(
  wires: readonly ResolvedWire[],
  diagnostics: Diagnostic[],
  sequenceWireIds?: ReadonlySet<string>,
): void {
  const seen = new Map<string, ResolvedWire>()
  for (const wire of wires) {
    if (!sequenceWireIds?.has(wire.id)) {
      recordOrReportWire(wire, seen, diagnostics)
    }
  }
}

/**
 * Emits non-fatal IR lint warnings (`BP3001`, `BP3002`, `BP3003`,
 * `BP3005`).
 */
export function emitLintWarnings(
  nodes: readonly ResolvedNode[],
  nodeIndex: ReadonlyMap<string, ResolvedNode>,
  wires: readonly ResolvedWire[],
  layers: readonly ResolvedLayer[],
  usedLayers: ReadonlySet<string>,
  diagnostics: Diagnostic[],
  sequenceWireIds?: ReadonlySet<string>,
): void {
  checkEmptyContainers(nodes, diagnostics)
  checkUnusedLayers(layers, usedLayers, diagnostics)
  checkDuplicateWires(wires, diagnostics, sequenceWireIds)
  if (wires.length === 0) return

  const connected = new Set<string>()
  for (const wire of wires) {
    markAncestors(wire.from.nodeId, nodeIndex, connected)
    markAncestors(wire.to.nodeId, nodeIndex, connected)
  }
  checkDisconnectedNodes(nodes, connected, diagnostics)
}
