/**
 * Shared-trunk (bus/tree) routing planner for homogeneous 1-to-N fan-out
 * and N-to-1 fan-in wire groups so branches share a single centered stem
 * and orthogonal spine instead of fanning into staggered staircases.
 */

import type { PlannedPart, Point, Rect, ResolvedWire, Side } from '#src/ir'

import {
  PART_BORDER_CLEARANCE,
  groupEnclosesEndpoint,
  inflateRect,
  segmentIntersectsRect,
  segmentNearRectBorder,
  segmentRidesPartBorder,
  segmentRidesRectBorder,
  sidePoint,
  simplifyPolyline,
} from './geom'
import type { ResolvedWireEnds } from './ports'

const GROUP_BORDER_CLEARANCE = 6
const ALL_GROUP_BORDER_CLEARANCE = 14
const CHROME_SEGMENT_PAD = 4
const MIN_BOX_CLEARANCE = 10
const LABELED_HUB_STUB_PX = 20
const MIN_OUTSIDE_GROUP_GAP = 28

const OPPOSITE_SIDE: Record<Side, Side> = {
  e: 'w',
  w: 'e',
  n: 's',
  s: 'n',
}

/**
 * Precomputed shared-trunk orthogonal route for one wire in a 1-to-N
 * fan-out or N-to-1 fan-in bus/tree group.
 */
export interface SharedTrunkPlan {
  readonly wireId: string
  readonly role: 'from' | 'to'
  readonly startSide: Side
  readonly endSide: Side
  readonly points: readonly Point[]
}

/**
 * Inputs for {@link computeSharedTrunks}.
 */
export interface SharedTrunkInput {
  readonly wires: readonly ResolvedWire[]
  readonly wireEnds: ReadonlyMap<string, ResolvedWireEnds>
  readonly partMap: ReadonlyMap<string, PlannedPart>
  readonly parts: readonly PlannedPart[]
  readonly groups: readonly PlannedPart[]
  readonly ancestors: ReadonlyMap<string, ReadonlySet<string>>
  readonly chromeObstacles: readonly Rect[]
}

interface _TrunkMember {
  readonly wire: ResolvedWire
  readonly ends: ResolvedWireEnds
  readonly hubPart: PlannedPart
  readonly peerPart: PlannedPart
  readonly role: 'from' | 'to'
  readonly hubSide: Side
  readonly peerSide: Side
}

interface _CorridorBounds {
  readonly hubEdge: number
  readonly nearPeerEdge: number
  readonly dir: 1 | -1
  readonly safeFar: number
  readonly horiz: boolean
}

