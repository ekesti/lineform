/**
 * Unified multi-pass collision auditor and iterative rip-up/reroute solver
 * for orthogonal Lineform wires and label pills.
 *
 * Audits every routed wire and pill globally against parts, non-ancestor
 * groups, group borders, rendered chrome (group headers, group badges, node
 * badges), sibling wire segments, and sibling label pills, then iteratively
 * rips up and reroutes offending wires with monotonic severity descent
 * before re-relaxing corridor label alignment.
 */

import type {
  PlannedPart,
  PlannedWire,
  Point,
  Rect,
  ResolvedWire,
  Side,
} from '#src/ir'

import { segmentKey } from './astar'
import { axisLabelObstacles } from './axis'
import { selectBestMultiSideRoute } from './candidates'
import { alignCorridorLabels } from './corridor'
import { sampleWireSegments } from './curves'
import {
  auditGroupCollisions,
  auditIsoWires,
  auditPartCollisions,
  auditTextCollisions,
} from './exhaustive-audit'
import type {
  GroupCollisionAudit,
  IsoWireCollisionAudit,
  PartCollisionAudit,
  TextCollisionAudit,
} from './exhaustive-audit'
import {
  PART_BORDER_CLEARANCE,
  collectChromeObstacles,
  collectPortLabelObstacles,
  groupEnclosesEndpoint,
  groupLabelObstacles,
  inflateRect,
  nodeBadgeRect,
  optional,
  rectsOverlap,
  roundedPath,
  segmentIntersectsRect,
  segmentNearRectBorder,
  segmentRidesPartBorder,
  segmentRidesRectBorder,
  segmentsMidpoint,
  wirePillRect,
} from './geom'
import { isValidPassUnderGeometry } from './pass-under'
import type { ResolvedWireEnds } from './ports'
import { auditIsoRisers } from './riser'
import type { RiserCollisionAudit } from './riser'
import { auditAnnotations, auditSequenceCollisions } from './scene-audit'
import type {
  AnnotationCollisionAudit,
  SceneAuditExtras,
  SequenceCollisionAudit,
} from './scene-audit'
import { pickSmoothLabelPoint, selectBestSmoothCurve } from './smooth-route'

const MAX_REFINEMENT_PASSES = 3
const GROUP_BORDER_CLEARANCE = 6
const ALL_GROUP_BORDER_CLEARANCE = 14
const CHROME_SEGMENT_PAD = 4

const WEIGHT_PART = 100_000
const WEIGHT_CHROME = 60_000
const WEIGHT_BORDER = 50_000
const WEIGHT_PILL = 4_000
const WEIGHT_COLLINEAR = 3_000

/**
 * Per-wire collision audit report produced by {@link auditSceneCollisions}.
 */
export interface WireCollisionAudit {
  readonly wireIndex: number
  readonly wireId: string
  readonly partHits: number
  readonly chromeHits: number
  readonly borderHits: number
  readonly pillHits: number
  readonly collinearHits: number
  readonly severity: number
}

/**
 * Full scene collision audit summary returned by
 * {@link auditSceneCollisions}.
 */
export interface SceneCollisionReport {
  readonly totalSeverity: number
  readonly collidingWires: readonly WireCollisionAudit[]
  readonly annotationCollisions: readonly AnnotationCollisionAudit[]
  readonly sequenceCollisions: readonly SequenceCollisionAudit[]
  readonly riserCollisions: readonly RiserCollisionAudit[]
  readonly partCollisions: readonly PartCollisionAudit[]
  readonly groupCollisions: readonly GroupCollisionAudit[]
  readonly textCollisions: readonly TextCollisionAudit[]
  readonly isoWireCollisions: readonly IsoWireCollisionAudit[]
}

/**
 * Inputs for {@link solvePlanWireCollisions}.
 */
export interface SolvePlanWiresInput {
  readonly wires: readonly PlannedWire[]
  readonly resolvedById: ReadonlyMap<string, ResolvedWire>
  readonly wireEnds: ReadonlyMap<string, ResolvedWireEnds>
  readonly parts: readonly PlannedPart[]
  readonly groups: readonly PlannedPart[]
  readonly partMap: ReadonlyMap<string, PlannedPart>
  readonly ancestors: ReadonlyMap<string, ReadonlySet<string>>
  readonly portLabels?: boolean
  readonly pickLabel: (
    wire: ResolvedWire,
    points: readonly Point[],
    placedPills: readonly Rect[],
    otherSegments: readonly (readonly [Point, Point])[],
  ) => Point | undefined
}

interface _WirePeerGeometry {
  readonly otherSegments: readonly (readonly [Point, Point])[]
  readonly unrelatedSegments: readonly (readonly [Point, Point])[]
  readonly otherPills: readonly Rect[]
  readonly usedSegments: ReadonlySet<string>
  readonly sideUsage: ReadonlyMap<string, number>
}

interface _AuditEnv {
  readonly parts: readonly PlannedPart[]
  readonly partRects: readonly Rect[]
  readonly partMap: ReadonlyMap<string, PlannedPart>
  readonly groups: readonly PlannedPart[]
  readonly ancestors: ReadonlyMap<string, ReadonlySet<string>>
  readonly chromeObstacles: readonly Rect[]
  readonly portLabelObstacles: readonly Rect[]
  readonly allGroupRects: readonly Rect[]
  readonly labelObstacles: readonly Rect[]
}

