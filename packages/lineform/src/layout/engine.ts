/**
 * Recursive two-pass composable layout engine orchestrating Pass 1
 * (`measureNode`), Pass 2 (`placeNode`), port computation, obstacle-aware
 * routing, semantic attachments, and auto-fit scene assembly.
 */

import type {
  AnalyzedLineform,
  LineformScene,
  Diagnostic,
  LayoutKind,
  PlannedDim,
  PlannedLayer,
  PlannedLifeline,
  PlannedMark,
  PlannedMarkTick,
  PlannedPart,
  PlannedSequenceFrame,
  PlannedStep,
  Point,
  Rect,
  ResolvedContainerNode,
  ResolvedDim,
  ResolvedNode,
  ResolvedShapeNode,
} from '#src/ir'
import type { SequenceWireRoute } from '#src/route'
import {
  ISO_STORE_LIFT,
  MARGIN,
  SLAB_DROP,
  UNIT,
  buildPlannedAxis,
  computePorts,
  isoPlaneTransformFor,
  isoScreenRectForPlane,
  lerp,
  optional,
  partScreenRect,
  planDim,
  planMark,
  planWires,
  px,
  solveSceneAttachments,
  toPx,
} from '#src/route'

import { fitSceneBounds } from './bounds'
import { measureGrid } from './grid'
import { measureGroup } from './group'
import { measureLanes, measureStandaloneLane } from './lanes'
import { measureLinear } from './linear'
import { measureManual } from './manual'
import { measureShape } from './measure'
import { measureSequence } from './sequence'
import { measureStack } from './stack'
import { measureAuto } from './sugiyama'
import { fitScenePartTexts } from './text-fit'
import type {
  LaneAxisSpec,
  LaneGuideSpec,
  LaneHeaderSpec,
  LaneOverlaySpec,
  LanePhaseDimSpec,
  MeasureContext,
  MeasuredNode,
  SequenceLayoutMeta,
} from './types'

const TECHNICAL_MARGIN = MARGIN + 12

function contains_stack(nodes: readonly ResolvedNode[]): boolean {
  for (const node of nodes) {
    if (node.nodeType === 'container' && node.layout === 'stack') {
      return true
    }
    if (contains_stack(node.children)) {
      return true
    }
  }
  return false
}

type _ContainerMeasurer = (
  node: ResolvedContainerNode,
  ctx: MeasureContext,
  isRoot: boolean,
) => MeasuredNode

const CONTAINER_MEASURERS: Record<LayoutKind, _ContainerMeasurer> = {
  row: (node, ctx) => measureLinear(node, ctx),
  col: (node, ctx) => measureLinear(node, ctx),
  grid: (node, ctx) => measureGrid(node, ctx),
  group: (node, ctx) => measureGroup(node, ctx),
  lanes: (node, ctx) => measureLanes(node, ctx),
  lane: (node, ctx) => measureStandaloneLane(node, ctx),
  stack: (node, ctx) => measureStack(node, ctx),
  auto: (node, ctx) => measureAuto(node, ctx),
  manual: (node, ctx, isRoot) => measureManual(node, ctx, isRoot),
  sequence: (node, ctx) => measureSequence(node, ctx),
}

function measure_container(
  node: ResolvedContainerNode,
  ctx: MeasureContext,
  isRoot: boolean,
): MeasuredNode {
  return CONTAINER_MEASURERS[node.layout](node, ctx, isRoot)
}

function create_measure_context(
  analyzed: AnalyzedLineform,
  iso: boolean,
  diagnostics: Diagnostic[],
): MeasureContext {
  const ctx: MeasureContext = {
    wires: analyzed.wires,
    iso,
    ...(analyzed.portLabels !== undefined
      ? { portLabels: analyzed.portLabels }
      : {}),
    diagnostics,
    measure: (node, isRoot = false) =>
      node.nodeType === 'shape'
        ? measureShape(node, ctx)
        : measure_container(node, ctx, isRoot),
  }
  return ctx
}

function is_upright_plane(node: ResolvedShapeNode): boolean {
  return node.plane === 'xz' || node.plane === 'yz'
}

function is_raised_box_volume(node: ResolvedShapeNode): boolean {
  return (
    node.shape === 'box' &&
    (node.depth !== undefined || node.wall !== undefined)
  )
}

function is_raised_iso_volume(node: ResolvedShapeNode): boolean {
  if (is_upright_plane(node)) return false
  return node.shape === 'store' || is_raised_box_volume(node)
}

