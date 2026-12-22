/**
 * Static IR optimization hints (`LineformAnalysis`) and non-fatal lint
 * warnings (`LF3001`, `LF3002`, `LF3003`, `LF3005`).
 */

import type {
  ColorValue,
  Diagnostic,
  EndpointRef,
  Fill,
  GridSpec,
  LineformAnalysis,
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
  WireEndMarker,
} from '#src/ir'

interface _WalkStats {
  nodeCount: number
  groupCount: number
  hasIso: boolean
  hasSequence: boolean
  hasLinks: boolean
  hasDetails: boolean
  hasAxisArrow: boolean
  readonly usedPatterns: Set<Fill>
  readonly usedShapes: Set<ShapeKind>
  readonly usedColors: Set<ColorValue>
  readonly usedIcons: Set<string>
  readonly usedArt: Set<string>
}

function is_iso_shape(node: ResolvedShapeNode): boolean {
  return (
    node.shape === 'plate' ||
    node.z !== undefined ||
    node.plane !== undefined ||
    node.depth !== undefined ||
    node.wall !== undefined
  )
}

function has_axis_arrow(node: ResolvedShapeNode): boolean {
  return (
    node.shape === 'axis' &&
    node.arrow !== undefined &&
    node.arrow !== 'none'
  )
}

function visit_shape(node: ResolvedShapeNode, stats: _WalkStats): void {
  stats.nodeCount += 1
  stats.usedShapes.add(node.shape)
  if (is_iso_shape(node)) stats.hasIso = true
  if (node.wall === 'dots') stats.usedPatterns.add('dots')
  if (has_axis_arrow(node)) stats.hasAxisArrow = true
}

function visit_container(
  node: ResolvedContainerNode,
  stats: _WalkStats,
): void {
  if (node.layout === 'group') stats.groupCount += 1
  if (node.layout === 'stack' || node.dz !== undefined) stats.hasIso = true
  if (node.layout === 'sequence') stats.hasSequence = true
}

function visit_common_assets(node: ResolvedNode, stats: _WalkStats): void {
  if (node.shadow === 'dots') stats.usedPatterns.add('dots')
  if (node.icon !== undefined) stats.usedIcons.add(node.icon)
  if (node.art !== undefined) stats.usedArt.add(node.art)
}

function visit_common_stats(node: ResolvedNode, stats: _WalkStats): void {
  if (node.href !== undefined) stats.hasLinks = true
  if (node.detail !== undefined) stats.hasDetails = true
  if (node.fill !== 'none') stats.usedPatterns.add(node.fill)
  if (node.color !== undefined) stats.usedColors.add(node.color)
  visit_common_assets(node, stats)
}

function collect_node_stats(
  nodes: readonly ResolvedNode[],
  stats: _WalkStats,
): void {
  for (const node of nodes) {
    visit_common_stats(node, stats)
    if (node.nodeType === 'shape') visit_shape(node, stats)
    else visit_container(node, stats)
    collect_node_stats(node.children, stats)
  }
}

function is_accent_only_wire(wire: ResolvedWire): boolean {
  return (
    wire.color === 'accent' || (wire.accent && wire.color === undefined)
  )
}

function effective_start_marker(wire: ResolvedWire): WireEndMarker {
  if (wire.start !== undefined) return wire.start
  return wire.arrow === 'start' || wire.arrow === 'both' ? 'arrow' : 'none'
}

function effective_end_marker(wire: ResolvedWire): WireEndMarker {
  if (wire.end !== undefined) return wire.end
  return wire.arrow === 'end' || wire.arrow === 'both' ? 'arrow' : 'none'
}

function add_arrow_marker_for_wire(
  wire: ResolvedWire,
  markers: Set<MarkerKind>,
): void {
  if (is_accent_only_wire(wire)) {
    markers.add('arrow-accent')
    return
  }
  if (wire.color === undefined) markers.add('arrow')
}

