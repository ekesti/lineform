/**
 * Orthogonal obstacle-aware wire router, port allocator, isometric risers,
 * and semantic attachment planners for Lineform.
 */

import { routeAStar, segmentKey } from './astar'
import {
  partScreenRect,
  planDim,
  planDims,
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
  dimLabelRect,
  dimLineBandRect,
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
  markLabelRects,
  nearestOnRect,
  nodeBadgeRect,
  noteContentRect,
  optional,
  plannedNoteRect,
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
  sequenceFrameChromeRects,
  sideNormal,
  sidePoint,
  simplifyPolyline,
  toPx,
  wirePillRect,
  wirePillWidthPx,
} from './geom'
import { collectSceneObstacles } from './obstacles'
import {
  computePorts,
  computeStraightOverlapAlong,
  recordFieldAlong,
} from './ports'
import { pickLabelPoint, planRiser, planWires, routeWire } from './router'
import { solveSceneAttachments } from './scene-audit'
import { auditSceneCollisions } from './solver'
import { computeSharedTrunks } from './trunk'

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
  collectSceneObstacles,
  computePorts,
  computeSharedTrunks,
  computeStraightOverlapAlong,
  dimLabelRect,
  dimLineBandRect,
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
  markLabelRects,
  nearestOnRect,
  nodeBadgeRect,
  noteContentRect,
  optional,
  partScreenRect,
  pickLabelPoint,
  planDim,
  planDims,
  planMark,
  planNote,
  planNotes,
  planRiser,
  planWires,
  plannedNoteRect,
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
  sequenceFrameChromeRects,
  sideNormal,
  sidePoint,
  simplifyPolyline,
  solveSceneAttachments,
  toPx,
  wirePillRect,
  wirePillWidthPx,
}

export type { AStarRouteInput } from './astar'
export type { AttachmentContext } from './attachments'
export type { SmoothCurveResult } from './curves'
export type {
  CollectSceneObstaclesInput,
  SceneObstacles,
} from './obstacles'
export type {
  EndpointPosition,
  PortLayoutResult,
  ResolvedWireEnds,
} from './ports'
export type { PlacedRiser } from './riser'
export type {
  PlanWiresContext,
  RouteWireInput,
  SequenceWireRoute,
} from './router'
export type {
  AnnotationCollisionAudit,
  SceneAuditExtras,
  SequenceCollisionAudit,
  SolveAttachmentsInput,
} from './scene-audit'
export type { SceneCollisionReport, WireCollisionAudit } from './solver'
export { resolveAttachmentPoint }