function iso_shape_lift_px(node: ResolvedShapeNode): number | undefined {
  if (!is_raised_iso_volume(node)) return undefined
  return (node.depth ?? ISO_STORE_LIFT) * UNIT
}

function is_thin_box_slab(
  node: ResolvedShapeNode,
  inStack: boolean,
): boolean {
  return (
    node.shape === 'box' &&
    !is_raised_box_volume(node) &&
    (inStack || node.z !== undefined)
  )
}

function iso_slab_drop_px(
  node: ResolvedShapeNode,
  inStack: boolean,
): number | undefined {
  if (is_upright_plane(node)) return undefined
  if (node.shape === 'plate') return (node.depth ?? SLAB_DROP) * UNIT
  return is_thin_box_slab(node, inStack) ? SLAB_DROP * UNIT : undefined
}

function is_elevated_box(node: ResolvedShapeNode): boolean {
  return (
    node.shape === 'box' &&
    (node.z !== undefined || is_raised_box_volume(node))
  )
}

function is_iso_elevated_node(node: ResolvedNode): boolean {
  if (node.nodeType !== 'shape' || is_upright_plane(node)) return false
  return node.shape === 'plate' || is_elevated_box(node)
}

function infer_root_layout(
  nodes: readonly ResolvedNode[],
  iso: boolean,
): 'manual' | 'stack' | 'col' {
  const anyPositioned = nodes.some(
    (n) => n.at !== undefined || n.anchor !== undefined,
  )
  if (anyPositioned) return 'manual'
  const allElevated = nodes.every(is_iso_elevated_node)
  return iso && allElevated ? 'stack' : 'col'
}

function synthetic_root(
  analyzed: AnalyzedLineform,
  iso: boolean,
): ResolvedContainerNode {
  return {
    nodeType: 'container',
    scopedId: '__root__',
    layout: infer_root_layout(analyzed.nodes, iso),
    children: analyzed.nodes,
    fill: 'none',
    accent: false,
    ports: [],
  }
}

function measure_root(
  analyzed: AnalyzedLineform,
  ctx: MeasureContext,
  iso: boolean,
): MeasuredNode | undefined {
  if (analyzed.nodes.length === 0) return undefined
  if (analyzed.nodes.length === 1) {
    const [only] = analyzed.nodes
    return only ? ctx.measure(only, true) : undefined
  }
  return ctx.measure(synthetic_root(analyzed, iso), true)
}

interface _IsoBounds {
  minX: number
  minY: number
}

function apply_nudge(
  x: number,
  y: number,
  nudge: Point | undefined,
): Point {
  return nudge ? [x + nudge[0], y + nudge[1]] : [x, y]
}

function record_iso_shape_bound(
  measured: MeasuredNode,
  x: number,
  y: number,
  z: number,
  inStack: boolean,
  acc: _IsoBounds,
): void {
  if (measured.node.nodeType !== 'shape') return
  const rectPx: Rect = {
    x: x * UNIT,
    y: y * UNIT,
    w: measured.w * UNIT,
    h: measured.h * UNIT,
  }
  const drop = iso_slab_drop_px(measured.node, inStack) ?? 0
  const lift = iso_shape_lift_px(measured.node) ?? 0
  const depthPx = (measured.node.depth ?? 0) * UNIT
  const screen = isoScreenRectForPlane(
    rectPx,
    measured.node.plane,
    z,
    [0, 0],
    drop,
    lift,
    depthPx,
  )
  acc.minX = Math.min(acc.minX, screen.x)
  acc.minY = Math.min(acc.minY, screen.y)
}

function scan_iso_bounds(
  measured: MeasuredNode,
  wx: number,
  wy: number,
  planeZ: number | undefined,
  inStack: boolean,
  acc: _IsoBounds,
): void {
  const [x, y] = apply_nudge(wx, wy, measured.node.nudge)
  const z = resolve_node_z(measured.node, planeZ)
  record_iso_shape_bound(measured, x, y, z, inStack, acc)
  const childInStack = Boolean(measured.meta?.isoStack)
  for (const child of measured.children) {
    scan_iso_bounds(
      child.measured,
      x + child.x,
      y + child.y,
      child.z ?? z,
      childInStack,
      acc,
    )
  }
}

function resolve_node_z(
  node: ResolvedNode,
  inherited: number | undefined,
): number {
  if (node.nodeType === 'shape' && node.z !== undefined) return node.z
  return inherited ?? 0
}

