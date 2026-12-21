/**
 * Orthogonal obstacle-aware wire router, port allocator, isometric risers,
 * and semantic attachment planners for Blueprint.
 */

import { routeAStar, segmentKey } from './astar'
import {
  partScreenRect,
  planDim,
  planMark,
  planNote,
  planNotes,
  resolveAttachmentPoint,
} from './attachments'
import { buildSelfLoop, buildSmoothCurve } from './curves'
import {
  CORNER,
  COS,
  GROUP_BORDER_BAND_PX,
  ISO_STORE_LIFT,
  MARGIN,
  SIN,
  SLAB_DROP,
  UNIT,
  badgeWidthPx,
  collectChromeObstacles,
  distance,
  estimateTextWidthPx,
  facing,
  formatPoint,
  groupBadgeRect,
  groupHeaderRect,
  groupLabelObstacles,
  inflateRect,
  isoPlaneTransform,
  isoPoint,
  isoScreenRect,
  lerp,
  nearestOnRect,
  nodeBadgeRect,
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
  wirePillWidthPx,
} from './geom'
import {
  computePorts,
  computeStraightOverlapAlong,
  recordFieldAlong,
} from './ports'
import { pickLabelPoint, planRiser, planWires, routeWire } from './router'
import { auditSceneCollisions } from './solver'

export const ROUTE_ENGINE_VERSION = 1 as const

export {
  CORNER,
  COS,
  GROUP_BORDER_BAND_PX,
  ISO_STORE_LIFT,
  MARGIN,
  SIN,
  SLAB_DROP,
  UNIT,
  auditSceneCollisions,
  badgeWidthPx,
  buildSelfLoop,
  buildSmoothCurve,
  collectChromeObstacles,
  computePorts,
  computeStraightOverlapAlong,
  distance,
  estimateTextWidthPx,
  facing,
  formatPoint,
  groupBadgeRect,
  groupHeaderRect,
  groupLabelObstacles,
  inflateRect,
  isoPlaneTransform,
  isoPoint,
  isoScreenRect,
  lerp,
  nearestOnRect,
  nodeBadgeRect,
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
  wirePillWidthPx,
}

export type { AStarRouteInput } from './astar'
export type { AttachmentContext } from './attachments'
export type { SmoothCurveResult } from './curves'
export type {
  EndpointPosition,
  PortLayoutResult,
  ResolvedWireEnds,
} from './ports'
export type {
  PlanWiresContext,
  RouteWireInput,
  SequenceWireRoute,
} from './router'
export type { SceneCollisionReport, WireCollisionAudit } from './solver'
export { resolveAttachmentPoint }