function has_ancestor(
  nodeId: string,
  candidateId: string,
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  return ancestors.get(nodeId)?.has(candidateId) ?? false
}

function is_ancestor_of_either(
  id: string,
  fromId: string,
  toId: string,
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  return (
    has_ancestor(fromId, id, ancestors) || has_ancestor(toId, id, ancestors)
  )
}

function is_excluded_group(
  groupId: string,
  fromId: string,
  toId: string,
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  if (groupId === fromId || groupId === toId) return true
  return is_ancestor_of_either(groupId, fromId, toId, ancestors)
}

function is_axis_endpoint(
  part: PlannedPart,
  fromId: string,
  toId: string,
): boolean {
  return (
    part.shape === 'axis' &&
    (part.scopedId === fromId || part.scopedId === toId)
  )
}

function append_audit_part_obstacle(
  part: PlannedPart,
  fromId: string,
  toId: string,
  obstacles: Rect[],
  nonEndpointParts: Rect[],
): void {
  if (!is_axis_endpoint(part, fromId, toId)) obstacles.push(part.rect)
  if (part.scopedId !== fromId && part.scopedId !== toId) {
    nonEndpointParts.push(part.rect)
  }
}

function collect_audit_part_obstacles(
  fromId: string,
  toId: string,
  env: _AuditEnv,
  obstacles: Rect[],
  nonEndpointParts: Rect[],
): void {
  for (const part of env.parts) {
    if (is_ancestor_of_either(part.scopedId, fromId, toId, env.ancestors)) {
      continue
    }
    append_audit_part_obstacle(
      part,
      fromId,
      toId,
      obstacles,
      nonEndpointParts,
    )
  }
}

function is_blocking_audit_group(
  group: PlannedPart,
  fromId: string,
  toId: string,
  fromRect: Rect | undefined,
  toRect: Rect | undefined,
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  if (is_excluded_group(group.scopedId, fromId, toId, ancestors)) {
    return false
  }
  return !groupEnclosesEndpoint(group.rect, fromRect, toRect)
}

function collect_audit_group_obstacles(
  fromId: string,
  toId: string,
  env: _AuditEnv,
  obstacles: Rect[],
  nonAncGroups: Rect[],
): void {
  const fromRect = env.partMap.get(fromId)?.rect
  const toRect = env.partMap.get(toId)?.rect
  for (const group of env.groups) {
    if (
      is_blocking_audit_group(
        group,
        fromId,
        toId,
        fromRect,
        toRect,
        env.ancestors,
      )
    ) {
      obstacles.push(group.rect)
      nonAncGroups.push(group.rect)
    }
  }
}

function build_wire_obstacle_sets(
  fromId: string,
  toId: string,
  env: _AuditEnv,
): {
  readonly obstacles: Rect[]
  readonly nonEndpointParts: Rect[]
  readonly nonAncGroups: Rect[]
} {
  const obstacles: Rect[] = []
  const nonEndpointParts: Rect[] = []
  const nonAncGroups: Rect[] = []
  collect_audit_part_obstacles(
    fromId,
    toId,
    env,
    obstacles,
    nonEndpointParts,
  )
  collect_audit_group_obstacles(fromId, toId, env, obstacles, nonAncGroups)
  return { obstacles, nonEndpointParts, nonAncGroups }
}

function push_sampled_segments(
  wire: PlannedWire,
  out: (readonly [Point, Point])[],
  used: Set<string>,
): void {
  for (const [a, b] of sampleWireSegments(wire)) {
    out.push([a, b])
    used.add(segmentKey(a, b))
  }
}

function infer_segment_side(a: Point, b: Point): Side {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'e' : 'w'
  return dy >= 0 ? 's' : 'n'
}

function bump_usage(
  map: Map<string, number>,
  partId: string,
  side: Side,
): void {
  const key = `${partId}:${side}`
  map.set(key, (map.get(key) ?? 0) + 1)
}

function record_peer_sides(
  wire: PlannedWire,
  sideUsage: Map<string, number>,
): void {
  const [first, second] = wire.points
  const beforeLast = wire.points.at(-2)
  const last = wire.points.at(-1)
  if (first && second) {
    bump_usage(sideUsage, wire.ends[0], infer_segment_side(first, second))
  }
  if (beforeLast && last) {
    bump_usage(
      sideUsage,
      wire.ends[1],
      infer_segment_side(last, beforeLast),
    )
  }
}

function points_coincident(
  a: Point | undefined,
  b: Point | undefined,
): boolean {
  if (!a || !b) return false
  return Math.abs(a[0] - b[0]) <= 1 && Math.abs(a[1] - b[1]) <= 1
}

function shares_trunk_anchor(a: PlannedWire, b: PlannedWire): boolean {
  const sameSrc =
    a.ends[0] === b.ends[0] && points_coincident(a.points[0], b.points[0])
  const sameDst =
    a.ends[1] === b.ends[1] &&
    points_coincident(a.points.at(-1), b.points.at(-1))
  return sameSrc || sameDst
}

function is_unrelated_ortho_peer(
  wire: PlannedWire,
  selfWire: PlannedWire | undefined,
): boolean {
  if (wire.curve === 'smooth') return false
  return !selfWire || !shares_trunk_anchor(selfWire, wire)
}