function compute_iso_origin(
  analyzed: AnalyzedLineform,
  root: MeasuredNode | undefined,
  iso: boolean,
): Point {
  if (analyzed.origin) return analyzed.origin
  if (!iso || !root) return [0, 0]
  const acc: _IsoBounds = { minX: Infinity, minY: Infinity }
  scan_iso_bounds(root, 0, 0, undefined, false, acc)
  if (!Number.isFinite(acc.minX)) return [10, 2]
  const ox = Math.ceil((MARGIN - acc.minX) / UNIT)
  const oy = Math.ceil((MARGIN - acc.minY) / UNIT)
  return [ox, oy]
}

interface _PlaceContext {
  readonly iso: boolean
  readonly origin: Point
  readonly parts: PlannedPart[]
  readonly groups: PlannedPart[]
  readonly extraMarks: PlannedMark[]
  readonly extraDims: PlannedDim[]
  readonly lifelines: PlannedLifeline[]
  readonly frames: PlannedSequenceFrame[]
  readonly sequenceWireRoutes: Map<string, SequenceWireRoute>
  readonly ancestors: Map<string, Set<string>>
}

interface _PlaceFrame {
  readonly x: number
  readonly y: number
  readonly w?: number
  readonly h?: number
  readonly z?: number
  readonly inIso: boolean
  readonly inStack: boolean
  readonly ancestorIds: readonly string[]
}

function common_part_fields(
  node: ResolvedNode,
): Pick<
  PlannedPart,
  | 'key'
  | 'scopedId'
  | 'shortId'
  | 'parentId'
  | 'fill'
  | 'accent'
  | 'color'
  | 'label'
  | 'sub'
  | 'detail'
  | 'href'
  | 'layer'
  | 'align'
  | 'border'
  | 'badge'
  | 'portLabels'
  | 'radius'
  | 'icon'
  | 'art'
  | 'span'
> {
  return {
    key: node.scopedId,
    scopedId: node.scopedId,
    fill: node.fill,
    accent: node.accent,
    ...optional('color', node.color),
    ...optional('shortId', node.shortId),
    ...optional('parentId', node.parentId),
    ...optional('label', node.label),
    ...optional('sub', node.sub),
    ...optional('detail', node.detail),
    ...optional('href', node.href),
    ...optional('layer', node.layer),
    ...optional('align', node.align),
    ...optional('border', node.border),
    ...optional('badge', node.badge),
    ...optional('portLabels', node.portLabels),
    ...optional('radius', node.radius),
    ...optional('icon', node.icon),
    ...optional('art', node.art),
    ...optional('span', node.span),
  }
}

function shape_extra_fields(
  node: ResolvedShapeNode,
): Pick<
  PlannedPart,
  | 'state'
  | 'parsedFields'
  | 'mono'
  | 'divider'
  | 'depth'
  | 'wall'
  | 'planeOrientation'
> {
  return {
    ...optional('state', node.state),
    ...optional('parsedFields', node.parsedFields),
    ...optional('mono', node.mono),
    ...optional('divider', node.divider),
    ...optional('depth', node.depth),
    ...optional('wall', node.wall),
    ...optional('planeOrientation', node.plane),
  }
}

function shape_axis_field(
  node: ResolvedShapeNode,
  rect: Rect,
): Pick<PlannedPart, 'axis'> {
  return node.shape === 'axis' ? { axis: buildPlannedAxis(node, rect) } : {}
}

function build_shape_part(
  node: ResolvedShapeNode,
  x: number,
  y: number,
  w: number,
  h: number,
  inIso: boolean,
  inStack: boolean,
  z: number,
  origin: Point,
): PlannedPart {
  if (inIso) {
    const rect: Rect = {
      x: x * UNIT,
      y: y * UNIT,
      w: w * UNIT,
      h: h * UNIT,
    }
    const drop = iso_slab_drop_px(node, inStack)
    const lift = iso_shape_lift_px(node)
    return {
      ...common_part_fields(node),
      ...shape_extra_fields(node),
      ...shape_axis_field(node, rect),
      shape: node.shape,
      rect,
      ports: [],
      plane: isoPlaneTransformFor(node.plane, rect, z, origin),
      z,
      ...optional('drop', drop),
      ...optional('lift', lift),
    }
  }
  const rect: Rect = { x: px(x), y: px(y), w: w * UNIT, h: h * UNIT }
  return {
    ...common_part_fields(node),
    ...shape_extra_fields(node),
    ...shape_axis_field(node, rect),
    shape: node.shape,
    rect,
    ports: [],
  }
}

