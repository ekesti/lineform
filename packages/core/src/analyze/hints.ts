/**
 * Static IR optimization hints (`BlueprintAnalysis`) and non-fatal lint
 * warnings (`BP3001`, `BP3002`, `BP3003`, `BP3005`).
 */

import type {
  BlueprintAnalysis,
  Diagnostic,
  EndpointRef,
  Fill,
  MarkerKind,
  Projection,
  ResolvedContainerNode,
  ResolvedLayer,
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
  hasLinks: boolean
  hasDetails: boolean
  readonly usedPatterns: Set<Fill>
  readonly usedShapes: Set<ShapeKind>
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
}

function visitCommonStats(node: ResolvedNode, stats: WalkStats): void {
  if (node.href !== undefined) stats.hasLinks = true
  if (node.detail !== undefined) stats.hasDetails = true
  if (node.fill !== 'none') stats.usedPatterns.add(node.fill)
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

function addWireMarker(wire: ResolvedWire, markers: Set<MarkerKind>): void {
  if (wire.arrow === 'none') return
  markers.add(wire.accent ? 'arrow-accent' : 'arrow')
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
  readonly notes: readonly ResolvedNote[]
  readonly steps: readonly ResolvedStep[]
  readonly layers: readonly ResolvedLayer[]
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
    hasLinks: false,
    hasDetails: false,
    usedPatterns: new Set(),
    usedShapes: new Set(),
  }
  collectNodeStats(input.nodes, stats)

  const hasSignals = input.wires.some((w) => w.style === 'signal')
  const hasAnimations = hasSignals
  const hasSteps = input.steps.length > 0
  const hasLayers = input.layers.length > 0
  const staticOnly =
    !hasSteps &&
    !hasLayers &&
    !stats.hasLinks &&
    !stats.hasDetails &&
    !hasAnimations

  return {
    staticOnly,
    hasAnimations,
    hasSignals,
    hasIso: stats.hasIso,
    hasSteps,
    hasLayers,
    hasLinks: stats.hasLinks,
    hasDetails: stats.hasDetails,
    usedPatterns: [...stats.usedPatterns],
    usedMarkers: computeUsedMarkers(input.wires, input.notes, hasSignals),
    usedShapes: [...stats.usedShapes],
    usedTones: [],
    hasSequence: false,
    hasSmoothCurves: false,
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

function isWireableLeafShape(node: ResolvedNode): boolean {
  if (node.nodeType !== 'shape' || node.children.length > 0) return false
  return node.shape !== 'label' && node.shape !== 'bar'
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

function checkDuplicateWires(
  wires: readonly ResolvedWire[],
  diagnostics: Diagnostic[],
): void {
  const seen = new Map<string, ResolvedWire>()
  for (const wire of wires) {
    const key = `${endpointKey(wire.from)}->${endpointKey(wire.to)}#${wire.layer ?? ''}`
    const prev = seen.get(key)
    if (prev) {
      diagnostics.push({
        code: 'BP3005',
        severity: 'warning',
        message: `duplicate wire from '${wire.from.nodeId}' to '${wire.to.nodeId}'`,
        span: wire.span,
        related: prev.span
          ? [{ message: 'first declared here', span: prev.span }]
          : undefined,
      })
    } else {
      seen.set(key, wire)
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
): void {
  checkEmptyContainers(nodes, diagnostics)
  checkUnusedLayers(layers, usedLayers, diagnostics)
  checkDuplicateWires(wires, diagnostics)
  if (wires.length === 0) return

  const connected = new Set<string>()
  for (const wire of wires) {
    markAncestors(wire.from.nodeId, nodeIndex, connected)
    markAncestors(wire.to.nodeId, nodeIndex, connected)
  }
  checkDisconnectedNodes(nodes, connected, diagnostics)
}
