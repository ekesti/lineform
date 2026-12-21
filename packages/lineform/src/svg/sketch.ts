/**
 * Deterministic architectural hand-drawn SVG path generators powered by a
 * seeded `mulberry32` PRNG so SSR and client hydration produce identical
 * geometry.
 */

import type { Point } from '../ir/spec'
import { fmt } from './escape'

/**
 * Tunable parameters for restrained architectural sketch strokes.
 */
export interface SketchOptions {
  readonly roughness?: number
  readonly bowing?: number
  readonly overshoot?: number
  readonly doubleStroke?: boolean
  readonly hatchGap?: number
  readonly hatchAngle?: number
}

interface _ResolvedSketch {
  readonly roughness: number
  readonly bowing: number
  readonly overshoot: number
  readonly doubleStroke: boolean
  readonly hatchGap: number
}

const DEFAULT_SKETCH: _ResolvedSketch = {
  roughness: 0.85,
  bowing: 0.65,
  overshoot: 2,
  doubleStroke: true,
  hatchGap: 7,
}

function resolve_sketch(opts?: SketchOptions): _ResolvedSketch {
  const merged = { ...DEFAULT_SKETCH, ...opts }
  return {
    ...merged,
    hatchGap: Math.max(3, merged.hatchGap),
  }
}

/**
 * Deterministic 32-bit PRNG returning floats in `[0, 1)`.
 */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return (): number => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Derives a deterministic 32-bit child seed from a base seed and string
 * salt using FNV-1a mixing.
 */
export function hashSeed(seed: number, salt: string): number {
  let hash = (2166136261 ^ (seed >>> 0)) >>> 0
  for (let i = 0; i < salt.length; i += 1) {
    hash ^= salt.charCodeAt(i)
    hash = Math.imul(hash, 16777619) >>> 0
  }
  return hash >>> 0
}

function signed(rand: () => number, amp: number): number {
  return (rand() * 2 - 1) * amp
}

function stroke_segment(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rand: () => number,
  rough: number,
  bow: number,
  overshoot: number,
): string {
  const dx = x2 - x1
  const dy = y2 - y1
  const len = Math.hypot(dx, dy)
  if (len < 0.01) return ''

  const ux = dx / len
  const uy = dy / len
  const nx = -uy
  const ny = ux
  const ext = Math.min(overshoot, len * 0.12)
  const bowAmp = Math.min(2.2, len * 0.018) * bow
  const bowOffset = signed(rand, bowAmp)

  const sx = x1 - ux * ext + signed(rand, rough * 0.65)
  const sy = y1 - uy * ext + signed(rand, rough * 0.65)
  const ex = x2 + ux * ext + signed(rand, rough * 0.65)
  const ey = y2 + uy * ext + signed(rand, rough * 0.65)
  const mx = (sx + ex) / 2 + nx * bowOffset + signed(rand, rough * 0.4)
  const my = (sy + ey) / 2 + ny * bowOffset + signed(rand, rough * 0.4)

  return `M ${fmt(sx)} ${fmt(sy)} Q ${fmt(mx)} ${fmt(my)} ${fmt(ex)} ${fmt(ey)}`
}

/**
 * Generates an organic architectural hand-drawn line path from `(x1, y1)`
 * to `(x2, y2)`.
 */
export function sketchLine(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rand: () => number,
  opts?: SketchOptions,
): string {
  const cfg = resolve_sketch(opts)
  const primary = stroke_segment(
    x1,
    y1,
    x2,
    y2,
    rand,
    cfg.roughness,
    cfg.bowing,
    cfg.overshoot,
  )
  if (!cfg.doubleStroke) return primary

  const second = stroke_segment(
    x1,
    y1,
    x2,
    y2,
    rand,
    cfg.roughness * 0.85,
    cfg.bowing * 0.75,
    cfg.overshoot * 0.35,
  )
  return second ? `${primary} ${second}` : primary
}

/**
 * Generates an architectural hand-drawn rectangle with subtle corner
 * overshoot and optional double-pass ink lines.
 */
export function sketchRect(
  x: number,
  y: number,
  w: number,
  h: number,
  rand: () => number,
  opts?: SketchOptions,
): string {
  const x2 = x + w
  const y2 = y + h
  const edges: readonly (readonly [number, number, number, number])[] = [
    [x, y, x2, y],
    [x2, y, x2, y2],
    [x2, y2, x, y2],
    [x, y2, x, y],
  ]
  const parts: string[] = []
  for (const [ax, ay, bx, by] of edges) {
    const seg = sketchLine(ax, ay, bx, by, rand, opts)
    if (seg) parts.push(seg)
  }
  return parts.join(' ')
}