function add_wire_marker(
  wire: ResolvedWire,
  markers: Set<MarkerKind>,
): void {
  const start = effective_start_marker(wire)
  const end = effective_end_marker(wire)
  if (start === 'dot' || end === 'dot') markers.add('dot')
  if (start === 'arrow' || end === 'arrow') {
    add_arrow_marker_for_wire(wire, markers)
  }
}

function compute_used_markers(
  wires: readonly ResolvedWire[],
  notes: readonly ResolvedNote[],
  hasSignals: boolean,
  hasAxisArrow: boolean,
): MarkerKind[] {
  const markers = new Set<MarkerKind>()
  for (const wire of wires) {
    add_wire_marker(wire, markers)
  }
  if (hasAxisArrow) markers.add('arrow')
  if (notes.length > 0 || hasSignals) markers.add('dot')
  return [...markers]
}

function is_dense_graph(wireCount: number, nodeCount: number): boolean {
  if (wireCount > 16) return true
  return wireCount > 8 && nodeCount > 0 && wireCount / nodeCount > 1.5
}

function compute_routing_complexity(
  wireCount: number,
  nodeCount: number,
): RoutingComplexity {
  if (wireCount <= 4) return 'trivial'
  return is_dense_graph(wireCount, nodeCount) ? 'dense' : 'moderate'
}

export interface AnalysisInput {
  readonly projection: Projection
  readonly grid?: GridSpec
  readonly nodes: readonly ResolvedNode[]
  readonly wires: readonly ResolvedWire[]
  readonly dims?: readonly ResolvedDim[]
  readonly notes: readonly ResolvedNote[]
  readonly marks?: readonly ResolvedMark[]
  readonly steps: readonly ResolvedStep[]
  readonly layers: readonly ResolvedLayer[]
}

function collect_colors(
  items: readonly { readonly color?: ColorValue }[] | undefined,
  out: Set<ColorValue>,
): void {
  if (!items) return
  for (const item of items) {
    if (item.color !== undefined) out.add(item.color)
  }
}

function is_static_only(
  stats: _WalkStats,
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
export function computeLineformAnalysis(
  input: AnalysisInput,
): LineformAnalysis {
  const stats: _WalkStats = {
    nodeCount: 0,
    groupCount: 0,
    hasIso: input.projection === 'iso' || input.grid?.mode === 'iso',
    hasSequence: false,
    hasLinks: false,
    hasDetails: false,
    hasAxisArrow: false,
    usedPatterns: new Set(),
    usedShapes: new Set(),
    usedColors: new Set(),
    usedIcons: new Set(),
    usedArt: new Set(),
  }
  collect_node_stats(input.nodes, stats)
  collect_colors(input.wires, stats.usedColors)
  collect_colors(input.dims, stats.usedColors)
  collect_colors(input.marks, stats.usedColors)

  const hasSignals = input.wires.some((w) => w.style === 'signal')
  const hasSmoothCurves = input.wires.some((w) => w.curve === 'smooth')
  const hasSteps = input.steps.length > 0
  const hasLayers = input.layers.length > 0

  return {
    staticOnly: is_static_only(stats, hasSteps, hasLayers, hasSignals),
    hasAnimations: hasSignals,
    hasSignals,
    hasIso: stats.hasIso,
    hasSteps,
    hasLayers,
    hasLinks: stats.hasLinks,
    hasDetails: stats.hasDetails,
    usedPatterns: [...stats.usedPatterns],
    usedMarkers: compute_used_markers(
      input.wires,
      input.notes,
      hasSignals,
      stats.hasAxisArrow,
    ),
    usedShapes: [...stats.usedShapes],
    usedColors: [...stats.usedColors],
    usedIcons: [...stats.usedIcons],
    usedArt: [...stats.usedArt],
    hasSequence: stats.hasSequence,
    hasSmoothCurves,
    nodeCount: stats.nodeCount,
    wireCount: input.wires.length,
    groupCount: stats.groupCount,
    routingComplexity: compute_routing_complexity(
      input.wires.length,
      stats.nodeCount,
    ),
  }
}

function endpoint_key(ep: EndpointRef): string {
  return `${ep.nodeId}|${ep.portId ?? ''}|${ep.side ?? ''}|${ep.along ?? ''}`
}

function mark_ancestors(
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
  'axis',
])

