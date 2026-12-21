/**
 * Pure pan and zoom viewport state and coordinate transforms for
 * interactive Blueprint stages.
 */

import type { Point, Rect } from '../ir'

export const DEFAULT_MIN_SCALE = 0.25
export const DEFAULT_MAX_SCALE = 4
export const DEFAULT_ZOOM_FACTOR = 1.25

/**
 * Pure 2D pan/zoom viewport transform with clamping bounds.
 */
export interface ViewportState {
  readonly scale: number
  readonly tx: number
  readonly ty: number
  readonly minScale: number
  readonly maxScale: number
}

/**
 * Optional initialization overrides for {@link createViewport}.
 */
export interface ViewportOptions {
  readonly scale?: number
  readonly tx?: number
  readonly ty?: number
  readonly minScale?: number
  readonly maxScale?: number
}

/**
 * Width and height dimensions in pixels.
 */
export interface BoxSize {
  readonly width: number
  readonly height: number
}

function round_coord(value: number): number {
  return Math.round(value * 1000) / 1000
}

/**
 * Clamps `scale` within `[minScale, maxScale]`.
 */
export function clampScale(
  scale: number,
  minScale: number,
  maxScale: number,
): number {
  if (scale < minScale) return minScale
  if (scale > maxScale) return maxScale
  return scale
}

const DEFAULT_VIEWPORT: ViewportState = {
  scale: 1,
  tx: 0,
  ty: 0,
  minScale: DEFAULT_MIN_SCALE,
  maxScale: DEFAULT_MAX_SCALE,
}

/**
 * Creates a normalized {@link ViewportState}.
 */
export function createViewport(options?: ViewportOptions): ViewportState {
  const merged = { ...DEFAULT_VIEWPORT, ...options }
  const minScale = Math.max(0.05, merged.minScale)
  const maxScale = Math.max(minScale, merged.maxScale)
  return {
    scale: clampScale(merged.scale, minScale, maxScale),
    tx: merged.tx,
    ty: merged.ty,
    minScale,
    maxScale,
  }
}

/**
 * Zooms to `nextScale` while keeping `(anchorX, anchorY)` fixed in viewport
 * coordinates.
 */
export function zoomAt(
  vp: ViewportState,
  nextScale: number,
  anchorX = 0,
  anchorY = 0,
): ViewportState {
  const scale = clampScale(nextScale, vp.minScale, vp.maxScale)
  const ratio = scale / vp.scale
  const tx = round_coord(anchorX - (anchorX - vp.tx) * ratio)
  const ty = round_coord(anchorY - (anchorY - vp.ty) * ratio)
  return { ...vp, scale: round_coord(scale), tx, ty }
}

/**
 * Zooms in by `factor` (default `1.25`) around an optional `anchor` point.
 */
export function zoomIn(
  vp: ViewportState,
  factor = DEFAULT_ZOOM_FACTOR,
  anchor?: Point,
): ViewportState {
  const safeFactor = factor > 0 ? factor : DEFAULT_ZOOM_FACTOR
  const ax = anchor ? anchor[0] : 0
  const ay = anchor ? anchor[1] : 0
  return zoomAt(vp, vp.scale * safeFactor, ax, ay)
}

/**
 * Zooms out by `factor` (default `1.25`) around an optional `anchor` point.
 */
export function zoomOut(
  vp: ViewportState,
  factor = DEFAULT_ZOOM_FACTOR,
  anchor?: Point,
): ViewportState {
  const safeFactor = factor > 0 ? factor : DEFAULT_ZOOM_FACTOR
  const ax = anchor ? anchor[0] : 0
  const ay = anchor ? anchor[1] : 0
  return zoomAt(vp, vp.scale / safeFactor, ax, ay)
}

/**
 * Translates the viewport by `(dx, dy)` pixels.
 */
export function panBy(
  vp: ViewportState,
  dx: number,
  dy: number,
): ViewportState {
  return {
    ...vp,
    tx: round_coord(vp.tx + dx),
    ty: round_coord(vp.ty + dy),
  }
}

function normalize_box(content: Rect | BoxSize): Rect {
  if ('w' in content) return content
  return { x: 0, y: 0, w: content.width, h: content.height }
}

/**
 * Fits `content` cleanly inside `container` with optional `padding` while
 * honoring the viewport's scale bounds.
 */
export function fitToBox(
  vp: ViewportState,
  content: Rect | BoxSize,
  container: BoxSize,
  padding = 16,
): ViewportState {
  const box = normalize_box(content)
  if (box.w <= 0 || box.h <= 0) return resetViewport(vp)

  const availW = Math.max(1, container.width - padding * 2)
  const availH = Math.max(1, container.height - padding * 2)
  const rawScale = Math.min(availW / box.w, availH / box.h)
  const scale = round_coord(clampScale(rawScale, vp.minScale, vp.maxScale))
  const tx = round_coord(
    (container.width - box.w * scale) / 2 - box.x * scale,
  )
  const ty = round_coord(
    (container.height - box.h * scale) / 2 - box.y * scale,
  )

  return { ...vp, scale, tx, ty }
}

/**
 * Resets zoom and translation back to identity while preserving bounds.
 */
export function resetViewport(vp: ViewportState): ViewportState {
  return { ...vp, scale: 1, tx: 0, ty: 0 }
}

/**
 * Returns `true` when the viewport is at identity (`scale === 1`, `tx ===
 * 0`, `ty === 0`).
 */
export function isIdentityViewport(vp: ViewportState): boolean {
  return vp.scale === 1 && vp.tx === 0 && vp.ty === 0
}

/**
 * Formats a {@link ViewportState} as an SVG `transform` attribute value.
 */
export function viewportTransform(vp: ViewportState): string {
  return `translate(${round_coord(vp.tx)} ${round_coord(vp.ty)}) scale(${round_coord(vp.scale)})`
}
