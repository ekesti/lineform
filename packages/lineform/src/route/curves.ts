/**
 * Smooth cubic Bézier curve routing (`curve='smooth'`) and self-loop
 * geometry (`from === to`) with clean label anchor calculation.
 */

import type { PlannedWire, Point, Rect, Side, WireCurve } from '#src/ir'

import {
  UNIT,
  distance,
  formatPoint,
  roundedPath,
  sideNormal,
  sidePoint,
  wirePillRect,
} from './geom'

const SELF_PROTRUSION = 1.5 * UNIT

/**
 * Computed smooth cubic Bézier path and `t = 0.5` label anchor.
 */
export interface SmoothCurveResult {
  readonly points: readonly Point[]
  readonly d: string
  readonly labelAt: Point
}

function cubic_midpoint(p0: Point, c1: Point, c2: Point, p3: Point): Point {
  return evalCubicPoint(p0, c1, c2, p3, 0.5)
}

/**
 * Evaluates a cubic Bézier curve `(p0, c1, c2, p3)` at parameter `t ∈ [0,
 * 1]`.
 */
export function evalCubicPoint(
  p0: Point,
  c1: Point,
  c2: Point,
  p3: Point,
  t: number,
): Point {
  const u = 1 - t
  const u2 = u * u
  const t2 = t * t
  const w0 = u2 * u
  const w1 = 3 * u2 * t
  const w2 = 3 * u * t2
  const w3 = t2 * t
  return [
    w0 * p0[0] + w1 * c1[0] + w2 * c2[0] + w3 * p3[0],
    w0 * p0[1] + w1 * c1[1] + w2 * c2[1] + w3 * p3[1],
  ]
}

/**
 * Formats a single- or multi-segment cubic Bézier point chain (`3k + 1`
 * points: `[p0, c1, c2, p3, c4, c5, p6, ...]`) as an SVG path string.
 */
export function smoothCubicPath(
  points: readonly Point[],
): string | undefined {
  const [p0] = points
  if (!p0 || points.length < 4 || (points.length - 1) % 3 !== 0) {
    return undefined
  }
  const cmds: string[] = [`M ${formatPoint(p0)}`]
  for (let i = 1; i + 2 < points.length; i += 3) {
    const c1 = points[i]!
    const c2 = points[i + 1]!
    const end = points[i + 2]!
    cmds.push(`C ${formatPoint(c1)} ${formatPoint(c2)} ${formatPoint(end)}`)
  }
  return cmds.join(' ')
}

function append_cubic_samples(
  p0: Point,
  c1: Point,
  c2: Point,
  p3: Point,
  steps: number,
  out: (readonly [Point, Point])[],
): void {
  let prev = p0
  for (let s = 1; s <= steps; s += 1) {
    const next = evalCubicPoint(p0, c1, c2, p3, s / steps)
    out.push([prev, next])
    prev = next
  }
}

function append_polyline_segments(
  points: readonly Point[],
  out: (readonly [Point, Point])[],
): void {
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (a && b) out.push([a, b])
  }
}

/**
 * Densely samples a single- or multi-segment cubic Bézier point chain (`3k +
 * 1` points) into collision-testable line segments.
 */
export function sampleSmoothSegments(
  points: readonly Point[],
  steps = 16,
): (readonly [Point, Point])[] {
  const out: (readonly [Point, Point])[] = []
  if (points.length < 4 || (points.length - 1) % 3 !== 0) {
    append_polyline_segments(points, out)
    return out
  }
  for (let i = 0; i + 3 < points.length; i += 3) {
    append_cubic_samples(
      points[i]!,
      points[i + 1]!,
      points[i + 2]!,
      points[i + 3]!,
      steps,
      out,
    )
  }
  return out
}

/**
 * Returns canonical collision segments for any planned wire: exact polyline
 * segments for orthogonal wires and densely sampled Bézier segments for
 * `curve='smooth'` wires.
 */
export function sampleWireSegments(
  wire: Pick<PlannedWire, 'curve' | 'points'>,
  steps = 16,
): (readonly [Point, Point])[] {
  if (wire.curve === 'smooth') {
    return sampleSmoothSegments(wire.points, steps)
  }
  const out: (readonly [Point, Point])[] = []
  append_polyline_segments(wire.points, out)
  return out
}

function parallel_perp_offset(
  p0: Point,
  p3: Point,
  slot: number,
  canonicalForward: boolean,
): Point {
  if (slot === 0) return [0, 0]
  const a = canonicalForward ? p0 : p3
  const b = canonicalForward ? p3 : p0
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len = Math.hypot(dx, dy) || 1
  const bow = slot * Math.max(26, Math.min(56, len * 0.22))
  return [(-dy / len) * bow, (dx / len) * bow]
}

function format_single_cubic(
  p0: Point,
  c1: Point,
  c2: Point,
  p3: Point,
): string {
  return `M ${formatPoint(p0)} C ${formatPoint(c1)} ${formatPoint(c2)} ${formatPoint(p3)}`
}

/**
 * Builds a sleek cubic Bézier curve tangent to start/end port normals,
 * curving parallel/bidirectional edges smoothly apart when `parallelSlot`
 * is non-zero, supporting optional `handleFactor` and perpendicular `bowPx`
 * obstacle deflection, and placing `labelAt` at `t = 0.5`.
 */