function record_peer_wire(
  wire: PlannedWire,
  selfWire: PlannedWire | undefined,
  otherSegments: (readonly [Point, Point])[],
  unrelatedSegments: (readonly [Point, Point])[],
  otherPills: Rect[],
  usedSegments: Set<string>,
  sideUsage: Map<string, number>,
): void {
  push_sampled_segments(wire, otherSegments, usedSegments)
  if (is_unrelated_ortho_peer(wire, selfWire)) {
    push_sampled_segments(wire, unrelatedSegments, usedSegments)
  }
  record_peer_sides(wire, sideUsage)
  if (wire.label && wire.labelAt) {
    otherPills.push(wirePillRect(wire.labelAt, wire.label))
  }
}

function collect_peer_geometry(
  wires: readonly PlannedWire[],
  skipIndex: number,
): _WirePeerGeometry {
  const selfWire = wires[skipIndex]
  const otherSegments: (readonly [Point, Point])[] = []
  const unrelatedSegments: (readonly [Point, Point])[] = []
  const otherPills: Rect[] = []
  const usedSegments = new Set<string>()
  const sideUsage = new Map<string, number>()
  for (let i = 0; i < wires.length; i += 1) {
    const w = wires[i]
    if (i !== skipIndex && w && !w.under) {
      record_peer_wire(
        w,
        selfWire,
        otherSegments,
        unrelatedSegments,
        otherPills,
        usedSegments,
        sideUsage,
      )
    }
  }
  return {
    otherSegments,
    unrelatedSegments,
    otherPills,
    usedSegments,
    sideUsage,
  }
}

function count_seg_rect_hits(
  a: Point,
  b: Point,
  rects: readonly Rect[],
  test: (a: Point, b: Point, r: Rect) => boolean,
): number {
  let hits = 0
  for (const r of rects) {
    if (test(a, b, r)) hits += 1
  }
  return hits
}

function count_seg_list_hits(
  segments: readonly (readonly [Point, Point])[],
  rects: readonly Rect[],
  test: (a: Point, b: Point, r: Rect) => boolean,
): number {
  let count = 0
  for (const [a, b] of segments) {
    count += count_seg_rect_hits(a, b, rects, test)
  }
  return count
}

function ranges_strictly_overlap(
  a0: number,
  a1: number,
  b0: number,
  b1: number,
): boolean {
  return (
    Math.min(Math.max(a0, a1), Math.max(b0, b1)) -
      Math.max(Math.min(a0, a1), Math.min(b0, b1)) >
    2
  )
}

function vertical_collinear_overlap(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point,
): boolean {
  if (Math.abs(a1[0] - a2[0]) > 0.5 || Math.abs(b1[0] - b2[0]) > 0.5) {
    return false
  }
  return (
    Math.abs(a1[0] - b1[0]) <= 1 &&
    ranges_strictly_overlap(a1[1], a2[1], b1[1], b2[1])
  )
}

function horizontal_collinear_overlap(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point,
): boolean {
  if (Math.abs(a1[1] - a2[1]) > 0.5 || Math.abs(b1[1] - b2[1]) > 0.5) {
    return false
  }
  return (
    Math.abs(a1[1] - b1[1]) <= 1 &&
    ranges_strictly_overlap(a1[0], a2[0], b1[0], b2[0])
  )
}

function segments_collinear_overlap(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point,
): boolean {
  return (
    vertical_collinear_overlap(a1, a2, b1, b2) ||
    horizontal_collinear_overlap(a1, a2, b1, b2)
  )
}

function count_seg_collinear(
  a: Point,
  b: Point,
  otherSegments: readonly (readonly [Point, Point])[],
): number {
  let count = 0
  for (const [p1, p2] of otherSegments) {
    if (segments_collinear_overlap(a, b, p1, p2)) count += 1
  }
  return count
}

function count_collinear_overlaps(
  points: readonly Point[],
  otherSegments: readonly (readonly [Point, Point])[],
): number {
  let count = 0
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (a && b) count += count_seg_collinear(a, b, otherSegments)
  }
  return count
}

function count_rect_overlaps(rect: Rect, others: readonly Rect[]): number {
  let hits = 0
  for (const other of others) {
    if (rectsOverlap(rect, other, 0)) hits += 1
  }
  return hits
}

function count_seg_hits_rect(
  rect: Rect,
  segments: readonly (readonly [Point, Point])[],
): number {
  let hits = 0
  for (const [a, b] of segments) {
    if (segmentIntersectsRect(a, b, rect, 0)) hits += 1
  }
  return hits
}

function count_rect_overlaps_padded(
  rect: Rect,
  others: readonly Rect[],
  pad: number,
): number {
  let hits = 0
  for (const other of others) {
    const target = pad > 0 ? inflateRect(other, pad) : other
    if (rectsOverlap(rect, target, 0)) hits += 1
  }
  return hits
}

function count_own_pill_collisions(
  wire: PlannedWire,
  otherPills: readonly Rect[],
  otherSegments: readonly (readonly [Point, Point])[],
  partRects: readonly Rect[],
  labelObstacles: readonly Rect[],
): number {
  if (!wire.label || !wire.labelAt) return 0
  const pill = wirePillRect(wire.labelAt, wire.label)
  return (
    count_rect_overlaps_padded(pill, partRects, 1) +
    count_rect_overlaps(pill, otherPills) +
    count_rect_overlaps(pill, labelObstacles) +
    count_seg_hits_rect(inflateRect(pill, 2), otherSegments)
  )
}

