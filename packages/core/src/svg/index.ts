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
import {
  ISO_SLAB_RADIUS,
  ISO_STORE_LIFT_PX,
  ISO_STORE_MAX_RADIUS,
  isoCornerRadius,
  isoPartLiftPx,
  parsePlaneTransform,
  renderIsoExtrusion,
  renderIsoSlab,
  wrapIsoPlane,
} from './iso.ts'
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
import { renderGlyphText } from './text.ts'
import {
  BLUEPRINT_THEMES,
  BUILTIN_THEMES_CSS,
  createTheme,
  renderThemeCss,
  resolveTheme,
} from './themes.ts'
import {
  STYLE_VARIANTS,
  createVariant,
  resolveVariant,
} from './variants.ts'

export const SVG_MODULE_READY = true as const

export {
  BLUEPRINT_CSS,
  BLUEPRINT_THEMES,
  BUILTIN_THEMES_CSS,
  ISO_SLAB_RADIUS,
  ISO_STORE_LIFT_PX,
  ISO_STORE_MAX_RADIUS,
  STYLE_VARIANTS,
  createTheme,
  createVariant,
  escapeXml,
  fmt,
  formatAttrs,
  hashSeed,
  isoCornerRadius,
  isoPartLiftPx,
  mulberry32,
  parsePlaneTransform,
  renderGlyphText,
  renderIsoExtrusion,
  renderIsoSlab,
  renderPart,
  renderSvg,
  renderThemeCss,
  resolveTheme,
  resolveVariant,
  sanitizeHref,
  sanitizeIdPrefix,
  sketchCircle,
  sketchHatch,
  sketchLine,
  sketchPolyline,
  sketchRect,
  wrapIsoPlane,
}

export type { IsoExtrusionSpec } from './iso.ts'

export type { RenderSvgOptions } from './render.ts'
export type { ShapeRenderContext } from './shapes.ts'
export type { SketchOptions } from './sketch.ts'
export type { GlyphTextOptions } from './text.ts'
export type {
  BlueprintTheme,
  CreateThemeOverrides,
  ThemePalette,
} from './themes.ts'
export type { StyleVariantConfig } from './variants.ts'