export function buildSmoothCurve(
  start: Point,
  startSide: Side,
  end: Point,
  endSide: Side,
  parallelSlot = 0,
  canonicalForward = true,
  handleFactor = 0.42,
  bowPx = 0,
): SmoothCurveResult {
  const [n1x, n1y] = sideNormal(startSide)
  const [n2x, n2y] = sideNormal(endSide)
  const handle = Math.max(
    20,
    Math.min(140, distance(start, end) * handleFactor),
  )
  const [pbx, pby] = parallel_perp_offset(
    start,
    end,
    parallelSlot,
    canonicalForward,
  )
  const [dbx, dby] = bow_perp_offset(start, end, bowPx)
  const bx = pbx + dbx
  const by = pby + dby
  const c1: Point = [
    start[0] + n1x * handle + bx,
    start[1] + n1y * handle + by,
  ]
  const c2: Point = [end[0] + n2x * handle + bx, end[1] + n2y * handle + by]
  return {
    points: [start, c1, c2, end],
    d: format_single_cubic(start, c1, c2, end),
    labelAt: cubic_midpoint(start, c1, c2, end),
  }
}

function bow_perp_offset(p0: Point, p3: Point, bowPx: number): Point {
  if (bowPx === 0) return [0, 0]
  const dx = p3[0] - p0[0]
  const dy = p3[1] - p0[1]
  const len = Math.hypot(dx, dy) || 1
  return [(-dy / len) * bowPx, (dx / len) * bowPx]
}

const LOOP_SIDES: readonly Side[] = ['e', 'n', 'w', 's']

function side_loop_box(rect: Rect, side: Side): Rect {
  const p = SELF_PROTRUSION
  const table: Record<Side, Rect> = {
    e: { x: rect.x + rect.w, y: rect.y, w: p, h: rect.h },
    w: { x: rect.x - p, y: rect.y, w: p, h: rect.h },
    n: { x: rect.x, y: rect.y - p, w: rect.w, h: p },
    s: { x: rect.x, y: rect.y + rect.h, w: rect.w, h: p },
  }
  return table[side]
}

function box_overlaps(a: Rect, b: Rect): boolean {
  const xHit = a.x < b.x + b.w && a.x + a.w > b.x
  const yHit = a.y < b.y + b.h && a.y + a.h > b.y
  return xHit && yHit
}

function count_box_hits(box: Rect, obstacles: readonly Rect[]): number {
  let hits = 0
  for (const obs of obstacles) {
    if (box_overlaps(box, obs)) hits += 1
  }
  return hits
}

/**
 * Picks the least-crowded, least-obstructed side for a self-loop wire.
 */
export function pickSelfLoopSide(
  partId: string,
  rect: Rect,
  explicitSide: Side | undefined,
  obstacles: readonly Rect[],
  sideUsage: ReadonlyMap<string, number>,
): Side {
  if (explicitSide) return explicitSide
  let best: Side = 'e'
  let bestScore = Infinity
  for (let i = 0; i < LOOP_SIDES.length; i += 1) {
    const side = LOOP_SIDES[i]!
    const hits = count_box_hits(side_loop_box(rect, side), obstacles)
    const usage = sideUsage.get(`${partId}:${side}`) ?? 0
    const score = hits * 1000 + usage * 50 + i
    if (score < bestScore) {
      bestScore = score
      best = side
    }
  }
  return best
}

function self_loop_label_at(
  rect: Rect,
  side: Side,
  label: string | undefined,
): Point {
  const pillW = wirePillRect([0, 0], label).w
  const cx = rect.x + rect.w / 2
  const cy = rect.y + rect.h / 2
  const table: Record<Side, Point> = {
    e: [rect.x + rect.w + SELF_PROTRUSION + pillW / 2 + 8, cy],
    w: [rect.x - SELF_PROTRUSION - pillW / 2 - 8, cy],
    n: [cx, rect.y - SELF_PROTRUSION - 12],
    s: [cx, rect.y + rect.h + SELF_PROTRUSION + 12],
  }
  return table[side]
}

function build_smooth_self_loop(
  p0: Point,
  p3: Point,
  side: Side,
  rect: Rect,
  label: string | undefined,
): SmoothCurveResult {
  const [nx, ny] = sideNormal(side)
  const bulge = SELF_PROTRUSION * 1.45
  const c1: Point = [p0[0] + nx * bulge, p0[1] + ny * bulge]
  const c2: Point = [p3[0] + nx * bulge, p3[1] + ny * bulge]
  const d = `M ${formatPoint(p0)} C ${formatPoint(c1)} ${formatPoint(c2)} ${formatPoint(p3)}`
  return {
    points: [p0, c1, c2, p3],
    d,
    labelAt: self_loop_label_at(rect, side, label),
  }
}

/**
 * Builds a crisp rounded orthogonal (or smooth Bézier) self-loop exiting
 * and re-entering `side` of `rect` with `labelAt` clear of the box.
 */
export function buildSelfLoop(
  rect: Rect,
  side: Side,
  curve: WireCurve | undefined,
  label: string | undefined,
): SmoothCurveResult {
  const p0 = sidePoint(rect, side, 0.28)
  const p3 = sidePoint(rect, side, 0.72)
  if (curve === 'smooth') {
    return build_smooth_self_loop(p0, p3, side, rect, label)
  }
  const [nx, ny] = sideNormal(side)
  const p1: Point = [
    p0[0] + nx * SELF_PROTRUSION,
    p0[1] + ny * SELF_PROTRUSION,
  ]
  const p2: Point = [
    p3[0] + nx * SELF_PROTRUSION,
    p3[1] + ny * SELF_PROTRUSION,
  ]
  const points: readonly Point[] = [p0, p1, p2, p3]
  return {
    points,
    d: roundedPath(points),
    labelAt: self_loop_label_at(rect, side, label),
  }
}