function build_group_part(
  node: ResolvedContainerNode,
  x: number,
  y: number,
  w: number,
  h: number,
): PlannedPart {
  return {
    ...common_part_fields(node),
    shape: 'box',
    rect: { x: px(x), y: px(y), w: w * UNIT, h: h * UNIT },
    ports: [],
    isGroup: true,
    border: node.border ?? 'dashed',
    ...optional('badge', node.badge),
  }
}

function emit_lane_headers(
  headers: readonly LaneHeaderSpec[] | undefined,
  wx: number,
  wy: number,
  ctx: _PlaceContext,
): void {
  if (!headers) return
  for (const h of headers) {
    ctx.parts.push({
      key: h.id,
      scopedId: h.id,
      shape: 'label',
      rect: {
        x: px(wx + h.x),
        y: px(wy + h.y),
        w: h.w * UNIT,
        h: h.h * UNIT,
      },
      fill: 'none',
      accent: false,
      label: h.label,
      ports: [],
      ...optional('layer', h.layer),
      ...optional('span', h.span),
    })
  }
}

function build_lane_axis_ticks(
  fromPx: Point,
  toPxPt: Point,
  axis: LaneAxisSpec,
): PlannedMarkTick[] {
  const out: PlannedMarkTick[] = []
  const count = Math.max(1, axis.ticks)
  for (let i = 0; i <= count; i += 1) {
    const label = axis.labels[i]
    const tick: PlannedMarkTick = { at: lerp(fromPx, toPxPt, i / count) }
    out.push(label ? { ...tick, label } : tick)
  }
  return out
}

function emit_lane_axis(
  axis: LaneAxisSpec | undefined,
  wx: number,
  wy: number,
  ctx: _PlaceContext,
): void {
  if (!axis) return
  const fromPx = toPx([wx + axis.from[0], wy + axis.from[1]])
  const toPxPt = toPx([wx + axis.to[0], wy + axis.to[1]])
  ctx.extraMarks.push({
    key: axis.id,
    kind: 'axis',
    at: fromPx,
    to: toPxPt,
    r: UNIT,
    ticks: build_lane_axis_ticks(fromPx, toPxPt, axis),
    accent: false,
    ...optional('layer', axis.layer),
  })
}

function record_ancestors(
  scopedId: string,
  ancestorIds: readonly string[],
  ctx: _PlaceContext,
): void {
  if (ancestorIds.length > 0) {
    ctx.ancestors.set(scopedId, new Set(ancestorIds))
  }
}

function next_ancestors(
  node: ResolvedNode,
  ancestorIds: readonly string[],
): readonly string[] {
  const isGroup = node.nodeType === 'container' && node.layout === 'group'
  const isPlate = node.nodeType === 'shape' && node.shape === 'plate'
  return isGroup || isPlate ? [...ancestorIds, node.scopedId] : ancestorIds
}

function emit_sequence_frames(
  frames: SequenceLayoutMeta['frames'],
  wx: number,
  wy: number,
  ctx: _PlaceContext,
): void {
  for (const frame of frames) {
    const dividerYs = frame.dividerYs?.map((y) => px(wy + y))
    ctx.frames.push({
      key: frame.key,
      kind: frame.kind,
      rect: {
        x: px(wx + frame.rect.x),
        y: px(wy + frame.rect.y),
        w: frame.rect.w * UNIT,
        h: frame.rect.h * UNIT,
      },
      ...optional('label', frame.label),
      ...optional('dividerYs', dividerYs),
      ...optional('dividerLabels', frame.dividerLabels),
      ...optional('color', frame.color),
      ...optional('layer', frame.layer),
    })
  }
}

function emit_sequence_meta(
  seq: SequenceLayoutMeta | undefined,
  wx: number,
  wy: number,
  ctx: _PlaceContext,
): void {
  if (!seq) return
  for (const line of seq.lifelines) {
    ctx.lifelines.push({
      partId: line.partId,
      x: px(wx + line.x),
      y1: px(wy + line.y1),
      y2: px(wy + line.y2),
      ...optional('color', line.color),
      ...optional('layer', line.layer),
    })
  }
  emit_sequence_frames(seq.frames, wx, wy, ctx)
  for (const row of seq.wireRows) {
    ctx.sequenceWireRoutes.set(row.wireId, {
      fromX: px(wx + row.fromX),
      toX: px(wx + row.toX),
      y: px(wy + row.y),
      isSelf: row.isSelf,
    })
  }
}

