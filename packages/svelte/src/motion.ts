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
 * Options for {@link expandAndRotate}.
 */
export interface ExpandRotateParams {
  readonly rotateDeg?: number
  readonly duration?: number
  readonly startScale?: number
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
  duration: 260,
  startScale: 0.9,
}

function format_expand_rotate_css(
  t: number,
  startScale: number,
  rotateDeg: number,
): string {
  const scale = startScale + (1 - startScale) * t
  const angle = rotateDeg * t
  return `opacity: ${t}; transform: scale(${scale}) rotate(${angle}deg);`
}

/**
 * Unified, interruptible fullscreen expand-and-rotate transition that
 * interpolates opacity (`0 -> 1`), scale (`0.9 -> 1`), and rotation (`0deg
 * -> rotateDeg`) simultaneously in a single `transform` curve.
 */
export function expandAndRotate(
  _node: Element,
  params?: ExpandRotateParams,
): TransitionConfig {
  const opts = { ...DEFAULT_EXPAND_ROTATE, ...params }
  const duration = motionDuration(opts.duration)
  if (duration === 0) return { duration: 0 }
  return {
    duration,
    easing: cubicOut,
    css: (t) =>
      format_expand_rotate_css(t, opts.startScale, opts.rotateDeg),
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
