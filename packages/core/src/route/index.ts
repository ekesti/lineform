/**
 * Orthogonal obstacle-aware wire router, port allocator, isometric risers,
 * and semantic attachment planners for Blueprint.
 */

import { routeAStar, segmentKey } from './astar.ts'
import {
  partScreenRect,
  planDim,
  planMark,
  planNote,
  resolveAttachmentPoint,
} from './attachments.ts'
import {
  CORNER,
  COS,
  MARGIN,
  SIN,
  SLAB_DROP,
  UNIT,
  distance,
  facing,
  formatPoint,
  isoPlaneTransform,
  isoPoint,
  isoScreenRect,
  lerp,
  nearestOnRect,
  optional,
  pointInRect,
  px,
  rectCenter,
  rectsOverlap,
  round,
  roundedPath,
  segmentIntersectsRect,
  sideNormal,
  sidePoint,
  simplifyPolyline,
  toPx,
} from './geom.ts'
import { computePorts } from './ports.ts'
import {
  pickLabelPoint,
  planRiser,
  planWires,
  routeWire,
} from './router.ts'

export const ROUTE_ENGINE_VERSION = 1 as const

export {
  CORNER,
  COS,
  MARGIN,
  SIN,
  SLAB_DROP,
  UNIT,
  computePorts,
  distance,
  facing,
  formatPoint,
  isoPlaneTransform,
  isoPoint,
  isoScreenRect,
  lerp,
  nearestOnRect,
  optional,
  partScreenRect,
  pickLabelPoint,
  planDim,
  planMark,
  planNote,
  planRiser,
  planWires,
  pointInRect,
  px,
  rectCenter,
  rectsOverlap,
  round,
  routeAStar,
  routeWire,
  roundedPath,
  segmentIntersectsRect,
  segmentKey,
  sideNormal,
  sidePoint,
  simplifyPolyline,
  toPx,
}

export type { AStarRouteInput } from './astar.ts'
export type { AttachmentContext } from './attachments.ts'
export type {
  EndpointPosition,
  PortLayoutResult,
  ResolvedWireEnds,
} from './ports.ts'
export type { PlanWiresContext, RouteWireInput } from './router.ts'
export { resolveAttachmentPoint }