function emit_lane_overlays(
  overlays: readonly LaneOverlaySpec[] | undefined,
  wx: number,
  wy: number,
  ctx: _PlaceContext,
): void {
  if (!overlays) return
  for (const ov of overlays) {
    ctx.groups.push({
      key: ov.id,
      scopedId: ov.id,
      shape: 'box',
      rect: {
        x: px(wx + ov.x),
        y: px(wy + ov.y),
        w: ov.w * UNIT,
        h: ov.h * UNIT,
      },
      fill: ov.fill,
      accent: ov.accent,
      ports: [],
      isGroup: true,
      border: ov.border ?? 'dashed',
      ...optional('shortId', ov.shortId),
      ...optional('label', ov.label),
      ...optional('badge', ov.badge),
      ...optional('color', ov.color),
      ...optional('layer', ov.layer),
      ...optional('span', ov.span),
    })
  }
}

function emit_lane_phases(
  phases: readonly LanePhaseDimSpec[] | undefined,
  wx: number,
  wy: number,
  ctx: _PlaceContext,
): void {
  if (!phases) return
  const dummyCtx = {
    partMap: new Map<string, PlannedPart>(),
    obstacles: [],
    groups: [],
    origin: ctx.origin,
  }
  for (const p of phases) {
    const dim: ResolvedDim = {
      id: p.id,
      from: [wx + p.from[0], wy + p.from[1]],
      to: [wx + p.to[0], wy + p.to[1]],
      offset: 0,
      accent: p.accent,
      ...optional('label', p.label),
      ...optional('color', p.color),
      ...optional('layer', p.layer),
      ...optional('span', p.span),
    }
    ctx.extraDims.push(planDim(dim, dummyCtx))
  }
}

function emit_lane_guides(
  guides: readonly LaneGuideSpec[] | undefined,
  wx: number,
  wy: number,
  ctx: _PlaceContext,
): void {
  if (!guides) return
  for (const g of guides) {
    ctx.extraMarks.push({
      key: g.id,
      kind: 'axis',
      at: toPx([wx + g.from[0], wy + g.from[1]]),
      to: toPx([wx + g.to[0], wy + g.to[1]]),
      r: UNIT,
      ticks: [],
      accent: false,
      ...optional('layer', g.layer),
    })
  }
}

function emit_container_extras(
  meta: MeasuredNode['meta'],
  wx: number,
  wy: number,
  ctx: _PlaceContext,
): void {
  if (!meta) return
  emit_lane_headers(meta.laneHeaders, wx, wy, ctx)
  emit_lane_axis(meta.laneAxis, wx, wy, ctx)
  emit_lane_overlays(meta.laneOverlays, wx, wy, ctx)
  emit_lane_phases(meta.lanePhases, wx, wy, ctx)
  emit_lane_guides(meta.laneGuides, wx, wy, ctx)
  emit_sequence_meta(meta.sequence, wx, wy, ctx)
}

function emit_node_self(
  measured: MeasuredNode,
  wx: number,
  wy: number,
  w: number,
  h: number,
  inIso: boolean,
  inStack: boolean,
  z: number,
  ctx: _PlaceContext,
): void {
  const { node } = measured
  if (node.nodeType === 'shape') {
    ctx.parts.push(
      build_shape_part(node, wx, wy, w, h, inIso, inStack, z, ctx.origin),
    )
    return
  }
  if (node.layout === 'group') {
    ctx.groups.push(build_group_part(node, wx, wy, w, h))
  }
  emit_container_extras(measured.meta, wx, wy, ctx)
}

function place_children(
  measured: MeasuredNode,
  wx: number,
  wy: number,
  z: number,
  inIso: boolean,
  childAnc: readonly string[],
  ctx: _PlaceContext,
): void {
  const childInStack = Boolean(measured.meta?.isoStack)
  for (const child of measured.children) {
    place_node(
      child.measured,
      {
        x: wx + child.x,
        y: wy + child.y,
        ...optional('w', child.w),
        ...optional('h', child.h),
        z: child.z ?? z,
        inIso,
        inStack: childInStack,
        ancestorIds: childAnc,
      },
      ctx,
    )
  }
}

