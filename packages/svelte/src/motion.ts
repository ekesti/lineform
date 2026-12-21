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
 * Optional inner diagram dimensions so FLIP morphing aligns the diagram
 * inside the expanded card pixel-for-pixel with the inline origin rect.
 */
export interface MorphDeltaOptions {
  readonly fallbackScale?: number
  readonly diagramWidth?: number
  readonly diagramHeight?: number
  readonly headerHeight?: number
}

/**
 * Options for {@link expandAndRotate}.
 */
export interface ExpandRotateParams {
  readonly rotateDeg?: number
  readonly duration?: number
  readonly startScale?: number
  readonly direction?: 'in' | 'out'
  readonly originRect?: MorphRect
  readonly getOriginRect?: () => MorphRect | undefined
  readonly diagramWidth?: number
  readonly diagramHeight?: number
  readonly headerHeight?: number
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

function ease_out_quart(t: number): number {
  return 1 - (1 - t) ** 4
}

function ease_in_quart(t: number): number {
  return t ** 4
}

function resolve_quart_easing(direction: 'in' | 'out' | undefined) {
  return direction === 'out' ? ease_in_quart : ease_out_quart
}

/**
 * Smooth opacity fade for fullscreen scrims and card chrome layers, using
 * symmetric fast-takeoff / cushioned-settle easing on enter and exit.
 */
export function backdropFade(
  _node: Element,
  {
    duration: rawDuration = 240,
    direction,
  }: { readonly duration?: number; readonly direction?: 'in' | 'out' } = {},
): TransitionConfig {
  const duration = motionDuration(rawDuration)
  if (duration === 0) return { duration: 0 }
  return {
    duration,
    easing: resolve_quart_easing(direction),
    css: (t) => `opacity: ${t};`,
  }
}

const DEFAULT_EXPAND_ROTATE = {
  rotateDeg: 0,
  duration: 340,
  startScale: 0.9,
}

const MIN_MORPH_SCALE = 0.22
const MAX_MORPH_SCALE = 1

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

function positive_or(value: number | undefined, fallback: number): number {
  return value && value > 0 ? value : fallback
}

function normalize_morph_options(
  options: MorphDeltaOptions | number | undefined,
): MorphDeltaOptions {
  return typeof options === 'number'
    ? { fallbackScale: options }
    : (options ?? {})
}

/**
 * Computes the FLIP translation delta (`dx`, `dy`) and clamped uniform
 * scale needed to align the expanded card's inner diagram pixel-for-pixel
 * with `origin`.
 */
export function computeMorphDelta(
  origin: MorphRect | undefined,
  target: MorphRect | undefined,
  options?: MorphDeltaOptions | number,
): MorphDelta {
  const opts = normalize_morph_options(options)
  if (!has_positive_size(origin) || !has_positive_size(target)) {
    return {
      dx: 0,
      dy: 0,
      scale: opts.fallbackScale ?? DEFAULT_EXPAND_ROTATE.startScale,
    }
  }
  const refW = positive_or(opts.diagramWidth, target.width)
  const refH = positive_or(opts.diagramHeight, target.height)
  const rawScale = Math.min(origin.width / refW, origin.height / refH)
  const scale = Math.max(
    MIN_MORPH_SCALE,
    Math.min(MAX_MORPH_SCALE, rawScale),
  )
  const innerOffsetY = (opts.headerHeight ?? 0) / 2
  const dx =
    origin.left + origin.width / 2 - (target.left + target.width / 2)
  const dy =
    origin.top +
    origin.height / 2 -
    (target.top + target.height / 2 + innerOffsetY * scale)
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
  hasOrigin: boolean,
): string {
  const scale = delta.scale + (1 - delta.scale) * t
  const angle = rotateDeg * t
  if (!hasOrigin) {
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
  hasOrigin: boolean,
): string {
  const transform = format_morph_transform(
    t,
    u,
    delta,
    rotateDeg,
    hasOrigin,
  )
  if (hasOrigin) {
    return `transform: ${transform};`
  }
  return `opacity: ${t}; transform: ${transform};`
}

/**
 * Unified, interruptible fullscreen morph transition that smoothly
 * interpolates position (from the original inline graph's bounding box) and
 * scale with silky quartic deceleration on both open and close, keeping the
 * diagram itself opaque (`opacity: 1`) throughout the morph.
 */
export function expandAndRotate(
  node: Element,
  params?: ExpandRotateParams,
): TransitionConfig {
  const opts = { ...DEFAULT_EXPAND_ROTATE, ...params }
  const duration = motionDuration(opts.duration)
  if (duration === 0) return { duration: 0 }
  const origin = opts.getOriginRect?.() ?? opts.originRect
  const target = read_node_rect(node)
  const hasOrigin = has_positive_size(origin) && has_positive_size(target)
  const delta = computeMorphDelta(origin, target, {
    fallbackScale: opts.startScale,
    diagramWidth: opts.diagramWidth,
    diagramHeight: opts.diagramHeight,
    headerHeight: opts.headerHeight,
  })
  return {
    duration,
    easing: resolve_quart_easing(opts.direction),
    css: (t, u) =>
      format_expand_rotate_css(t, u, delta, opts.rotateDeg, hasOrigin),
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
