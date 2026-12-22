/**
 * Canonical unified scene obstacle registry shared by wire routing,
 * semantic attachments (`planDim`, `planNote`), box overflow text fitting,
 * and the exhaustive scene collision auditor.
 */

import type {
  PlannedDim,
  PlannedMark,
  PlannedNote,
  PlannedPart,
  PlannedSequenceFrame,
  PlannedWire,
  Point,
  Rect,
} from '#src/ir'

import { axisLabelObstacles } from './axis'
import { sampleWireSegments } from './curves'
import {
  collectChromeObstacles,
  collectPortLabelObstacles,
  collectPortPinObstacles,
  dimLabelRect,
  dimLineBandRect,
  groupLabelObstacles,
  isoScreenRectForPlane,
  isoScreenRectFromPlane,
  ISO_STORE_LIFT,
  markLabelRects,
  plannedNoteRect,
  sequenceFrameChromeRects,
  UNIT,
  wirePillRect,
} from './geom'

/**
 * Exhaustive geometry snapshot of every rendered visual element in a scene.
 */
export interface SceneObstacles {
  readonly partRects: readonly Rect[]
  readonly groupRects: readonly Rect[]
  readonly chromeRects: readonly Rect[]
  readonly portPins: readonly Rect[]
  readonly portLabels: readonly Rect[]
  readonly groupBorderBands: readonly Rect[]
  readonly wireSegments: readonly (readonly [Point, Point])[]
  readonly wirePills: readonly Rect[]
  readonly frameChrome: readonly Rect[]
  readonly dimLineBands: readonly Rect[]
  readonly dimLabels: readonly Rect[]
  readonly dimExtensions: readonly (readonly [Point, Point])[]
  readonly noteRects: readonly Rect[]
  readonly markRects: readonly Rect[]
  readonly externalLabels: readonly Rect[]
}

/**
 * Inputs for {@link collectSceneObstacles}.
 */
export interface CollectSceneObstaclesInput {
  readonly parts: readonly PlannedPart[]
  readonly groups: readonly PlannedPart[]
  readonly wires?: readonly PlannedWire[]
  readonly dims?: readonly PlannedDim[]
  readonly notes?: readonly PlannedNote[]
  readonly frames?: readonly PlannedSequenceFrame[]
  readonly marks?: readonly PlannedMark[]
  readonly origin?: Point
  readonly portLabels?: boolean
}

function fallback_iso_screen_rect(part: PlannedPart, origin: Point): Rect {
  const liftPx = part.shape === 'store' ? ISO_STORE_LIFT * UNIT : 0
  return isoScreenRectForPlane(
    part.rect,
    part.planeOrientation,
    part.z ?? 0,
    origin,
    part.drop ?? 0,
    liftPx,
    (part.depth ?? 0) * UNIT,
  )
}

function screen_rect_for(part: PlannedPart, origin: Point): Rect {
  if (!part.plane) return part.rect
  return (
    isoScreenRectFromPlane(part) ?? fallback_iso_screen_rect(part, origin)
  )
}

function append_wire_pill(wire: PlannedWire, pills: Rect[]): void {
  if (wire.label && wire.labelAt) {
    pills.push(wirePillRect(wire.labelAt, wire.label))
  }
}

function collect_wire_geometry(wires: readonly PlannedWire[]): {
  readonly segments: (readonly [Point, Point])[]
  readonly pills: Rect[]
} {
  const segments: (readonly [Point, Point])[] = []
  const pills: Rect[] = []
  for (const wire of wires) {
    if (wire.under) continue
    segments.push(...sampleWireSegments(wire))
    append_wire_pill(wire, pills)
  }
  return { segments, pills }
}

function collect_dim_geometry(dims: readonly PlannedDim[]): {
  readonly lineBands: Rect[]
  readonly labels: Rect[]
  readonly extensions: (readonly [Point, Point])[]
} {
  const lineBands: Rect[] = []
  const labels: Rect[] = []
  const extensions: (readonly [Point, Point])[] = []
  for (const dim of dims) {
    lineBands.push(dimLineBandRect(dim))
    const label = dimLabelRect(dim)
    if (label) labels.push(label)
    for (const ext of dim.extensions) extensions.push(ext)
  }
  return { lineBands, labels, extensions }
}

function collect_external_labels(parts: readonly PlannedPart[]): Rect[] {
  const out: Rect[] = []
  for (const part of parts) {
    const ext = part.textFit?.external
    if (ext) out.push(ext.rect)
  }
  return out
}

function list_or_empty<T>(items: readonly T[] | undefined): readonly T[] {
  return items ?? []
}

/**
 * Builds a complete, unified {@link SceneObstacles} snapshot from every
 * planned element currently in the scene.
 */
export function collectSceneObstacles(
  input: CollectSceneObstaclesInput,
): SceneObstacles {
  const origin: Point = input.origin ?? [0, 0]
  const wireGeom = collect_wire_geometry(list_or_empty(input.wires))
  const dimGeom = collect_dim_geometry(list_or_empty(input.dims))
  return {
    partRects: input.parts.map((p) => screen_rect_for(p, origin)),
    groupRects: input.groups.map((g) => screen_rect_for(g, origin)),
    chromeRects: collectChromeObstacles(input.parts, input.groups),
    portPins: collectPortPinObstacles(input.parts),
    portLabels: collectPortLabelObstacles(input.parts, input.portLabels),
    groupBorderBands: input.groups.flatMap(groupLabelObstacles),
    wireSegments: wireGeom.segments,
    wirePills: wireGeom.pills,
    frameChrome: list_or_empty(input.frames).flatMap(
      sequenceFrameChromeRects,
    ),
    dimLineBands: dimGeom.lineBands,
    dimLabels: dimGeom.labels,
    dimExtensions: dimGeom.extensions,
    noteRects: list_or_empty(input.notes).map(plannedNoteRect),
    markRects: [
      ...list_or_empty(input.marks).flatMap(markLabelRects),
      ...input.parts.flatMap(axisLabelObstacles),
    ],
    externalLabels: collect_external_labels(input.parts),
  }
}
