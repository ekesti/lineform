/**
 * Public entrypoint for the framework-agnostic multi-variant Blueprint SVG
 * renderer, deterministic sketch geometry engine, style variant registry,
 * and CSS token sheet.
 */

import {
  escapeXml,
  fmt,
  formatAttrs,
  sanitizeHref,
  sanitizeIdPrefix,
} from './escape.ts'
import { renderSvg } from './render.ts'
import { renderPart } from './shapes.ts'
import {
  hashSeed,
  mulberry32,
  sketchCircle,
  sketchHatch,
  sketchLine,
  sketchPolyline,
  sketchRect,
} from './sketch.ts'
import { BLUEPRINT_CSS } from './styles.ts'
import { resolveTone, toneClass } from './tone.ts'
import {
  STYLE_VARIANTS,
  createVariant,
  resolveVariant,
} from './variants.ts'

export const SVG_MODULE_READY = true as const

export {
  BLUEPRINT_CSS,
  STYLE_VARIANTS,
  createVariant,
  escapeXml,
  fmt,
  formatAttrs,
  hashSeed,
  mulberry32,
  renderPart,
  renderSvg,
  resolveTone,
  resolveVariant,
  sanitizeHref,
  sanitizeIdPrefix,
  sketchCircle,
  sketchHatch,
  sketchLine,
  sketchPolyline,
  sketchRect,
  toneClass,
}

export type { RenderSvgOptions } from './render.ts'
export type { ShapeRenderContext } from './shapes.ts'
export type { SketchOptions } from './sketch.ts'
export type { StyleVariantConfig } from './variants.ts'
