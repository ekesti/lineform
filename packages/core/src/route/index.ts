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
  planNotes,
  resolveAttachmentPoint,
} from './attachments.ts'
import { buildSelfLoop, buildSmoothCurve } from './curves.ts'
import {
  CORNER,
  COS,
  MARGIN,
  SIN,
  SLAB_DROP,
  UNIT,
  computeIsoCylinderMetrics,
  distance,
  facing,
  formatPoint,
  inflateRect,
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
  segmentNearRectBorder,
  segmentRidesRectBorder,
  segmentsCross,
  sideNormal,
  sidePoint,
  simplifyPolyline,
  toPx,
  wirePillRect,
} from './geom.ts'
import {
  computePorts,
  computeStraightOverlapAlong,
  recordFieldAlong,
} from './ports.ts'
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
  buildSelfLoop,
  buildSmoothCurve,
  computeIsoCylinderMetrics,
  computePorts,
  computeStraightOverlapAlong,
  distance,
  facing,
  formatPoint,
  inflateRect,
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
  planNotes,
  planRiser,
  planWires,
  pointInRect,
  px,
  recordFieldAlong,
  rectCenter,
  rectsOverlap,
  round,
  routeAStar,
  routeWire,
  roundedPath,
  segmentIntersectsRect,
  segmentKey,
  segmentNearRectBorder,
  segmentRidesRectBorder,
  segmentsCross,
  sideNormal,
  sidePoint,
  simplifyPolyline,
  toPx,
  wirePillRect,
}

export type { AStarRouteInput } from './astar.ts'
export type { AttachmentContext } from './attachments.ts'
export type { SmoothCurveResult } from './curves.ts'
export type { IsoCylinderMetrics } from './geom.ts'
export type {
  EndpointPosition,
  PortLayoutResult,
  ResolvedWireEnds,
} from './ports.ts'
export type {
  PlanWiresContext,
  RouteWireInput,
  SequenceWireRoute,
} from './router.ts'
export { resolveAttachmentPoint }
