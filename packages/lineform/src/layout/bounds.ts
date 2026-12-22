/**
 * Canvas bounding-box auto-fit and scene-wide pixel shifting so negative
 * nudges, dimensions, callout notes, marks, and isometric projections
 * always fit cleanly inside the Lineform field.
 */

import type {
  PlannedAxis,
  PlannedDim,
  PlannedExternalLabel,
  PlannedLifeline,
  PlannedMark,
  PlannedNote,
  PlannedPart,
  PlannedPartTextFit,
  PlannedPort,
  PlannedSequenceFrame,
  PlannedWire,
  Point,
  Rect,
} from '#src/ir'
import {
  MARGIN,
  UNIT,
  axisLabelObstacles,
  dimLabelRect,
  formatPoint,
  isoPlaneTransformFor,
  optional,
  partScreenRect,
  plannedNoteRect,
  round,
  roundedPath,
  smoothCubicPath,
  wirePillRect,
} from '#src/route'

/**
 * Mutable pixel-space bounding box accumulator.
 */
interface _BoxBounds {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/**
 * Planned scene elements passed into bounds auto-fitting.
 */
export interface SceneElements {
  readonly parts: readonly PlannedPart[]
  readonly groups: readonly PlannedPart[]
  readonly wires: readonly PlannedWire[]
  readonly dims: readonly PlannedDim[]
  readonly notes: readonly PlannedNote[]
  readonly marks: readonly PlannedMark[]
  readonly lifelines?: readonly PlannedLifeline[]
  readonly frames?: readonly PlannedSequenceFrame[]
  readonly origin: Point
  readonly minGrid?: Point
  readonly margin?: number
}

/**
 * Auto-fitted scene dimensions and shifted elements.
 */
export interface FittedScene {
  readonly width: number
  readonly height: number
  readonly field: Rect
  readonly parts: readonly PlannedPart[]
  readonly groups: readonly PlannedPart[]
  readonly wires: readonly PlannedWire[]
  readonly dims: readonly PlannedDim[]
  readonly notes: readonly PlannedNote[]
  readonly marks: readonly PlannedMark[]
  readonly lifelines?: readonly PlannedLifeline[]
  readonly frames?: readonly PlannedSequenceFrame[]
}

function empty_bounds(): _BoxBounds {
  return {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  }
}

function include_point(bounds: _BoxBounds, pt: Point): void {
  bounds.minX = Math.min(bounds.minX, pt[0])
  bounds.minY = Math.min(bounds.minY, pt[1])
  bounds.maxX = Math.max(bounds.maxX, pt[0])
  bounds.maxY = Math.max(bounds.maxY, pt[1])
}

function include_rect(bounds: _BoxBounds, rect: Rect): void {
  bounds.minX = Math.min(bounds.minX, rect.x)
  bounds.minY = Math.min(bounds.minY, rect.y)
  bounds.maxX = Math.max(bounds.maxX, rect.x + rect.w)
  bounds.maxY = Math.max(bounds.maxY, rect.y + rect.h)
}

const GROUP_BADGE_OVERHANG = 8
const PLAN_SHADOW_PAD = 10
const ISO_SHADOW_PAD = 12

function include_part_shadow(
  bounds: _BoxBounds,
  part: PlannedPart,
  rect: Rect,
): void {
  if (part.shadow !== 'dots' && part.shadow !== 'soft') return
  if (part.plane) {
    include_point(bounds, [
      rect.x + rect.w,
      rect.y + rect.h + ISO_SHADOW_PAD,
    ])
    return
  }
  include_point(bounds, [
    rect.x + rect.w + PLAN_SHADOW_PAD,
    rect.y + rect.h + PLAN_SHADOW_PAD,
  ])
}

function include_part_axis(bounds: _BoxBounds, part: PlannedPart): void {
  if (!part.axis || part.plane) return
  include_point(bounds, part.axis.start)
  include_point(bounds, part.axis.end)
  for (const tick of part.axis.ticks) include_point(bounds, tick.at)
  for (const labelRect of axisLabelObstacles(part)) {
    include_rect(bounds, labelRect)
  }
}

function include_part_extras(
  bounds: _BoxBounds,
  part: PlannedPart,
  rect: Rect,
): void {
  if (part.isGroup && part.badge) {
    include_point(bounds, [rect.x, rect.y - GROUP_BADGE_OVERHANG])
  }
  if (part.textFit?.external) {
    include_rect(bounds, part.textFit.external.rect)
  }
  include_part_shadow(bounds, part, rect)
  include_part_axis(bounds, part)
}

function include_parts(
  bounds: _BoxBounds,
  parts: readonly PlannedPart[],
  origin: Point,
): void {
  for (const part of parts) {
    const rect = partScreenRect(part, origin)
    include_rect(bounds, rect)
    include_part_extras(bounds, part, rect)
  }
}

function include_lifelines(
  bounds: _BoxBounds,
  lifelines: readonly PlannedLifeline[] | undefined,
): void {
  if (!lifelines) return
  for (const line of lifelines) {
    include_point(bounds, [line.x, line.y1])
    include_point(bounds, [line.x, line.y2])
  }
}

function include_frames(
  bounds: _BoxBounds,
  frames: readonly PlannedSequenceFrame[] | undefined,
): void {
  if (!frames) return
  for (const frame of frames) {
    include_rect(bounds, frame.rect)
  }
}

function include_wire_label(bounds: _BoxBounds, wire: PlannedWire): void {
  if (!wire.labelAt) return
  if (wire.label) {
    include_rect(bounds, wirePillRect(wire.labelAt, wire.label))
    return
  }
  include_point(bounds, wire.labelAt)
}

function include_wires(
  bounds: _BoxBounds,
  wires: readonly PlannedWire[],
): void {
  for (const wire of wires) {
    for (const pt of wire.points) include_point(bounds, pt)
    include_wire_label(bounds, wire)
  }
}

function include_dims(
  bounds: _BoxBounds,
  dims: readonly PlannedDim[],
): void {
  for (const dim of dims) {
    include_point(bounds, dim.line[0])
    include_point(bounds, dim.line[1])
    const labelRect = dimLabelRect(dim)
    if (labelRect) {
      include_rect(bounds, labelRect)
    } else {
      include_rect(bounds, {
        x: dim.labelAt[0] - 8,
        y: dim.labelAt[1] - 8,
        w: 16,
        h: 16,
      })
    }
    for (const [a, b] of dim.extensions) {
      include_point(bounds, a)
      include_point(bounds, b)
    }
  }
}

function include_notes(
  bounds: _BoxBounds,
  notes: readonly PlannedNote[],
): void {
  for (const note of notes) {
    include_point(bounds, note.target)
    include_point(bounds, note.anchor)
    include_rect(bounds, plannedNoteRect(note))
  }
}

function include_marks(
  bounds: _BoxBounds,
  marks: readonly PlannedMark[],
): void {
  for (const mark of marks) {
    include_point(bounds, [mark.at[0] - mark.r, mark.at[1] - mark.r])
    include_point(bounds, [mark.at[0] + mark.r, mark.at[1] + mark.r])
    if (mark.to) include_point(bounds, mark.to)
    for (const tick of mark.ticks) include_point(bounds, tick.at)
  }
}

function compute_scene_bounds(el: SceneElements): _BoxBounds {
  const bounds = empty_bounds()
  include_parts(bounds, el.parts, el.origin)
  include_parts(bounds, el.groups, el.origin)
  include_wires(bounds, el.wires)
  include_dims(bounds, el.dims)
  include_notes(bounds, el.notes)
  include_marks(bounds, el.marks)
  include_lifelines(bounds, el.lifelines)
  include_frames(bounds, el.frames)
  return bounds
}

function shift_pt(pt: Point, dx: number, dy: number): Point {
  return [pt[0] + dx, pt[1] + dy]
}

function shift_ports(
  ports: readonly PlannedPort[],
  dx: number,
  dy: number,
): PlannedPort[] {
  return ports.map((port) => ({
    ...port,
    at: shift_pt(port.at, dx, dy),
  }))
}

function shift_external_label(
  ext: PlannedExternalLabel,
  dx: number,
  dy: number,
): PlannedExternalLabel {
  return {
    ...ext,
    at: shift_pt(ext.at, dx, dy),
    rect: {
      x: ext.rect.x + dx,
      y: ext.rect.y + dy,
      w: ext.rect.w,
      h: ext.rect.h,
    },
  }
}

function shift_text_fit(
  fit: PlannedPartTextFit | undefined,
  dx: number,
  dy: number,
): PlannedPartTextFit | undefined {
  if (!fit?.external) return fit
  return { ...fit, external: shift_external_label(fit.external, dx, dy) }
}

function shift_axis(
  axis: PlannedAxis | undefined,
  dx: number,
  dy: number,
): PlannedAxis | undefined {
  if (!axis) return undefined
  return {
    ...axis,
    start: shift_pt(axis.start, dx, dy),
    end: shift_pt(axis.end, dx, dy),
    ticks: axis.ticks.map((t) => ({ ...t, at: shift_pt(t.at, dx, dy) })),
  }
}

function shift_part(
  part: PlannedPart,
  dx: number,
  dy: number,
  shiftedOrigin: Point,
): PlannedPart {
  if (part.plane) {
    return {
      ...part,
      plane: isoPlaneTransformFor(
        part.planeOrientation,
        part.rect,
        part.z ?? 0,
        shiftedOrigin,
      ),
    }
  }
  const textFit = shift_text_fit(part.textFit, dx, dy)
  const axis = shift_axis(part.axis, dx, dy)
  return {
    ...part,
    rect: {
      x: part.rect.x + dx,
      y: part.rect.y + dy,
      w: part.rect.w,
      h: part.rect.h,
    },
    ports: shift_ports(part.ports, dx, dy),
    ...(textFit ? { textFit } : {}),
    ...(axis ? { axis } : {}),
  }
}

function straight_riser_path(
  wire: PlannedWire,
  points: readonly Point[],
): string | undefined {
  const [a, b] = points
  if (!wire.under || points.length !== 2 || !a || !b) return undefined
  return `M ${formatPoint(a)} L ${formatPoint(b)}`
}

function wire_path_for_shift(
  wire: PlannedWire,
  points: readonly Point[],
): string {
  const smooth =
    wire.curve === 'smooth' ? smoothCubicPath(points) : undefined
  return smooth ?? straight_riser_path(wire, points) ?? roundedPath(points)
}

function shift_wire(
  wire: PlannedWire,
  dx: number,
  dy: number,
): PlannedWire {
  const points = wire.points.map((pt) => shift_pt(pt, dx, dy))
  const labelAt = wire.labelAt ? shift_pt(wire.labelAt, dx, dy) : undefined
  const midAt = wire.midAt ? shift_pt(wire.midAt, dx, dy) : undefined
  return {
    ...wire,
    points,
    d: wire_path_for_shift(wire, points),
    ...optional('labelAt', labelAt),
    ...optional('midAt', midAt),
  }
}

function shift_dim(dim: PlannedDim, dx: number, dy: number): PlannedDim {
  return {
    ...dim,
    line: [shift_pt(dim.line[0], dx, dy), shift_pt(dim.line[1], dx, dy)],
    extensions: dim.extensions.map(([a, b]) => [
      shift_pt(a, dx, dy),
      shift_pt(b, dx, dy),
    ]),
    labelAt: shift_pt(dim.labelAt, dx, dy),
  }
}

function shift_note(
  note: PlannedNote,
  dx: number,
  dy: number,
): PlannedNote {
  return {
    ...note,
    target: shift_pt(note.target, dx, dy),
    anchor: shift_pt(note.anchor, dx, dy),
  }
}

function shift_mark(
  mark: PlannedMark,
  dx: number,
  dy: number,
): PlannedMark {
  const to = mark.to ? shift_pt(mark.to, dx, dy) : undefined
  return {
    ...mark,
    at: shift_pt(mark.at, dx, dy),
    ticks: mark.ticks.map((t) => ({ ...t, at: shift_pt(t.at, dx, dy) })),
    ...(to ? { to } : {}),
  }
}

function shift_lifeline(
  line: PlannedLifeline,
  dx: number,
  dy: number,
): PlannedLifeline {
  return { ...line, x: line.x + dx, y1: line.y1 + dy, y2: line.y2 + dy }
}

function shift_frame(
  frame: PlannedSequenceFrame,
  dx: number,
  dy: number,
): PlannedSequenceFrame {
  const dividerYs = frame.dividerYs?.map((y) => y + dy)
  return {
    ...frame,
    rect: {
      x: frame.rect.x + dx,
      y: frame.rect.y + dy,
      w: frame.rect.w,
      h: frame.rect.h,
    },
    ...(dividerYs ? { dividerYs } : {}),
  }
}

function compute_shift(bounds: _BoxBounds, margin: number): Point {
  const extra = Math.max(0, margin - MARGIN)
  if (!Number.isFinite(bounds.minX)) return [extra, extra]
  const needX = MARGIN - bounds.minX
  const needY = MARGIN - bounds.minY
  const dx = (needX > 0 ? Math.ceil(needX / UNIT) * UNIT : 0) + extra
  const dy = (needY > 0 ? Math.ceil(needY / UNIT) * UNIT : 0) + extra
  return [dx, dy]
}

function empty_grid_size(minGrid?: Point): Point {
  const cols = minGrid && minGrid[0] > 0 ? minGrid[0] : 20
  const rows = minGrid && minGrid[1] > 0 ? minGrid[1] : 10
  return [cols, rows]
}

function compute_field_cols_rows(
  bounds: _BoxBounds,
  dx: number,
  dy: number,
  margin: number,
  minGrid?: Point,
): Point {
  if (!Number.isFinite(bounds.maxX)) return empty_grid_size(minGrid)
  const minCols = minGrid ? minGrid[0] : 0
  const minRows = minGrid ? minGrid[1] : 0
  const cols = Math.max(
    1,
    minCols,
    Math.ceil((bounds.maxX + dx - margin) / UNIT),
  )
  const rows = Math.max(
    1,
    minRows,
    Math.ceil((bounds.maxY + dy - margin) / UNIT),
  )
  return [cols, rows]
}

function build_shifted_scene(
  el: SceneElements,
  width: number,
  height: number,
  field: Rect,
  dx: number,
  dy: number,
): FittedScene {
  const shiftedOrigin: Point = [
    el.origin[0] + dx / UNIT,
    el.origin[1] + dy / UNIT,
  ]
  const lifelines = el.lifelines?.map((l) => shift_lifeline(l, dx, dy))
  const frames = el.frames?.map((f) => shift_frame(f, dx, dy))
  return {
    width,
    height,
    field,
    parts: el.parts.map((p) => shift_part(p, dx, dy, shiftedOrigin)),
    groups: el.groups.map((g) => shift_part(g, dx, dy, shiftedOrigin)),
    wires: el.wires.map((w) => shift_wire(w, dx, dy)),
    dims: el.dims.map((d) => shift_dim(d, dx, dy)),
    notes: el.notes.map((n) => shift_note(n, dx, dy)),
    marks: el.marks.map((m) => shift_mark(m, dx, dy)),
    ...optional('lifelines', lifelines),
    ...optional('frames', frames),
  }
}

/**
 * Auto-fits canvas bounds around all scene elements, shifting coordinates
 * into the field if any element extends past the north/west margin, and
 * respecting `minGrid` as a minimum floor.
 */
export function fitSceneBounds(el: SceneElements): FittedScene {
  const margin = el.margin ?? MARGIN
  const bounds = compute_scene_bounds(el)
  const [dx, dy] = compute_shift(bounds, margin)
  const [cols, rows] = compute_field_cols_rows(
    bounds,
    dx,
    dy,
    margin,
    el.minGrid,
  )
  const field: Rect = {
    x: margin,
    y: margin,
    w: round(cols * UNIT),
    h: round(rows * UNIT),
  }
  const width = field.w + 2 * margin
  const height = field.h + 2 * margin
  if (dx === 0 && dy === 0) {
    return {
      width,
      height,
      field,
      parts: el.parts,
      groups: el.groups,
      wires: el.wires,
      dims: el.dims,
      notes: el.notes,
      marks: el.marks,
      ...optional('lifelines', el.lifelines),
      ...optional('frames', el.frames),
    }
  }
  return build_shifted_scene(el, width, height, field, dx, dy)
}
