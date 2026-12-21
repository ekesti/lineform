import { cubicOut } from 'svelte/easing'
import type { TransitionConfig } from 'svelte/transition'

import { prefersReducedMotion } from './focus-trap'

/**
 * Viewport dimensions and portrait-rotation target computed synchronously
 * before opening fullscreen.
 */
export interface ViewportMetrics {
  readonly width: number
  readonly height: number
  readonly isPortrait: boolean
  readonly rotateDeg: number
}

/**
 * Options for {@link slideFade}.
 */
export interface SlideFadeParams {
  readonly duration?: number
  readonly y?: number
}

/**
 * Options for {@link captionSwap}.
 */
export interface CaptionSwapParams {
  readonly duration?: number
  readonly y?: number
}

/**
 * Viewport-relative bounding box used to FLIP-morph an expanded card from
 * and back to the original inline diagram's screen coordinates.
 */
export interface MorphRect {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/**
 * Computed FLIP offset and uniform start scale from an inline origin rect
 * to a target expanded card rect.
 */
export interface MorphDelta {
  readonly dx: number
  readonly dy: number
  readonly scale: number
}

/**
 * Options for {@link expandAndRotate}.
 */
export interface ExpandRotateParams {
  readonly rotateDeg?: number
  readonly duration?: number
  readonly startScale?: number
  readonly originRect?: MorphRect
  readonly getOriginRect?: () => MorphRect | undefined
}

/**
 * Options for {@link hudSlide}.
 */
export interface HudSlideParams {
  readonly duration?: number
  readonly y?: number
  readonly startScale?: number
}

interface _SlideBox {
  readonly height: number
  readonly paddingTop: number
  readonly paddingBottom: number
  readonly marginTop: number
  readonly marginBottom: number
  readonly borderTop: number
  readonly borderBottom: number
}

const ZERO_SLIDE_BOX: _SlideBox = {
  height: 0,
  paddingTop: 0,
  paddingBottom: 0,
  marginTop: 0,
  marginBottom: 0,
  borderTop: 0,
  borderBottom: 0,
}

function parse_px(value: string): number {
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function measure_slide_box(node: Element): _SlideBox {
  if (typeof globalThis.getComputedStyle !== 'function') {
    return ZERO_SLIDE_BOX
  }
  const style = globalThis.getComputedStyle(node)
  return {
    height: parse_px(style.height),
    paddingTop: parse_px(style.paddingTop),
    paddingBottom: parse_px(style.paddingBottom),
    marginTop: parse_px(style.marginTop),
    marginBottom: parse_px(style.marginBottom),
    borderTop: parse_px(style.borderTopWidth),
    borderBottom: parse_px(style.borderBottomWidth),
  }
}

/**
 * Returns `0` when the user prefers reduced motion, otherwise `ms`.
 */
export function motionDuration(ms: number): number {
  return prefersReducedMotion() ? 0 : ms
}

/**
 * Reads the current viewport dimensions and orientation synchronously.
 */
export function readViewportMetrics(): ViewportMetrics {
  const host = globalThis as unknown as {
    innerWidth?: number
    innerHeight?: number
  }
  const width = host.innerWidth ?? 1024
  const height = host.innerHeight ?? 768
  const isPortrait = height > width
  return { width, height, isPortrait, rotateDeg: isPortrait ? 90 : 0 }
}

/**
 * Editorial vertical slide + opacity + subtle translate transition for
 * control panels and inspector bars, honoring `prefers-reduced-motion`.
 */
export function slideFade(
  node: Element,
  { duration: rawDuration = 230, y = -4 }: SlideFadeParams = {},
): TransitionConfig {
  const duration = motionDuration(rawDuration)
  if (duration === 0) return { duration: 0 }
  const box = measure_slide_box(node)
  return {
    duration,
    easing: cubicOut,
    css: (t, u) =>
      [
        'overflow: hidden',
        `opacity: ${t}`,
        `height: ${t * box.height}px`,
        `padding-top: ${t * box.paddingTop}px`,
        `padding-bottom: ${t * box.paddingBottom}px`,
        `margin-top: ${t * box.marginTop}px`,
        `margin-bottom: ${t * box.marginBottom}px`,
        `border-top-width: ${t * box.borderTop}px`,
        `border-bottom-width: ${t * box.borderBottom}px`,
        `transform: translateY(${u * y}px)`,
      ].join('; '),
  }
}

/**
 * Smooth editorial cross-fade + subtle vertical glide for text captions,
 * HUD badges, and inspector body swaps.
 */
export function captionSwap(
  _node: Element,
  { duration: rawDuration = 210, y = 4 }: CaptionSwapParams = {},
): TransitionConfig {
  const duration = motionDuration(rawDuration)
  if (duration === 0) return { duration: 0 }
  return {
    duration,
    easing: cubicOut,
    css: (t, u) => `opacity: ${t}; transform: translateY(${u * y}px);`,
  }
}

/**
 * Subtle opacity fade for the fullscreen architectural grid backdrop.
 */
export function backdropFade(
  _node: Element,
  { duration: rawDuration = 220 }: { readonly duration?: number } = {},
): TransitionConfig {
  const duration = motionDuration(rawDuration)
  if (duration === 0) return { duration: 0 }
  return {
    duration,
    easing: cubicOut,
    css: (t) => `opacity: ${t};`,
  }
}

const DEFAULT_EXPAND_ROTATE = {
  rotateDeg: 0,
  duration: 280,
  startScale: 0.9,
}

const MIN_MORPH_SCALE = 0.25
const MAX_MORPH_SCALE = 0.96

function has_positive_size(rect: MorphRect | undefined): rect is MorphRect {
  return Boolean(rect && rect.width > 0 && rect.height > 0)
}

function read_node_rect(node: Element): MorphRect | undefined {
  if (typeof node.getBoundingClientRect !== 'function') return undefined
  const rect = node.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return undefined
  return {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
  }
}

/**
 * Computes the FLIP translation delta (`dx`, `dy`) and clamped uniform
 * scale needed to morph a target card smoothly from `origin`.
 */
export function computeMorphDelta(
  origin: MorphRect | undefined,
  target: MorphRect | undefined,
  fallbackScale = DEFAULT_EXPAND_ROTATE.startScale,
): MorphDelta {
  if (!has_positive_size(origin) || !has_positive_size(target)) {
    return { dx: 0, dy: 0, scale: fallbackScale }
  }
  const dx =
    origin.left + origin.width / 2 - (target.left + target.width / 2)
  const dy =
    origin.top + origin.height / 2 - (target.top + target.height / 2)
  const rawScale = Math.min(
    origin.width / target.width,
    origin.height / target.height,
  )
  const scale = Math.max(
    MIN_MORPH_SCALE,
    Math.min(MAX_MORPH_SCALE, rawScale),
  )
  return { dx, dy, scale }
}

function round_px(value: number): number {
  return Math.round(value * 100) / 100
}

function format_morph_transform(
  t: number,
  u: number,
  delta: MorphDelta,
  rotateDeg: number,
): string {
  const scale = delta.scale + (1 - delta.scale) * t
  const angle = rotateDeg * t
  if (delta.dx === 0 && delta.dy === 0) {
    return `scale(${scale}) rotate(${angle}deg)`
  }
  const tx = round_px(u * delta.dx)
  const ty = round_px(u * delta.dy)
  return `translate3d(${tx}px, ${ty}px, 0) scale(${scale}) rotate(${angle}deg)`
}

function format_expand_rotate_css(
  t: number,
  u: number,
  delta: MorphDelta,
  rotateDeg: number,
): string {
  const hasOrigin = delta.dx !== 0 || delta.dy !== 0
  const opacity = hasOrigin ? Math.min(1, t * 2.2) : t
  const transform = format_morph_transform(t, u, delta, rotateDeg)
  return `opacity: ${opacity}; transform: ${transform};`
}

/**
 * Unified, interruptible fullscreen morph transition that smoothly
 * interpolates position (from the original inline graph's bounding box),
 * scale, opacity, and optional portrait rotation in a single GPU
 * transform.
 */
export function expandAndRotate(
  node: Element,
  params?: ExpandRotateParams,
): TransitionConfig {
  const opts = { ...DEFAULT_EXPAND_ROTATE, ...params }
  const duration = motionDuration(opts.duration)
  if (duration === 0) return { duration: 0 }
  const origin = opts.getOriginRect?.() ?? opts.originRect
  const delta = computeMorphDelta(
    origin,
    read_node_rect(node),
    opts.startScale,
  )
  return {
    duration,
    easing: cubicOut,
    css: (t, u) => format_expand_rotate_css(t, u, delta, opts.rotateDeg),
  }
}

const DEFAULT_HUD_SLIDE = {
  duration: 220,
  y: -8,
  startScale: 0.97,
}

function format_hud_slide_css(
  t: number,
  u: number,
  y: number,
  startScale: number,
): string {
  const offset = Math.round(u * y * 1000) / 1000
  const scale =
    Math.round((startScale + (1 - startScale) * t) * 10000) / 10000
  return `opacity: ${t}; transform: translateY(${offset}px) scale(${scale});`
}

/**
 * Crisp floating HUD slide + subtle scale + opacity transition for
 * fullscreen badges and toolbars, honoring `prefers-reduced-motion`.
 */
export function hudSlide(
  _node: Element,
  params?: HudSlideParams,
): TransitionConfig {
  const opts = { ...DEFAULT_HUD_SLIDE, ...params }
  const duration = motionDuration(opts.duration)
  if (duration === 0) return { duration: 0 }
  return {
    duration,
    easing: cubicOut,
    css: (t, u) => format_hud_slide_css(t, u, opts.y, opts.startScale),
  }
}

const WHEEL_DELTA_LIMIT = 120
const WHEEL_SCROLL_SENSITIVITY = 0.0022
const WHEEL_PINCH_SENSITIVITY = 0.0055
const WHEEL_EXPONENT_LIMIT = 0.35

/**
 * Computes a smooth, clamped multiplicative zoom factor from a wheel
 * event's `deltaY`. Scroll up (`deltaY < 0`) zooms in (`> 1`), scroll down
 * (`deltaY > 0`) zooms out (`< 1`).
 */
export function wheelZoomFactor(deltaY: number, ctrlKey = false): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 1
  const clamped = Math.max(
    -WHEEL_DELTA_LIMIT,
    Math.min(WHEEL_DELTA_LIMIT, deltaY),
  )
  const sensitivity = ctrlKey
    ? WHEEL_PINCH_SENSITIVITY
    : WHEEL_SCROLL_SENSITIVITY
  const exponent = Math.max(
    -WHEEL_EXPONENT_LIMIT,
    Math.min(WHEEL_EXPONENT_LIMIT, -clamped * sensitivity),
  )
  return Math.exp(exponent)
}
