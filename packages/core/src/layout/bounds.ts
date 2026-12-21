/**
 * Canvas bounding-box auto-fit and scene-wide pixel shifting so negative
 * nudges, dimensions, callout notes, marks, and isometric projections
 * always fit cleanly inside the Blueprint field.
 */

import type {
  PlannedDim,
  PlannedLifeline,
  PlannedMark,
  PlannedNote,
  PlannedPart,
  PlannedPort,
  PlannedSequenceFrame,
  PlannedWire,
  Point,
  Rect,
} from '#src/ir/index.ts'
import {
  MARGIN,
  UNIT,
  formatPoint,
  isoPlaneTransform,
  optional,
  partScreenRect,
  round,
  roundedPath,
} from '#src/route/index.ts'

/**
 * Mutable pixel-space bounding box accumulator.
 */
interface BoxBounds {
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

function emptyBounds(): BoxBounds {
  return {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  }
}

function includePoint(bounds: BoxBounds, pt: Point): void {
  bounds.minX = Math.min(bounds.minX, pt[0])
  bounds.minY = Math.min(bounds.minY, pt[1])
  bounds.maxX = Math.max(bounds.maxX, pt[0])
  bounds.maxY = Math.max(bounds.maxY, pt[1])
}

function includeRect(bounds: BoxBounds, rect: Rect): void {
  bounds.minX = Math.min(bounds.minX, rect.x)
  bounds.minY = Math.min(bounds.minY, rect.y)
  bounds.maxX = Math.max(bounds.maxX, rect.x + rect.w)
  bounds.maxY = Math.max(bounds.maxY, rect.y + rect.h)
}

const GROUP_BADGE_OVERHANG = 8

function includeParts(
  bounds: BoxBounds,
  parts: readonly PlannedPart[],
  origin: Point,
): void {
  for (const part of parts) {
    const rect = partScreenRect(part, origin)
    includeRect(bounds, rect)
    if (part.isGroup && part.badge) {
      includePoint(bounds, [rect.x, rect.y - GROUP_BADGE_OVERHANG])
    }
  }
}

function includeLifelines(
  bounds: BoxBounds,
  lifelines: readonly PlannedLifeline[] | undefined,
): void {
  if (!lifelines) return
  for (const line of lifelines) {
    includePoint(bounds, [line.x, line.y1])
    includePoint(bounds, [line.x, line.y2])
  }
}

function includeFrames(
  bounds: BoxBounds,
  frames: readonly PlannedSequenceFrame[] | undefined,
): void {
  if (!frames) return
  for (const frame of frames) {
    includeRect(bounds, frame.rect)
  }
}

function includeWires(
  bounds: BoxBounds,
  wires: readonly PlannedWire[],
): void {
  for (const wire of wires) {
    for (const pt of wire.points) includePoint(bounds, pt)
    if (wire.labelAt) includePoint(bounds, wire.labelAt)
  }
}

function includeDims(bounds: BoxBounds, dims: readonly PlannedDim[]): void {
  for (const dim of dims) {
    includePoint(bounds, dim.line[0])
    includePoint(bounds, dim.line[1])
    includeRect(bounds, {
      x: dim.labelAt[0] - 8,
      y: dim.labelAt[1] - 8,
      w: 16,
      h: 16,
    })
    for (const [a, b] of dim.extensions) {
      includePoint(bounds, a)
      includePoint(bounds, b)
    }
  }
}

function includeNotes(
  bounds: BoxBounds,
  notes: readonly PlannedNote[],
): void {
  for (const note of notes) {
    includePoint(bounds, note.target)
    includePoint(bounds, note.anchor)
    const badgeW = note.n ? 20 : 0
    const textW = Math.max(36, note.text.length * 7 + 12 + badgeW)
    const x0 = note.flip ? note.anchor[0] - textW : note.anchor[0]
    includeRect(bounds, { x: x0, y: note.anchor[1] - 10, w: textW, h: 20 })
  }
}

function includeMarks(
  bounds: BoxBounds,
  marks: readonly PlannedMark[],
): void {
  for (const mark of marks) {
    includePoint(bounds, [mark.at[0] - mark.r, mark.at[1] - mark.r])
    includePoint(bounds, [mark.at[0] + mark.r, mark.at[1] + mark.r])
    if (mark.to) includePoint(bounds, mark.to)
    for (const tick of mark.ticks) includePoint(bounds, tick.at)
  }
}

function computeSceneBounds(el: SceneElements): BoxBounds {
  const bounds = emptyBounds()
  includeParts(bounds, el.parts, el.origin)
  includeParts(bounds, el.groups, el.origin)
  includeWires(bounds, el.wires)
  includeDims(bounds, el.dims)
  includeNotes(bounds, el.notes)
  includeMarks(bounds, el.marks)
  includeLifelines(bounds, el.lifelines)
  includeFrames(bounds, el.frames)
  return bounds
}

function shiftPt(pt: Point, dx: number, dy: number): Point {
  return [pt[0] + dx, pt[1] + dy]
}

function shiftPorts(
  ports: readonly PlannedPort[],
  dx: number,
  dy: number,
): PlannedPort[] {
  return ports.map((port) => ({
    ...port,
    at: shiftPt(port.at, dx, dy),
  }))
}

function shiftPart(
  part: PlannedPart,
  dx: number,
  dy: number,
  shiftedOrigin: Point,
): PlannedPart {
  if (part.plane) {
    return {
      ...part,
      plane: isoPlaneTransform(part.z ?? 0, shiftedOrigin),
    }
  }
  return {
    ...part,
    rect: {
      x: part.rect.x + dx,
      y: part.rect.y + dy,
      w: part.rect.w,
      h: part.rect.h,
    },
    ports: shiftPorts(part.ports, dx, dy),
  }
}

function smoothCubicPath(points: readonly Point[]): string | undefined {
  if (points.length !== 4) return undefined
  const p0 = points[0]!
  const c1 = points[1]!
  const c2 = points[2]!
  const p3 = points[3]!
  return `M ${formatPoint(p0)} C ${formatPoint(c1)} ${formatPoint(c2)} ${formatPoint(p3)}`
}

function straightRiserPath(
  wire: PlannedWire,
  points: readonly Point[],
): string | undefined {
  const [a, b] = points
  if (!wire.under || points.length !== 2 || !a || !b) return undefined
  return `M ${formatPoint(a)} L ${formatPoint(b)}`
}

function wirePathForShift(
  wire: PlannedWire,
  points: readonly Point[],
): string {
  const smooth =
    wire.curve === 'smooth' ? smoothCubicPath(points) : undefined
  return smooth ?? straightRiserPath(wire, points) ?? roundedPath(points)
}

function shiftWire(wire: PlannedWire, dx: number, dy: number): PlannedWire {
  const points = wire.points.map((pt) => shiftPt(pt, dx, dy))
  const labelAt = wire.labelAt ? shiftPt(wire.labelAt, dx, dy) : undefined
  return {
    ...wire,
    points,
    d: wirePathForShift(wire, points),
    ...optional('labelAt', labelAt),
  }
}

function shiftDim(dim: PlannedDim, dx: number, dy: number): PlannedDim {
  return {
    ...dim,
    line: [shiftPt(dim.line[0], dx, dy), shiftPt(dim.line[1], dx, dy)],
    extensions: dim.extensions.map(([a, b]) => [
      shiftPt(a, dx, dy),
      shiftPt(b, dx, dy),
    ]),
    labelAt: shiftPt(dim.labelAt, dx, dy),
  }
}

function shiftNote(note: PlannedNote, dx: number, dy: number): PlannedNote {
  return {
    ...note,
    target: shiftPt(note.target, dx, dy),
    anchor: shiftPt(note.anchor, dx, dy),
  }
}

function shiftMark(mark: PlannedMark, dx: number, dy: number): PlannedMark {
  const to = mark.to ? shiftPt(mark.to, dx, dy) : undefined
  return {
    ...mark,
    at: shiftPt(mark.at, dx, dy),
    ticks: mark.ticks.map((t) => ({ ...t, at: shiftPt(t.at, dx, dy) })),
    ...(to ? { to } : {}),
  }
}

function shiftLifeline(
  line: PlannedLifeline,
  dx: number,
  dy: number,
): PlannedLifeline {
  return { ...line, x: line.x + dx, y1: line.y1 + dy, y2: line.y2 + dy }
}

function shiftFrame(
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

function computeShift(bounds: BoxBounds, margin: number): Point {
  const extra = Math.max(0, margin - MARGIN)
  if (!Number.isFinite(bounds.minX)) return [extra, extra]
  const needX = MARGIN - bounds.minX
  const needY = MARGIN - bounds.minY
  const dx = (needX > 0 ? Math.ceil(needX / UNIT) * UNIT : 0) + extra
  const dy = (needY > 0 ? Math.ceil(needY / UNIT) * UNIT : 0) + extra
  return [dx, dy]
}

function emptyGridSize(minGrid?: Point): Point {
  const cols = minGrid && minGrid[0] > 0 ? minGrid[0] : 20
  const rows = minGrid && minGrid[1] > 0 ? minGrid[1] : 10
  return [cols, rows]
}

function computeFieldColsRows(
  bounds: BoxBounds,
  dx: number,
  dy: number,
  margin: number,
  minGrid?: Point,
): Point {
  if (!Number.isFinite(bounds.maxX)) return emptyGridSize(minGrid)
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

function buildShiftedScene(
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
  const lifelines = el.lifelines?.map((l) => shiftLifeline(l, dx, dy))
  const frames = el.frames?.map((f) => shiftFrame(f, dx, dy))
  return {
    width,
    height,
    field,
    parts: el.parts.map((p) => shiftPart(p, dx, dy, shiftedOrigin)),
    groups: el.groups.map((g) => shiftPart(g, dx, dy, shiftedOrigin)),
    wires: el.wires.map((w) => shiftWire(w, dx, dy)),
    dims: el.dims.map((d) => shiftDim(d, dx, dy)),
    notes: el.notes.map((n) => shiftNote(n, dx, dy)),
    marks: el.marks.map((m) => shiftMark(m, dx, dy)),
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
  const bounds = computeSceneBounds(el)
  const [dx, dy] = computeShift(bounds, margin)
  const [cols, rows] = computeFieldColsRows(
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
  return buildShiftedScene(el, width, height, field, dx, dy)
}