function is_wireable_leaf_shape(node: ResolvedNode): boolean {
  if (node.nodeType !== 'shape' || node.children.length > 0) return false
  return !NON_WIREABLE_SHAPES.has(node.shape)
}

function check_disconnected_nodes(
  nodes: readonly ResolvedNode[],
  connected: ReadonlySet<string>,
  diagnostics: Diagnostic[],
): void {
  for (const node of nodes) {
    if (is_wireable_leaf_shape(node) && !connected.has(node.scopedId)) {
      diagnostics.push({
        code: 'LF3001',
        severity: 'warning',
        message: `disconnected node '${node.scopedId}' has no wires`,
        span: node.span,
        hint: 'connect this node with a wire or remove it if unused',
      })
    }
    check_disconnected_nodes(node.children, connected, diagnostics)
  }
}

function check_empty_containers(
  nodes: readonly ResolvedNode[],
  diagnostics: Diagnostic[],
): void {
  for (const node of nodes) {
    if (node.nodeType === 'container' && node.children.length === 0) {
      diagnostics.push({
        code: 'LF3002',
        severity: 'warning',
        message: `empty ${node.layout} container '${node.scopedId}'`,
        span: node.span,
        hint: 'add child nodes or remove the empty container',
      })
    }
    check_empty_containers(node.children, diagnostics)
  }
}

function check_unused_layers(
  layers: readonly ResolvedLayer[],
  usedLayers: ReadonlySet<string>,
  diagnostics: Diagnostic[],
): void {
  for (const layer of layers) {
    if (!usedLayers.has(layer.id)) {
      diagnostics.push({
        code: 'LF3003',
        severity: 'warning',
        message: `unused layer '${layer.id}'`,
        span: layer.span,
        hint: `assign elements with layer=${layer.id} or remove the layer`,
      })
    }
  }
}

function report_duplicate_wire(
  wire: ResolvedWire,
  prev: ResolvedWire,
  diagnostics: Diagnostic[],
): void {
  diagnostics.push({
    code: 'LF3005',
    severity: 'warning',
    message: `duplicate wire from '${wire.from.nodeId}' to '${wire.to.nodeId}'`,
    span: wire.span,
    related: prev.span
      ? [{ message: 'first declared here', span: prev.span }]
      : undefined,
  })
}

function record_or_report_wire(
  wire: ResolvedWire,
  seen: Map<string, ResolvedWire>,
  diagnostics: Diagnostic[],
): void {
  const key = `${endpoint_key(wire.from)}->${endpoint_key(wire.to)}#${wire.layer ?? ''}`
  const prev = seen.get(key)
  if (prev) report_duplicate_wire(wire, prev, diagnostics)
  else seen.set(key, wire)
}

function check_duplicate_wires(
  wires: readonly ResolvedWire[],
  diagnostics: Diagnostic[],
  sequenceWireIds?: ReadonlySet<string>,
): void {
  const seen = new Map<string, ResolvedWire>()
  for (const wire of wires) {
    if (!sequenceWireIds?.has(wire.id)) {
      record_or_report_wire(wire, seen, diagnostics)
    }
  }
}

/**
 * Emits non-fatal IR lint warnings (`LF3001`, `LF3002`, `LF3003`,
 * `LF3005`).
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
  check_empty_containers(nodes, diagnostics)
  check_unused_layers(layers, usedLayers, diagnostics)
  check_duplicate_wires(wires, diagnostics, sequenceWireIds)
  if (wires.length === 0) return

  const connected = new Set<string>()
  for (const wire of wires) {
    mark_ancestors(wire.from.nodeId, nodeIndex, connected)
    mark_ancestors(wire.to.nodeId, nodeIndex, connected)
  }
  check_disconnected_nodes(nodes, connected, diagnostics)
}