function place_node(
  measured: MeasuredNode,
  frame: _PlaceFrame,
  ctx: _PlaceContext,
): void {
  const { node } = measured
  const [wx, wy] = apply_nudge(frame.x, frame.y, node.nudge)
  const w = frame.w ?? measured.w
  const h = frame.h ?? measured.h
  const inIso = frame.inIso || Boolean(measured.meta?.isoStack)
  const z = resolve_node_z(node, frame.z)

  record_ancestors(node.scopedId, frame.ancestorIds, ctx)
  emit_node_self(measured, wx, wy, w, h, inIso, frame.inStack, z, ctx)
  const childAnc = next_ancestors(node, frame.ancestorIds)
  place_children(measured, wx, wy, z, inIso, childAnc, ctx)
}

function is_floor_plate(part: PlannedPart): boolean {
  return (
    part.shape === 'plate' &&
    part.planeOrientation !== 'xz' &&
    part.planeOrientation !== 'yz'
  )
}

function iso_sort_rank(part: PlannedPart): number {
  const base = (part.z ?? 0) * 2
  return is_floor_plate(part) ? base : base + 1
}

function sort_iso_parts(parts: PlannedPart[]): PlannedPart[] {
  const indexed = parts.map((part, idx) => ({
    part,
    idx,
    rank: iso_sort_rank(part),
  }))
  indexed.sort((a, b) =>
    a.rank !== b.rank ? a.rank - b.rank : a.idx - b.idx,
  )
  return indexed.map((entry) => entry.part)
}

function attach_ports(
  parts: readonly PlannedPart[],
  portsByPart: ReadonlyMap<string, PlannedPart['ports']>,
): PlannedPart[] {
  return parts.map((part) => {
    const ports = portsByPart.get(part.scopedId)
    return ports ? { ...part, ports } : part
  })
}

function build_part_maps(
  parts: readonly PlannedPart[],
  groups: readonly PlannedPart[],
): {
  partMap: Map<string, PlannedPart>
  rectMap: Map<string, Rect>
} {
  const partMap = new Map<string, PlannedPart>()
  const rectMap = new Map<string, Rect>()
  for (const group of groups) {
    partMap.set(group.scopedId, group)
    rectMap.set(group.scopedId, group.rect)
  }
  for (const part of parts) {
    partMap.set(part.scopedId, part)
    rectMap.set(part.scopedId, part.rect)
  }
  return { partMap, rectMap }
}

function map_steps(analyzed: AnalyzedLineform): PlannedStep[] {
  return analyzed.steps.map((step) => ({
    id: step.id,
    index: step.index,
    title: step.title,
    focus: step.focus,
    wires: step.wires,
    layers: step.layers,
    ...optional('caption', step.caption),
  }))
}

function map_layers(analyzed: AnalyzedLineform): PlannedLayer[] {
  return analyzed.layers.map((layer) => ({
    id: layer.id,
    label: layer.label,
    visible: layer.visible,
  }))
}

function place_scene_parts(
  root: MeasuredNode | undefined,
  iso: boolean,
  origin: Point,
): _PlaceContext {
  const ctx: _PlaceContext = {
    iso,
    origin,
    parts: [],
    groups: [],
    extraMarks: [],
    extraDims: [],
    lifelines: [],
    frames: [],
    sequenceWireRoutes: new Map(),
    ancestors: new Map(),
  }
  if (root) {
    place_node(
      root,
      { x: 0, y: 0, inIso: iso, inStack: false, ancestorIds: [] },
      ctx,
    )
  }
  return ctx
}

function non_empty<T>(items: readonly T[]): readonly T[] | undefined {
  return items.length > 0 ? items : undefined
}

function is_iso_scene(analyzed: AnalyzedLineform): boolean {
  return (
    analyzed.projection === 'iso' ||
    analyzed.analysis.hasIso ||
    contains_stack(analyzed.nodes)
  )
}

function optional_port_labels(
  portLabels: boolean | undefined,
): { readonly portLabels: boolean } | Record<string, never> {
  return portLabels !== undefined ? { portLabels } : {}
}

function optional_frames(
  frames: readonly PlannedSequenceFrame[] | undefined,
):
  | { readonly frames: readonly PlannedSequenceFrame[] }
  | Record<string, never> {
  return frames ? { frames } : {}
}