function pair_key(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

function count_unordered_pairs(
  wires: readonly ResolvedWire[],
): Map<string, number> {
  const counts = new Map<string, number>()
  for (const w of wires) {
    if (w.from.nodeId === w.to.nodeId) continue
    const key = pair_key(w.from.nodeId, w.to.nodeId)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

function face_key(partId: string, side: Side): string {
  return `${partId}:${side}`
}

function add_face_role(
  map: Map<string, Set<'from' | 'to'>>,
  partId: string,
  side: Side,
  role: 'from' | 'to',
): void {
  const key = face_key(partId, side)
  const set = map.get(key) ?? new Set<'from' | 'to'>()
  set.add(role)
  map.set(key, set)
}

function collect_face_roles(
  wires: readonly ResolvedWire[],
  wireEnds: ReadonlyMap<string, ResolvedWireEnds>,
): Map<string, Set<'from' | 'to'>> {
  const roles = new Map<string, Set<'from' | 'to'>>()
  for (const w of wires) {
    const ends = wireEnds.get(w.id)
    if (!ends) continue
    add_face_role(roles, w.from.nodeId, ends.from.side, 'from')
    add_face_role(roles, w.to.nodeId, ends.to.side, 'to')
  }
  return roles
}

function is_simple_ortho_wire(wire: ResolvedWire): boolean {
  if (wire.from.nodeId === wire.to.nodeId) return false
  return wire.curve !== 'smooth' && !wire.via?.length
}

function is_eligible_wire_base(
  wire: ResolvedWire,
  pairCounts: ReadonlyMap<string, number>,
): boolean {
  if (!is_simple_ortho_wire(wire)) return false
  const count = pairCounts.get(pair_key(wire.from.nodeId, wire.to.nodeId))
  return count === 1
}

function is_free_end_ref(wire: ResolvedWire, role: 'from' | 'to'): boolean {
  const ref = role === 'from' ? wire.from : wire.to
  return ref.portId === undefined && ref.along === undefined
}

function peer_in_forward_half(
  hubRect: Rect,
  peerRect: Rect,
  hubSide: Side,
): boolean {
  if (hubSide === 'e') return peerRect.x > hubRect.x + hubRect.w
  if (hubSide === 'w') return peerRect.x + peerRect.w < hubRect.x
  if (hubSide === 's') return peerRect.y > hubRect.y + hubRect.h
  return peerRect.y + peerRect.h < hubRect.y
}

function role_ids_and_sides(
  wire: ResolvedWire,
  ends: ResolvedWireEnds,
  role: 'from' | 'to',
): {
  readonly hubId: string
  readonly peerId: string
  readonly hubSide: Side
  readonly peerSide: Side
} {
  return role === 'from'
    ? {
        hubId: wire.from.nodeId,
        peerId: wire.to.nodeId,
        hubSide: ends.from.side,
        peerSide: ends.to.side,
      }
    : {
        hubId: wire.to.nodeId,
        peerId: wire.from.nodeId,
        hubSide: ends.to.side,
        peerSide: ends.from.side,
      }
}

function resolve_member_parts(
  hubId: string,
  peerId: string,
  hubSide: Side,
  peerSide: Side,
  partMap: ReadonlyMap<string, PlannedPart>,
):
  | { readonly hubPart: PlannedPart; readonly peerPart: PlannedPart }
  | undefined {
  if (OPPOSITE_SIDE[hubSide] !== peerSide) return undefined
  const hubPart = partMap.get(hubId)
  const peerPart = partMap.get(peerId)
  if (!hubPart || !peerPart) return undefined
  return peer_in_forward_half(hubPart.rect, peerPart.rect, hubSide)
    ? { hubPart, peerPart }
    : undefined
}

function build_member(
  wire: ResolvedWire,
  role: 'from' | 'to',
  input: SharedTrunkInput,
): _TrunkMember | undefined {
  const ends = input.wireEnds.get(wire.id)
  if (!ends || !is_free_end_ref(wire, role)) return undefined
  const { hubId, peerId, hubSide, peerSide } = role_ids_and_sides(
    wire,
    ends,
    role,
  )
  const parts = resolve_member_parts(
    hubId,
    peerId,
    hubSide,
    peerSide,
    input.partMap,
  )
  if (!parts) return undefined
  return { wire, ends, ...parts, role, hubSide, peerSide }
}

function push_member(
  groups: Map<string, _TrunkMember[]>,
  member: _TrunkMember | undefined,
): void {
  if (!member) return
  const key = `${member.hubPart.scopedId}:${member.hubSide}:${member.role}`
  const list = groups.get(key) ?? []
  list.push(member)
  groups.set(key, list)
}

function collect_candidate_groups(
  input: SharedTrunkInput,
  pairCounts: ReadonlyMap<string, number>,
): Map<string, _TrunkMember[]> {
  const groups = new Map<string, _TrunkMember[]>()
  for (const wire of input.wires) {
    if (!is_eligible_wire_base(wire, pairCounts)) continue
    push_member(groups, build_member(wire, 'from', input))
    push_member(groups, build_member(wire, 'to', input))
  }
  return groups
}

function color_signature(wire: ResolvedWire): string {
  return `${wire.color ?? ''}|${wire.accent ? '1' : '0'}`
}

function group_colors_compatible(
  members: readonly _TrunkMember[],
): boolean {
  const [first] = members
  if (!first) return false
  const sig = color_signature(first.wire)
  return members.every((m) => color_signature(m.wire) === sig)
}

function is_straight_pair(ends: ResolvedWireEnds): boolean {
  const dx = Math.abs(ends.from.at[0] - ends.to.at[0])
  const dy = Math.abs(ends.from.at[1] - ends.to.at[1])
  return dx < 0.5 || dy < 0.5
}

function all_already_straight(members: readonly _TrunkMember[]): boolean {
  return members.every((m) => is_straight_pair(m.ends))
}

function has_declared_port_at_center(
  part: PlannedPart,
  side: Side,
): boolean {
  return part.ports.some(
    (p) => p.side === side && Math.abs(p.along - 0.5) < 0.16,
  )
}

function hub_role_unmixed(
  first: _TrunkMember,
  faceRoles: ReadonlyMap<string, Set<'from' | 'to'>>,
): boolean {
  const roles = faceRoles.get(
    face_key(first.hubPart.scopedId, first.hubSide),
  )
  return roles?.size === 1
}

function hub_anchor_available(
  first: _TrunkMember,
  faceRoles: ReadonlyMap<string, Set<'from' | 'to'>>,
): boolean {
  return (
    hub_role_unmixed(first, faceRoles) &&
    !has_declared_port_at_center(first.hubPart, first.hubSide)
  )
}

function hub_face_valid(
  members: readonly _TrunkMember[],
  faceRoles: ReadonlyMap<string, Set<'from' | 'to'>>,
): boolean {
  const [first] = members
  if (!first || members.length < 2) return false
  if (!hub_anchor_available(first, faceRoles)) return false
  return group_colors_compatible(members) && !all_already_straight(members)
}

function hub_edge_coord(rect: Rect, side: Side): number {
  if (side === 'e') return rect.x + rect.w
  if (side === 'w') return rect.x
  if (side === 's') return rect.y + rect.h
  return rect.y
}

function peer_facing_edge(rect: Rect, hubSide: Side): number {
  if (hubSide === 'e') return rect.x
  if (hubSide === 'w') return rect.x + rect.w
  if (hubSide === 's') return rect.y
  return rect.y + rect.h
}

function nearest_peer_edge(
  members: readonly _TrunkMember[],
  hubSide: Side,
): number {
  const edges = members.map((m) =>
    peer_facing_edge(m.peerPart.rect, hubSide),
  )
  return hubSide === 'e' || hubSide === 's'
    ? Math.min(...edges)
    : Math.max(...edges)
}

function border_edges_for_axis(
  rect: Rect,
  horiz: boolean,
): readonly [number, number] {
  return horiz ? [rect.x, rect.x + rect.w] : [rect.y, rect.y + rect.h]
}

function is_between(coord: number, a: number, b: number): boolean {
  return coord > Math.min(a, b) + 1 && coord < Math.max(a, b) - 1
}

function tighter_far_edge(
  edge: number,
  far: number,
  hubEdge: number,
  dir: 1 | -1,
): number {
  const gapFromHub = (edge - hubEdge) * dir
  if (gapFromHub < MIN_OUTSIDE_GROUP_GAP) return far
  const closer = dir === 1 ? edge < far : edge > far
  return closer ? edge : far
}

function clamp_far_for_single_group(
  far: number,
  group: PlannedPart,
  hubEdge: number,
  nearPeerEdge: number,
  dir: 1 | -1,
  horiz: boolean,
): number {
  let next = far
  for (const edge of border_edges_for_axis(group.rect, horiz)) {
    if (is_between(edge, hubEdge, nearPeerEdge)) {
      next = tighter_far_edge(edge, next, hubEdge, dir)
    }
  }
  return next
}

function clamp_far_for_group_borders(
  hubEdge: number,
  nearPeerEdge: number,
  dir: 1 | -1,
  horiz: boolean,
  groups: readonly PlannedPart[],
  hubPart: PlannedPart,
): number {
  let far = nearPeerEdge
  for (const g of groups) {
    if (g.scopedId === hubPart.scopedId) continue
    far = clamp_far_for_single_group(
      far,
      g,
      hubEdge,
      nearPeerEdge,
      dir,
      horiz,
    )
  }
  return far
}

function side_direction(side: Side): 1 | -1 {
  return side === 'e' || side === 's' ? 1 : -1
}

function compute_corridor(
  members: readonly _TrunkMember[],
  groups: readonly PlannedPart[],
): _CorridorBounds | undefined {
  const [first] = members
  if (!first) return undefined
  const { hubSide, hubPart } = first
  const horiz = hubSide === 'e' || hubSide === 'w'
  const dir = side_direction(hubSide)
  const hubEdge = hub_edge_coord(hubPart.rect, hubSide)
  const nearPeerEdge = nearest_peer_edge(members, hubSide)
  if ((nearPeerEdge - hubEdge) * dir < MIN_BOX_CLEARANCE * 2) {
    return undefined
  }
  const safeFar = clamp_far_for_group_borders(
    hubEdge,
    nearPeerEdge,
    dir,
    horiz,
    groups,
    hubPart,
  )
  return { hubEdge, nearPeerEdge, dir, safeFar, horiz }
}

function dedupe_candidates(coords: readonly number[]): number[] {
  const out: number[] = []
  for (const c of coords) {
    if (!out.some((prev) => Math.abs(prev - c) < 1)) out.push(c)
  }
  return out
}

function candidate_trunk_coords(
  corridor: _CorridorBounds,
  hasLabels: boolean,
): number[] {
  const { hubEdge, nearPeerEdge, safeFar, dir } = corridor
  const mid = (hubEdge + safeFar) / 2
  const nearHub = hubEdge + dir * LABELED_HUB_STUB_PX
  const raw = hasLabels
    ? [nearHub, hubEdge + dir * 28, mid, safeFar - dir * 16]
    : [mid, mid - dir * 10, mid + dir * 10, nearHub, safeFar - dir * 16]
  const lo = Math.min(hubEdge, nearPeerEdge) + MIN_BOX_CLEARANCE
  const hi = Math.max(hubEdge, nearPeerEdge) - MIN_BOX_CLEARANCE
  return dedupe_candidates(raw.filter((c) => c >= lo && c <= hi))
}

function peer_point_for_member(member: _TrunkMember): Point {
  const end = member.role === 'from' ? member.ends.to : member.ends.from
  return end.at
}

function build_horiz_trunk(
  start: Point,
  end: Point,
  trunkX: number,
): Point[] {
  if (Math.abs(start[1] - end[1]) < 0.5) return [start, end]
  return simplifyPolyline([
    start,
    [trunkX, start[1]],
    [trunkX, end[1]],
    end,
  ])
}

function build_vert_trunk(
  start: Point,
  end: Point,
  trunkY: number,
): Point[] {
  if (Math.abs(start[0] - end[0]) < 0.5) return [start, end]
  return simplifyPolyline([
    start,
    [start[0], trunkY],
    [end[0], trunkY],
    end,
  ])
}

function build_trunk_polyline(
  member: _TrunkMember,
  anchor: Point,
  trunkCoord: number,
  horiz: boolean,
): Point[] {
  const peerPt = peer_point_for_member(member)
  const start = member.role === 'from' ? anchor : peerPt
  const end = member.role === 'from' ? peerPt : anchor
  return horiz
    ? build_horiz_trunk(start, end, trunkCoord)
    : build_vert_trunk(start, end, trunkCoord)
}

function is_ancestor_of(
  nodeId: string,
  groupId: string,
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  return ancestors.get(nodeId)?.has(groupId) ?? false
}

function is_excluded_group(
  groupId: string,
  fromId: string,
  toId: string,
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  if (groupId === fromId || groupId === toId) return true
  return (
    is_ancestor_of(fromId, groupId, ancestors) ||
    is_ancestor_of(toId, groupId, ancestors)
  )
}

function collect_part_obstacles(
  parts: readonly PlannedPart[],
  fromId: string,
  toId: string,
): Rect[] {
  const out: Rect[] = []
  for (const part of parts) {
    if (part.scopedId !== fromId && part.scopedId !== toId) {
      out.push(part.rect)
    }
  }
  return out
}

function is_blocking_group(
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

function collect_non_ancestor_groups(
  groups: readonly PlannedPart[],
  fromId: string,
  toId: string,
  partMap: ReadonlyMap<string, PlannedPart>,
  ancestors: ReadonlyMap<string, ReadonlySet<string>>,
): Rect[] {
  const fromRect = partMap.get(fromId)?.rect
  const toRect = partMap.get(toId)?.rect
  const out: Rect[] = []
  for (const g of groups) {
    if (is_blocking_group(g, fromId, toId, fromRect, toRect, ancestors)) {
      out.push(g.rect)
    }
  }
  return out
}

function wire_obstacles(
  wire: ResolvedWire,
  input: SharedTrunkInput,
): {
  readonly obstacles: Rect[]
  readonly nonEndpointParts: Rect[]
  readonly nonAncGroups: Rect[]
} {
  const fromId = wire.from.nodeId
  const toId = wire.to.nodeId
  const nonEndpointParts = collect_part_obstacles(input.parts, fromId, toId)
  const nonAncGroups = collect_non_ancestor_groups(
    input.groups,
    fromId,
    toId,
    input.partMap,
    input.ancestors,
  )
  const obstacles = [...nonEndpointParts, ...nonAncGroups]
  return { obstacles, nonEndpointParts, nonAncGroups }
}

function segment_hits_chrome_or_parts(
  a: Point,
  b: Point,
  obstacles: readonly Rect[],
  chrome: readonly Rect[],
): boolean {
  if (obstacles.some((r) => segmentIntersectsRect(a, b, r, 0.5))) {
    return true
  }
  return chrome.some((r) =>
    segmentIntersectsRect(a, b, inflateRect(r, CHROME_SEGMENT_PAD), 0.5),
  )
}

function segment_is_clear(
  a: Point,
  b: Point,
  obstacles: readonly Rect[],
  nonEndpointParts: readonly Rect[],
  nonAncGroups: readonly Rect[],
  allGroups: readonly Rect[],
  chrome: readonly Rect[],
): boolean {
  if (segment_hits_chrome_or_parts(a, b, obstacles, chrome)) return false
  if (
    nonEndpointParts.some((r) =>
      segmentRidesPartBorder(a, b, r, PART_BORDER_CLEARANCE),
    )
  ) {
    return false
  }
  if (
    nonAncGroups.some((r) =>
      segmentNearRectBorder(a, b, r, GROUP_BORDER_CLEARANCE),
    )
  ) {
    return false
  }
  return !allGroups.some((r) =>
    segmentRidesRectBorder(a, b, r, ALL_GROUP_BORDER_CLEARANCE),
  )
}

function polyline_is_clear(
  points: readonly Point[],
  wire: ResolvedWire,
  allGroups: readonly Rect[],
  input: SharedTrunkInput,
): boolean {
  const { obstacles, nonEndpointParts, nonAncGroups } = wire_obstacles(
    wire,
    input,
  )
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (
      a &&
      b &&
      !segment_is_clear(
        a,
        b,
        obstacles,
        nonEndpointParts,
        nonAncGroups,
        allGroups,
        input.chromeObstacles,
      )
    ) {
      return false
    }
  }
  return true
}

function ranges_overlap_strict(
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

function vertical_collinear(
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
    ranges_overlap_strict(a1[1], a2[1], b1[1], b2[1])
  )
}

function horizontal_collinear(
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
    ranges_overlap_strict(a1[0], a2[0], b1[0], b2[0])
  )
}

function segs_collinear_overlap(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point,
): boolean {
  return (
    vertical_collinear(a1, a2, b1, b2) ||
    horizontal_collinear(a1, a2, b1, b2)
  )
}

function seg_hits_prior(
  a: Point | undefined,
  b: Point | undefined,
  priorSegments: readonly (readonly [Point, Point])[],
): boolean {
  if (!a || !b) return false
  return priorSegments.some(([p1, p2]) =>
    segs_collinear_overlap(a, b, p1, p2),
  )
}

function polyline_hits_prior_trunks(
  points: readonly Point[],
  priorSegments: readonly (readonly [Point, Point])[],
): boolean {
  for (let i = 0; i < points.length - 1; i += 1) {
    if (seg_hits_prior(points[i], points[i + 1], priorSegments)) return true
  }
  return false
}

function try_build_group_plans(
  members: readonly _TrunkMember[],
  anchor: Point,
  trunkCoord: number,
  horiz: boolean,
  allGroups: readonly Rect[],
  priorSegments: readonly (readonly [Point, Point])[],
  input: SharedTrunkInput,
): SharedTrunkPlan[] | undefined {
  const plans: SharedTrunkPlan[] = []
  for (const m of members) {
    const points = build_trunk_polyline(m, anchor, trunkCoord, horiz)
    if (
      !polyline_is_clear(points, m.wire, allGroups, input) ||
      polyline_hits_prior_trunks(points, priorSegments)
    ) {
      return undefined
    }
    plans.push({
      wireId: m.wire.id,
      role: m.role,
      startSide: m.ends.from.side,
      endSide: m.ends.to.side,
      points,
    })
  }
  return plans
}

function rect_band(rect: Rect, horiz: boolean): readonly [number, number] {
  return horiz ? [rect.y, rect.y + rect.h] : [rect.x, rect.x + rect.w]
}

function bands_overlap(
  a: readonly [number, number],
  b: readonly [number, number],
): boolean {
  return Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > 2
}

function matches_swap_bands(
  fBand: readonly [number, number],
  tBand: readonly [number, number],
  hubBand: readonly [number, number],
  peerBand: readonly [number, number],
): boolean {
  const direct =
    bands_overlap(fBand, hubBand) && bands_overlap(tBand, peerBand)
  const flipped =
    bands_overlap(fBand, peerBand) && bands_overlap(tBand, hubBand)
  return direct || flipped
}

function wire_crosses_corridor(
  fromRect: Rect,
  toRect: Rect,
  corridor: _CorridorBounds,
): boolean {
  const fC = rect_band(fromRect, !corridor.horiz)
  const tC = rect_band(toRect, !corridor.horiz)
  const wireMin = Math.min(fC[0], tC[0])
  const wireMax = Math.max(fC[1], tC[1])
  const corrMin = Math.min(corridor.hubEdge, corridor.nearPeerEdge)
  const corrMax = Math.max(corridor.hubEdge, corridor.nearPeerEdge)
  return Math.min(wireMax, corrMax) - Math.max(wireMin, corrMin) > 2
}

function wire_swaps_with_member(
  other: ResolvedWire,
  member: _TrunkMember,
  corridor: _CorridorBounds,
  partMap: ReadonlyMap<string, PlannedPart>,
): boolean {
  const fromPart = partMap.get(other.from.nodeId)
  const toPart = partMap.get(other.to.nodeId)
  if (!fromPart || !toPart) return false
  if (!wire_crosses_corridor(fromPart.rect, toPart.rect, corridor)) {
    return false
  }
  const hubBand = rect_band(member.hubPart.rect, corridor.horiz)
  const peerBand = rect_band(member.peerPart.rect, corridor.horiz)
  if (bands_overlap(hubBand, peerBand)) return false
  return matches_swap_bands(
    rect_band(fromPart.rect, corridor.horiz),
    rect_band(toPart.rect, corridor.horiz),
    hubBand,
    peerBand,
  )
}

function group_has_row_swap(
  members: readonly _TrunkMember[],
  corridor: _CorridorBounds,
  input: SharedTrunkInput,
): boolean {
  const memberIds = new Set(members.map((m) => m.wire.id))
  return input.wires.some(
    (other) =>
      !memberIds.has(other.id) &&
      members.some((m) =>
        wire_swaps_with_member(other, m, corridor, input.partMap),
      ),
  )
}

function pick_clean_group_plans(
  members: readonly _TrunkMember[],
  corridor: _CorridorBounds,
  anchor: Point,
  allGroups: readonly Rect[],
  priorSegments: readonly (readonly [Point, Point])[],
  input: SharedTrunkInput,
): SharedTrunkPlan[] | undefined {
  const hasLabels = members.some((m) => Boolean(m.wire.label))
  for (const coord of candidate_trunk_coords(corridor, hasLabels)) {
    const plans = try_build_group_plans(
      members,
      anchor,
      coord,
      corridor.horiz,
      allGroups,
      priorSegments,
      input,
    )
    if (plans) return plans
  }
  return undefined
}

function solve_group_trunk(
  members: readonly _TrunkMember[],
  allGroups: readonly Rect[],
  priorSegments: readonly (readonly [Point, Point])[],
  input: SharedTrunkInput,
): SharedTrunkPlan[] | undefined {
  const [first] = members
  if (!first) return undefined
  const corridor = compute_corridor(members, input.groups)
  if (!corridor || group_has_row_swap(members, corridor, input)) {
    return undefined
  }
  const anchor = sidePoint(first.hubPart.rect, first.hubSide, 0.5)
  return pick_clean_group_plans(
    members,
    corridor,
    anchor,
    allGroups,
    priorSegments,
    input,
  )
}

function record_plan_segments(
  plans: readonly SharedTrunkPlan[],
  priorSegments: (readonly [Point, Point])[],
): void {
  for (const plan of plans) {
    for (let i = 0; i < plan.points.length - 1; i += 1) {
      const a = plan.points[i]
      const b = plan.points[i + 1]
      if (a && b) priorSegments.push([a, b])
    }
  }
}

function assign_group_plans(
  plans: readonly SharedTrunkPlan[] | undefined,
  out: Map<string, SharedTrunkPlan>,
  priorSegments: (readonly [Point, Point])[],
): void {
  if (!plans) return
  if (plans.some((p) => out.has(p.wireId))) return
  for (const plan of plans) out.set(plan.wireId, plan)
  record_plan_segments(plans, priorSegments)
}

/**
 * Computes obstacle-free shared-trunk orthogonal routes for qualifying
 * 1-to-N fan-out and N-to-1 fan-in wire groups.
 */
export function computeSharedTrunks(
  input: SharedTrunkInput,
): Map<string, SharedTrunkPlan> {
  const out = new Map<string, SharedTrunkPlan>()
  const priorSegments: (readonly [Point, Point])[] = []
  const pairCounts = count_unordered_pairs(input.wires)
  const faceRoles = collect_face_roles(input.wires, input.wireEnds)
  const candidates = collect_candidate_groups(input, pairCounts)
  const allGroups = input.groups.map((g) => g.rect)
  const sorted = [...candidates.values()].sort(
    (a, b) => b.length - a.length,
  )
  for (const members of sorted) {
    if (!hub_face_valid(members, faceRoles)) continue
    assign_group_plans(
      solve_group_trunk(members, allGroups, priorSegments, input),
      out,
      priorSegments,
    )
  }
  return out
}