function count_part_border_hits(
  segments: readonly (readonly [Point, Point])[],
  nonEndpointParts: readonly Rect[],
  isSmooth: boolean,
): number {
  if (isSmooth) {
    return count_seg_list_hits(segments, nonEndpointParts, (a, b, r) =>
      segmentIntersectsRect(
        a,
        b,
        inflateRect(r, PART_BORDER_CLEARANCE - 1),
        0.5,
      ),
    )
  }
  return count_seg_list_hits(segments, nonEndpointParts, (a, b, r) =>
    segmentRidesPartBorder(a, b, r, PART_BORDER_CLEARANCE),
  )
}

function has_valid_pass_under(
  wire: PlannedWire,
  nonEndpointParts: readonly Rect[],
  env: _AuditEnv,
): boolean {
  const fromRect = env.partMap.get(wire.ends[0])?.rect
  const toRect = env.partMap.get(wire.ends[1])?.rect
  if (!fromRect || !toRect) return false
  return isValidPassUnderGeometry(
    wire.points,
    fromRect,
    toRect,
    nonEndpointParts,
    env.partRects,
  )
}

function count_rect_seg_hits(
  segments: readonly (readonly [Point, Point])[],
  rects: readonly Rect[],
): number {
  return count_seg_list_hits(segments, rects, (a, b, r) =>
    segmentIntersectsRect(a, b, r, 0.5),
  )
}

function count_wire_part_hits(
  wire: PlannedWire,
  segments: readonly (readonly [Point, Point])[],
  obstacles: readonly Rect[],
  nonEndpointParts: readonly Rect[],
  nonAncGroups: readonly Rect[],
  env: _AuditEnv,
): number {
  if (!wire.passUnder) return count_rect_seg_hits(segments, obstacles)
  if (has_valid_pass_under(wire, nonEndpointParts, env)) {
    return count_rect_seg_hits(segments, nonAncGroups)
  }
  return count_rect_seg_hits(segments, obstacles) + 1
}

function audit_single_wire(
  wire: PlannedWire,
  wireIndex: number,
  wires: readonly PlannedWire[],
  env: _AuditEnv,
): WireCollisionAudit {
  const { obstacles, nonEndpointParts, nonAncGroups } =
    build_wire_obstacle_sets(wire.ends[0], wire.ends[1], env)
  const peers = collect_peer_geometry(wires, wireIndex)
  const segments = sampleWireSegments(wire)
  const isSmooth = wire.curve === 'smooth'
  const partHits = count_wire_part_hits(
    wire,
    segments,
    obstacles,
    nonEndpointParts,
    nonAncGroups,
    env,
  )
  const partBorderHits = count_part_border_hits(
    segments,
    nonEndpointParts,
    isSmooth,
  )
  const chromeHits =
    count_seg_list_hits(segments, env.chromeObstacles, (a, b, r) =>
      segmentIntersectsRect(a, b, inflateRect(r, CHROME_SEGMENT_PAD), 0.5),
    ) +
    count_seg_list_hits(segments, env.portLabelObstacles, (a, b, r) =>
      segmentIntersectsRect(a, b, r, 0.5),
    )
  const nonAncHits = count_seg_list_hits(
    segments,
    nonAncGroups,
    (a, b, r) => segmentNearRectBorder(a, b, r, GROUP_BORDER_CLEARANCE),
  )
  const allBorderHits = isSmooth
    ? 0
    : count_seg_list_hits(segments, env.allGroupRects, (a, b, r) =>
        segmentRidesRectBorder(a, b, r, ALL_GROUP_BORDER_CLEARANCE),
      )
  const borderHits = nonAncHits + allBorderHits + partBorderHits
  const segPillHits = count_seg_list_hits(
    segments,
    peers.otherPills,
    (a, b, r) => segmentIntersectsRect(a, b, inflateRect(r, 2), 0),
  )
  const pillHits =
    segPillHits +
    count_own_pill_collisions(
      wire,
      peers.otherPills,
      peers.otherSegments,
      env.partRects,
      env.labelObstacles,
    )
  const collinearHits = isSmooth
    ? 0
    : count_collinear_overlaps(wire.points, peers.unrelatedSegments)
  const severity =
    partHits * WEIGHT_PART +
    chromeHits * WEIGHT_CHROME +
    borderHits * WEIGHT_BORDER +
    pillHits * WEIGHT_PILL +
    collinearHits * WEIGHT_COLLINEAR
  return {
    wireIndex,
    wireId: wire.id,
    partHits,
    chromeHits,
    borderHits,
    pillHits,
    collinearHits,
    severity,
  }
}

function collect_node_badges(parts: readonly PlannedPart[]): Rect[] {
  const out: Rect[] = []
  for (const part of parts) {
    const rect = nodeBadgeRect(part)
    if (rect) out.push(rect)
  }
  return out
}

function build_audit_part_map(
  parts: readonly PlannedPart[],
  groups: readonly PlannedPart[],
): Map<string, PlannedPart> {
  const map = new Map<string, PlannedPart>()
  for (const g of groups) map.set(g.scopedId, g)
  for (const p of parts) map.set(p.scopedId, p)
  return map
}