function sample_circle_points(
  cx: number,
  cy: number,
  r: number,
  rand: () => number,
  rough: number,
  angleOffset: number,
): Point[] {
  const steps = 12
  const pts: Point[] = []
  for (let i = 0; i < steps; i += 1) {
    const theta = angleOffset + (i / steps) * Math.PI * 2
    const radial = r + signed(rand, rough * 0.9)
    pts.push([cx + Math.cos(theta) * radial, cy + Math.sin(theta) * radial])
  }
  return pts
}

function circle_pass(
  cx: number,
  cy: number,
  r: number,
  rand: () => number,
  rough: number,
  angleOffset: number,
): string {
  const pts = sample_circle_points(cx, cy, r, rand, rough, angleOffset)
  const [first] = pts
  const last = pts.at(-1)
  if (!first || !last) return ''

  const segs: string[] = [
    `M ${fmt((last[0] + first[0]) / 2)} ${fmt((last[1] + first[1]) / 2)}`,
  ]
  for (let i = 0; i < pts.length; i += 1) {
    const cur = pts[i] as Point
    const next = pts[(i + 1) % pts.length] as Point
    segs.push(
      `Q ${fmt(cur[0])} ${fmt(cur[1])} ${fmt((cur[0] + next[0]) / 2)} ${fmt((cur[1] + next[1]) / 2)}`,
    )
  }
  segs.push('Z')
  return segs.join(' ')
}

/**
 * Generates an organic hand-drawn circle centered at `(cx, cy)` with radius
 * `r`.
 */
export function sketchCircle(
  cx: number,
  cy: number,
  r: number,
  rand: () => number,
  opts?: SketchOptions,
): string {
  const cfg = resolve_sketch(opts)
  const first = circle_pass(cx, cy, r, rand, cfg.roughness, rand() * 0.4)
  if (!cfg.doubleStroke) return first

  const second = circle_pass(
    cx,
    cy,
    r,
    rand,
    cfg.roughness * 0.75,
    Math.PI * 0.35 + rand() * 0.4,
  )
  return `${first} ${second}`
}

/**
 * Generates an organic hand-drawn polyline path through `points`.
 */
export function sketchPolyline(
  points: readonly Point[],
  rand: () => number,
  opts: SketchOptions = {},
): string {
  if (points.length < 2) return ''
  const lineOpts: SketchOptions = {
    overshoot: 0,
    doubleStroke: false,
    ...opts,
  }
  const segs: string[] = []
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i] as Point
    const b = points[i + 1] as Point
    const seg = sketchLine(a[0], a[1], b[0], b[1], rand, lineOpts)
    if (seg) segs.push(seg)
  }
  return segs.join(' ')
}

function clip_diagonal(
  offset: number,
  w: number,
  h: number,
): readonly [number, number, number, number] | undefined {
  const xStart = Math.max(0, offset - h)
  const yStart = offset - xStart
  const xEnd = Math.min(w, offset)
  const yEnd = offset - xEnd
  if (xEnd - xStart < 0.5 && yStart - yEnd < 0.5) return undefined
  return [xStart, yStart, xEnd, yEnd]
}

function hatch_stroke_at(
  x: number,
  y: number,
  w: number,
  h: number,
  offset: number,
  rand: () => number,
  cfg: _ResolvedSketch,
): string {
  const span = clip_diagonal(offset, w, h)
  if (!span) return ''
  const [sx, sy, ex, ey] = span
  return stroke_segment(
    x + sx,
    y + sy,
    x + ex,
    y + ey,
    rand,
    cfg.roughness * 0.7,
    cfg.bowing * 0.6,
    0,
  )
}

/**
 * Generates slanted architectural hand-drawn hatch strokes clipped inside
 * `(x, y, w, h)`.
 */
export function sketchHatch(
  x: number,
  y: number,
  w: number,
  h: number,
  rand: () => number,
  opts?: SketchOptions,
): string {
  if (w <= 0 || h <= 0) return ''
  const cfg = resolve_sketch(opts)
  const segs: string[] = []
  const limit = w + h
  for (let offset = cfg.hatchGap; offset < limit; offset += cfg.hatchGap) {
    const stroke = hatch_stroke_at(x, y, w, h, offset, rand, cfg)
    if (stroke) segs.push(stroke)
  }
  return segs.join(' ')
}