function route_and_fit_scene(
  analyzed: AnalyzedLineform,
  placed: _PlaceContext,
  iso: boolean,
  origin: Point,
  diagnostics: Diagnostic[],
): LineformScene {
  const orderedParts = iso ? sort_iso_parts(placed.parts) : placed.parts
  const { rectMap } = build_part_maps(orderedParts, placed.groups)
  const { portsByPart, wireEnds } = computePorts(
    analyzed.nodeIndex,
    rectMap,
    analyzed.wires,
  )
  const partsWithPorts = attach_ports(orderedParts, portsByPart)
  const groupsWithPorts = attach_ports(placed.groups, portsByPart)
  const { partMap } = build_part_maps(partsWithPorts, groupsWithPorts)
  const seqRoutes =
    placed.sequenceWireRoutes.size > 0
      ? placed.sequenceWireRoutes
      : undefined
  const wires = planWires({
    wires: analyzed.wires,
    wireEnds,
    parts: partsWithPorts,
    groups: groupsWithPorts,
    partMap,
    ancestors: placed.ancestors,
    iso,
    origin,
    ...optional('sequenceWireRoutes', seqRoutes),
    ...optional_port_labels(analyzed.portLabels),
  })
  const baseAttachCtx = {
    partMap,
    obstacles: partsWithPorts.map((p) => partScreenRect(p, origin)),
    groups: groupsWithPorts.map((g) => partScreenRect(g, origin)),
    origin,
  }
  const marks = [
    ...placed.extraMarks,
    ...analyzed.marks.map((m) => planMark(m, baseAttachCtx)),
  ]
  const fittedParts = fitScenePartTexts(
    partsWithPorts,
    groupsWithPorts,
    wires,
    marks,
    origin,
  )
  const { partMap: fittedPartMap } = build_part_maps(
    fittedParts,
    groupsWithPorts,
  )
  const frames = non_empty(placed.frames)
  const { dims: resolvedDims, notes } = solveSceneAttachments({
    resolvedDims: analyzed.dims,
    resolvedNotes: analyzed.notes,
    parts: fittedParts,
    groups: groupsWithPorts,
    wires,
    ...optional_frames(frames),
    marks,
    partMap: fittedPartMap,
    origin,
    ...optional_port_labels(analyzed.portLabels),
  })
  const dims = [...placed.extraDims, ...resolvedDims]
  const margin =
    analyzed.variant === 'technical' ? TECHNICAL_MARGIN : MARGIN
  const fitted = fitSceneBounds({
    parts: fittedParts,
    groups: groupsWithPorts,
    wires,
    dims,
    notes,
    marks,
    ...optional('lifelines', non_empty(placed.lifelines)),
    ...optional('frames', frames),
    origin,
    margin,
    ...optional('minGrid', analyzed.canvas),
  })
  return {
    width: fitted.width,
    height: fitted.height,
    field: fitted.field,
    variant: analyzed.variant,
    ...optional('theme', analyzed.theme),
    ...optional('accent', analyzed.accent),
    iso,
    ...optional('grid', analyzed.grid),
    ...optional('symbols', analyzed.symbols),
    seed: analyzed.seed,
    parts: fitted.parts,
    groups: fitted.groups,
    wires: fitted.wires,
    dims: fitted.dims,
    notes: fitted.notes,
    marks: fitted.marks,
    ...optional('lifelines', fitted.lifelines),
    ...optional('frames', fitted.frames),
    steps: map_steps(analyzed),
    layers: map_layers(analyzed),
    analysis: analyzed.analysis,
    diagnostics,
    ...optional('title', analyzed.title),
    ...optional('caption', analyzed.caption),
    ...optional('portLabels', analyzed.portLabels),
  }
}

/**
 * Runs the complete two-pass composable layout engine, obstacle-aware
 * orthogonal/isometric wire router, and semantic attachment planner on an
 * {@link AnalyzedLineform}, producing a render-ready
 * {@link LineformScene}.
 */
export function layoutLineform(analyzed: AnalyzedLineform): LineformScene {
  const iso = is_iso_scene(analyzed)
  const diagnostics: Diagnostic[] = [...analyzed.diagnostics]
  const measureCtx = create_measure_context(analyzed, iso, diagnostics)
  const root = measure_root(analyzed, measureCtx, iso)
  const origin = compute_iso_origin(analyzed, root, iso)
  const placed = place_scene_parts(root, iso, origin)
  return route_and_fit_scene(analyzed, placed, iso, origin, diagnostics)
}