function build_audit_env(
  parts: readonly PlannedPart[],
  groups: readonly PlannedPart[],
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
  portLabels?: boolean,
): _AuditEnv {
  const chromeObstacles = collectChromeObstacles(parts, groups)
  const portLabelObstacles = collectPortLabelObstacles(parts, portLabels)
  const nodeBadges = collect_node_badges(parts)
  const labelObstacles = [
    ...groups.flatMap(groupLabelObstacles),
    ...nodeBadges,
    ...portLabelObstacles,
    ...parts.flatMap(axisLabelObstacles),
  ]
  return {
    parts,
    partRects: parts.map((p) => p.rect),
    partMap: build_audit_part_map(parts, groups),
    groups,
    ancestors,
    chromeObstacles,
    portLabelObstacles,
    allGroupRects: groups.map((g) => g.rect),
    labelObstacles,
  }
}

function is_auditable_wire(wire: PlannedWire): boolean {
  return (
    !wire.under && wire.points.length >= 2 && wire.ends[0] !== wire.ends[1]
  )
}

function audit_wire_if_eligible(
  wire: PlannedWire | undefined,
  wireIndex: number,
  wires: readonly PlannedWire[],
  env: _AuditEnv,
): WireCollisionAudit | undefined {
  if (!wire || !is_auditable_wire(wire)) return undefined
  const report = audit_single_wire(wire, wireIndex, wires, env)
  return report.severity > 0 ? report : undefined
}

function collect_parent_chain(
  part: PlannedPart,
  groupIds: ReadonlySet<string>,
): Set<string> {
  const chain = new Set<string>()
  const segments = part.scopedId.split('.').slice(0, -1)
  let prefix = ''
  for (const seg of segments) {
    prefix = prefix ? `${prefix}.${seg}` : seg
    if (groupIds.has(prefix)) chain.add(prefix)
  }
  if (part.parentId) chain.add(part.parentId)
  return chain
}

function infer_ancestors(
  parts: readonly PlannedPart[],
  groups: readonly PlannedPart[],
): ReadonlyMap<string, ReadonlySet<string>> {
  const containerIds = new Set<string>()
  for (const p of parts) containerIds.add(p.scopedId)
  for (const g of groups) containerIds.add(g.scopedId)
  const map = new Map<string, Set<string>>()
  for (const item of [...parts, ...groups]) {
    const chain = collect_parent_chain(item, containerIds)
    if (chain.size > 0) map.set(item.scopedId, chain)
  }
  return map
}

function sum_severities(
  items: readonly { readonly severity: number }[],
): number {
  let total = 0
  for (const item of items) total += item.severity
  return total
}

function audit_plan_wires(
  wires: readonly PlannedWire[],
  env: _AuditEnv,
): WireCollisionAudit[] {
  const out: WireCollisionAudit[] = []
  for (let i = 0; i < wires.length; i += 1) {
    const report = audit_wire_if_eligible(wires[i], i, wires, env)
    if (report) out.push(report)
  }
  out.sort((a, b) => b.severity - a.severity)
  return out
}

function skip_plan_wire_audit(
  iso: boolean,
  extras: SceneAuditExtras | undefined,
): boolean {
  if (iso) return true
  if (!extras) return false
  return Boolean(extras.isSequence) || Boolean(extras.frames?.length)
}

function should_audit_risers(
  wires: readonly PlannedWire[],
  iso: boolean,
): boolean {
  return iso || wires.some((w) => Boolean(w.under))
}

function collect_riser_collisions(
  wires: readonly PlannedWire[],
  parts: readonly PlannedPart[],
  iso: boolean,
): RiserCollisionAudit[] {
  return should_audit_risers(wires, iso) ? auditIsoRisers(wires, parts) : []
}

function collect_plan_wire_collisions(
  wires: readonly PlannedWire[],
  env: _AuditEnv,
  iso: boolean,
  extras: SceneAuditExtras | undefined,
): WireCollisionAudit[] {
  return skip_plan_wire_audit(iso, extras)
    ? []
    : audit_plan_wires(wires, env)
}

function is_iso_scene_audit(
  parts: readonly PlannedPart[],
  extras: SceneAuditExtras | undefined,
): boolean {
  return Boolean(extras?.iso) || parts.some((p) => Boolean(p.plane))
}

function collect_iso_wire_collisions(
  wires: readonly PlannedWire[],
  parts: readonly PlannedPart[],
  iso: boolean,
  origin: Point,
): IsoWireCollisionAudit[] {
  return iso ? auditIsoWires(wires, parts, origin) : []
}

function collect_annotation_collisions(
  parts: readonly PlannedPart[],
  groups: readonly PlannedPart[],
  wires: readonly PlannedWire[],
  extras: SceneAuditExtras | undefined,
): AnnotationCollisionAudit[] {
  return extras ? auditAnnotations(parts, groups, wires, extras) : []
}

function total_report_severity(
  lists: readonly (readonly { readonly severity: number }[])[],
): number {
  let total = 0
  for (const list of lists) total += sum_severities(list)
  return total
}

function resolve_audit_origin(extras: SceneAuditExtras | undefined): Point {
  return extras?.origin ?? [0, 0]
}

