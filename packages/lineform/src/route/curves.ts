/**
 * Smooth cubic Bézier curve routing (`curve='smooth'`) and self-loop
 * geometry (`from === to`) with clean label anchor calculation.
 */

import type { Point, Rect, Side, WireCurve } from '#src/ir'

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
  const x = 0.125 * p0[0] + 0.375 * c1[0] + 0.375 * c2[0] + 0.125 * p3[0]
  const y = 0.125 * p0[1] + 0.375 * c1[1] + 0.375 * c2[1] + 0.125 * p3[1]
  return [x, y]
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

/**
 * Builds a sleek cubic Bézier curve tangent to start/end port normals,
 * curving parallel/bidirectional edges smoothly apart when `parallelSlot`
 * is non-zero, and placing `labelAt` at `t = 0.5`.
 */
export function buildSmoothCurve(
  start: Point,
  startSide: Side,
  end: Point,
  endSide: Side,
  parallelSlot = 0,
  canonicalForward = true,
): SmoothCurveResult {
  const [n1x, n1y] = sideNormal(startSide)
  const [n2x, n2y] = sideNormal(endSide)
  const dist = distance(start, end)
  const handle = Math.max(24, Math.min(140, dist * 0.42))
  const [bx, by] = parallel_perp_offset(
    start,
    end,
    parallelSlot,
    canonicalForward,
  )
  const c1: Point = [
    start[0] + n1x * handle + bx,
    start[1] + n1y * handle + by,
  ]
  const c2: Point = [end[0] + n2x * handle + bx, end[1] + n2y * handle + by]
  const points: readonly Point[] = [start, c1, c2, end]
  const d = `M ${formatPoint(start)} C ${formatPoint(c1)} ${formatPoint(c2)} ${formatPoint(end)}`
  return { points, d, labelAt: cubic_midpoint(start, c1, c2, end) }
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