function build_scene_report(
  collidingWires: readonly WireCollisionAudit[],
  annotationCollisions: readonly AnnotationCollisionAudit[],
  sequenceCollisions: readonly SequenceCollisionAudit[],
  riserCollisions: readonly RiserCollisionAudit[],
  partCollisions: readonly PartCollisionAudit[],
  groupCollisions: readonly GroupCollisionAudit[],
  textCollisions: readonly TextCollisionAudit[],
  isoWireCollisions: readonly IsoWireCollisionAudit[],
): SceneCollisionReport {
  return {
    totalSeverity: total_report_severity([
      collidingWires,
      annotationCollisions,
      sequenceCollisions,
      riserCollisions,
      partCollisions,
      groupCollisions,
      textCollisions,
      isoWireCollisions,
    ]),
    collidingWires,
    annotationCollisions,
    sequenceCollisions,
    riserCollisions,
    partCollisions,
    groupCollisions,
    textCollisions,
    isoWireCollisions,
  }
}

/**
 * Exhaustively audits all elements of a Lineform scene across all 12
 * collision classes: plan & smooth wires/pills, pass-under safety, port pin
 * labels, callout notes and dimensions, sequence wires/pills/frame chrome &
 * borders, isometric vertical risers (text, peer collinearity, and
 * footprint containment), non-riser isometric wires, part-vs-part overlaps
 * (2D & 2.5D SAT), non-member part-vs-group borders, and text/icon
 * overflow.
 */
export function auditSceneCollisions(
  wires: readonly PlannedWire[],
  parts: readonly PlannedPart[],
  groups: readonly PlannedPart[],
  ancestors?: ReadonlyMap<string, ReadonlySet<string>>,
  extras?: SceneAuditExtras,
): SceneCollisionReport {
  const resolvedAnc = ancestors ?? infer_ancestors(parts, groups)
  const iso = is_iso_scene_audit(parts, extras)
  const origin = resolve_audit_origin(extras)
  const env = build_audit_env(
    parts,
    groups,
    resolvedAnc,
    extras?.portLabels,
  )
  return build_scene_report(
    collect_plan_wire_collisions(wires, env, iso, extras),
    collect_annotation_collisions(parts, groups, wires, extras),
    auditSequenceCollisions(wires, parts, extras?.frames),
    collect_riser_collisions(wires, parts, iso),
    auditPartCollisions(parts, resolvedAnc, iso, origin),
    auditGroupCollisions(parts, groups, resolvedAnc),
    auditTextCollisions(parts),
    collect_iso_wire_collisions(wires, parts, iso, origin),
  )
}

function is_reroutable_resolved(resolved: ResolvedWire): boolean {
  return (
    !resolved.via?.length && resolved.from.nodeId !== resolved.to.nodeId
  )
}

function can_reroute_wire(
  resolved: ResolvedWire | undefined,
  wire: PlannedWire | undefined,
): resolved is ResolvedWire {
  if (!resolved || !wire) return false
  return is_auditable_wire(wire) && is_reroutable_resolved(resolved)
}

function rerouted_mid_fields(
  resolved: ResolvedWire,
  points: readonly Point[],
): Pick<PlannedWire, 'midAt' | 'midAngle'> {
  if (!resolved.mid) return {}
  const segs = sampleWireSegments({
    points,
    ...(resolved.curve ? { curve: resolved.curve } : {}),
  })
  const mid = segmentsMidpoint(segs)
  return {
    ...optional('midAt', mid?.at),
    ...optional('midAngle', mid?.angle),
  }
}

function with_rerouted_label(
  existing: PlannedWire,
  resolved: ResolvedWire,
  points: readonly Point[],
  labelAt: Point | undefined,
  passUnder?: boolean,
): PlannedWire {
  const { passUnder: _prevUnder, ...rest } = existing
  const base: PlannedWire = {
    ...rest,
    points,
    d: roundedPath(points),
    ...(passUnder ? { passUnder: true } : {}),
    ...rerouted_mid_fields(resolved, points),
  }
  return resolved.label && labelAt ? { ...base, labelAt } : base
}

function resolve_reroute_parts(
  resolved: ResolvedWire,
  input: SolvePlanWiresInput,
):
  | {
      readonly fromPart: PlannedPart
      readonly toPart: PlannedPart
      readonly defaultEnds: ResolvedWireEnds
    }
  | undefined {
  const fromPart = input.partMap.get(resolved.from.nodeId)
  const toPart = input.partMap.get(resolved.to.nodeId)
  const defaultEnds = input.wireEnds.get(resolved.id)
  if (!fromPart || !toPart || !defaultEnds) return undefined
  return { fromPart, toPart, defaultEnds }
}

function try_reroute_smooth(
  resolved: ResolvedWire,
  existing: PlannedWire,
  peers: _WirePeerGeometry,
  env: _AuditEnv,
  input: SolvePlanWiresInput,
): PlannedWire | undefined {
  const ends = resolve_reroute_parts(resolved, input)
  if (!ends) return undefined
  const { obstacles, nonEndpointParts, nonAncGroups } =
    build_wire_obstacle_sets(resolved.from.nodeId, resolved.to.nodeId, env)
  const chosen = selectBestSmoothCurve({
    wire: resolved,
    fromPart: ends.fromPart,
    toPart: ends.toPart,
    defaultEnds: ends.defaultEnds,
    obstacles,
    nonEndpointParts,
    partRects: env.partRects,
    nonAncGroups,
    allGroups: env.allGroupRects,
    chromeObstacles: env.chromeObstacles,
    labelObstacles: env.labelObstacles,
    placedSegments: peers.otherSegments,
    placedPills: peers.otherPills,
    sideUsage: peers.sideUsage,
    usedSegments: peers.usedSegments,
    parallelSlot: 0,
    canonicalForward: resolved.from.nodeId <= resolved.to.nodeId,
  })
  const base: PlannedWire = {
    ...existing,
    points: chosen.points,
    d: chosen.d,
    ...rerouted_mid_fields(resolved, chosen.points),
  }
  return resolved.label && chosen.labelAt
    ? { ...base, labelAt: chosen.labelAt }
    : base
}

function try_reroute_slot(
  resolved: ResolvedWire,
  existing: PlannedWire,
  slot: number,
  peers: _WirePeerGeometry,
  env: _AuditEnv,
  input: SolvePlanWiresInput,
): PlannedWire | undefined {
  if (existing.curve === 'smooth') {
    return try_reroute_smooth(resolved, existing, peers, env, input)
  }
  const ends = resolve_reroute_parts(resolved, input)
  if (!ends) return undefined
  const { obstacles, nonEndpointParts, nonAncGroups } =
    build_wire_obstacle_sets(resolved.from.nodeId, resolved.to.nodeId, env)
  const chosen = selectBestMultiSideRoute({
    wire: resolved,
    fromPart: ends.fromPart,
    toPart: ends.toPart,
    defaultEnds: ends.defaultEnds,
    obstacles,
    nonEndpointParts,
    partRects: env.partRects,
    nonAncGroups,
    allGroups: env.allGroupRects,
    chromeObstacles: env.chromeObstacles,
    groupLabelObstacles: env.labelObstacles,
    placedSegments: peers.otherSegments,
    placedPills: peers.otherPills,
    sideUsage: peers.sideUsage,
    usedSegments: peers.usedSegments,
    parallelSlot: slot,
    pickLabel: (pts) =>
      input.pickLabel(resolved, pts, peers.otherPills, peers.otherSegments),
  })
  const labelAt =
    chosen.labelAt ??
    input.pickLabel(
      resolved,
      chosen.points,
      peers.otherPills,
      peers.otherSegments,
    )
  return with_rerouted_label(
    existing,
    resolved,
    chosen.points,
    labelAt,
    chosen.passUnder,
  )
}

function candidate_slots(audit: WireCollisionAudit): readonly number[] {
  return audit.collinearHits > 0 ? [0, 1, -1] : [0]
}

interface _BestCandidate {
  wire: PlannedWire
  severity: number
}

function evaluate_slot_candidate(
  resolved: ResolvedWire,
  existing: PlannedWire,
  slot: number,
  wireIndex: number,
  wires: PlannedWire[],
  peers: _WirePeerGeometry,
  env: _AuditEnv,
  input: SolvePlanWiresInput,
  best: _BestCandidate,
): void {
  const next = try_reroute_slot(resolved, existing, slot, peers, env, input)
  if (!next) return
  wires[wireIndex] = next
  const nextAudit = audit_single_wire(next, wireIndex, wires, env)
  if (nextAudit.severity < best.severity) {
    best.severity = nextAudit.severity
    best.wire = next
  }
}

const TRUNK_NUDGE_OFFSETS: readonly number[] = [
  8, -8, 16, -16, 24, -24, 32, -32,
]

function is_vert_mid_quad(points: readonly Point[]): boolean {
  if (points.length !== 4) return false
  const [p0, p1, p2, p3] = points as readonly [Point, Point, Point, Point]
  return (
    Math.abs(p0[1] - p1[1]) <= 0.5 &&
    Math.abs(p1[0] - p2[0]) <= 0.5 &&
    Math.abs(p2[1] - p3[1]) <= 0.5
  )
}

function is_horiz_mid_quad(points: readonly Point[]): boolean {
  if (points.length !== 4) return false
  const [p0, p1, p2, p3] = points as readonly [Point, Point, Point, Point]
  return (
    Math.abs(p0[0] - p1[0]) <= 0.5 &&
    Math.abs(p1[1] - p2[1]) <= 0.5 &&
    Math.abs(p2[0] - p3[0]) <= 0.5
  )
}

function shift_vert_mid_quad(
  points: readonly Point[],
  offset: number,
): Point[] | undefined {
  const [p0, p1, p2, p3] = points as readonly [Point, Point, Point, Point]
  const nx = p1[0] + offset
  const lo = Math.min(p0[0], p3[0]) + 8
  const hi = Math.max(p0[0], p3[0]) - 8
  return nx >= lo && nx <= hi
    ? [p0, [nx, p1[1]], [nx, p2[1]], p3]
    : undefined
}

function shift_horiz_mid_quad(
  points: readonly Point[],
  offset: number,
): Point[] | undefined {
  const [p0, p1, p2, p3] = points as readonly [Point, Point, Point, Point]
  const ny = p1[1] + offset
  const lo = Math.min(p0[1], p3[1]) + 8
  const hi = Math.max(p0[1], p3[1]) - 8
  return ny >= lo && ny <= hi
    ? [p0, [p1[0], ny], [p2[0], ny], p3]
    : undefined
}

function shifted_quad_points(
  points: readonly Point[],
  offset: number,
): Point[] | undefined {
  if (is_vert_mid_quad(points)) return shift_vert_mid_quad(points, offset)
  if (is_horiz_mid_quad(points)) return shift_horiz_mid_quad(points, offset)
  return undefined
}

function try_nudge_trunk(
  resolved: ResolvedWire,
  existing: PlannedWire,
  wireIndex: number,
  wires: PlannedWire[],
  peers: _WirePeerGeometry,
  env: _AuditEnv,
  input: SolvePlanWiresInput,
  best: _BestCandidate,
): void {
  for (const offset of TRUNK_NUDGE_OFFSETS) {
    const pts = shifted_quad_points(existing.points, offset)
    if (!pts) continue
    const labelAt = input.pickLabel(
      resolved,
      pts,
      peers.otherPills,
      peers.otherSegments,
    )
    const next = with_rerouted_label(
      existing,
      resolved,
      pts,
      labelAt,
      existing.passUnder,
    )
    wires[wireIndex] = next
    const nextAudit = audit_single_wire(next, wireIndex, wires, env)
    if (nextAudit.severity < best.severity) {
      best.severity = nextAudit.severity
      best.wire = next
    }
  }
}

function try_full_reroute_slots(
  resolved: ResolvedWire,
  existing: PlannedWire,
  audit: WireCollisionAudit,
  wires: PlannedWire[],
  peers: _WirePeerGeometry,
  env: _AuditEnv,
  input: SolvePlanWiresInput,
  best: _BestCandidate,
): void {
  for (const slot of candidate_slots(audit)) {
    evaluate_slot_candidate(
      resolved,
      existing,
      slot,
      audit.wireIndex,
      wires,
      peers,
      env,
      input,
      best,
    )
  }
}

function search_better_route(
  resolved: ResolvedWire,
  existing: PlannedWire,
  audit: WireCollisionAudit,
  wires: PlannedWire[],
  peers: _WirePeerGeometry,
  env: _AuditEnv,
  input: SolvePlanWiresInput,
): PlannedWire {
  const best: _BestCandidate = { wire: existing, severity: audit.severity }
  if (audit.collinearHits > 0) {
    try_nudge_trunk(
      resolved,
      existing,
      audit.wireIndex,
      wires,
      peers,
      env,
      input,
      best,
    )
  }
  if (best.severity > 0) {
    try_full_reroute_slots(
      resolved,
      existing,
      audit,
      wires,
      peers,
      env,
      input,
      best,
    )
  }
  return best.wire
}

function reroute_if_improved(
  audit: WireCollisionAudit,
  wires: PlannedWire[],
  env: _AuditEnv,
  input: SolvePlanWiresInput,
): boolean {
  const existing = wires[audit.wireIndex]
  const resolved = existing
    ? input.resolvedById.get(existing.id)
    : undefined
  if (!existing || !can_reroute_wire(resolved, existing)) return false
  const peers = collect_peer_geometry(wires, audit.wireIndex)
  const best = search_better_route(
    resolved,
    existing,
    audit,
    wires,
    peers,
    env,
    input,
  )
  wires[audit.wireIndex] = best
  return best !== existing
}

function realign_single_smooth_pill(
  wire: PlannedWire,
  index: number,
  wires: PlannedWire[],
  env: _AuditEnv,
): void {
  if (wire.curve !== 'smooth' || !wire.label || wire.under) return
  const peers = collect_peer_geometry(wires, index)
  const nextAt = pickSmoothLabelPoint(
    wire.points,
    wire.label,
    env.partRects,
    env.labelObstacles,
    peers.otherPills,
    peers.otherSegments,
  )
  if (nextAt) wires[index] = { ...wire, labelAt: nextAt }
}

function realign_smooth_pills(wires: PlannedWire[], env: _AuditEnv): void {
  for (let i = 0; i < wires.length; i += 1) {
    const wire = wires[i]
    if (wire) realign_single_smooth_pill(wire, i, wires, env)
  }
}

function run_single_refinement_pass(
  wires: PlannedWire[],
  env: _AuditEnv,
  input: SolvePlanWiresInput,
): boolean {
  const report = auditSceneCollisions(
    wires,
    input.parts,
    input.groups,
    input.ancestors,
    input.portLabels !== undefined
      ? { portLabels: input.portLabels }
      : undefined,
  )
  if (report.collidingWires.length === 0) return false
  let improved = false
  for (const item of report.collidingWires) {
    if (reroute_if_improved(item, wires, env, input)) improved = true
  }
  return improved
}

/**
 * Runs multi-pass global collision resolution + corridor label alignment on
 * orthogonal and smooth plan wires. Exits in O(W) when Pass 1 is already
 * clean, and otherwise iteratively rips up & reroutes colliding wires (up
 * to 3 refinement passes) with strict monotonic severity improvement.
 */
export function solvePlanWireCollisions(
  input: SolvePlanWiresInput,
): PlannedWire[] {
  const partRects = input.parts.map((p) => p.rect)
  const env = build_audit_env(
    input.parts,
    input.groups,
    input.ancestors,
    input.portLabels,
  )
  const extraCorridorObs = [
    ...collect_node_badges(input.parts),
    ...env.portLabelObstacles,
    ...input.parts.flatMap(axisLabelObstacles),
  ]
  let current = alignCorridorLabels(
    input.wires,
    partRects,
    input.groups,
    extraCorridorObs,
  )
  realign_smooth_pills(current, env)
  for (let pass = 0; pass < MAX_REFINEMENT_PASSES; pass += 1) {
    const improved = run_single_refinement_pass(current, env, input)
    if (!improved) break
    current = alignCorridorLabels(
      current,
      partRects,
      input.groups,
      extraCorridorObs,
    )
    realign_smooth_pills(current, env)
  }
  return current
}
