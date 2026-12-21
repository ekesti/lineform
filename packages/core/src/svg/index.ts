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
} from './escape'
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
} from './iso'
import { renderSvg } from './render'
import { renderPart } from './shapes'
import {
  hashSeed,
  mulberry32,
  sketchCircle,
  sketchHatch,
  sketchLine,
  sketchPolyline,
  sketchRect,
} from './sketch'
import { BLUEPRINT_CSS } from './styles'
import { renderGlyphText } from './text'
import {
  BLUEPRINT_THEMES,
  BUILTIN_THEMES_CSS,
  createTheme,
  renderThemeCss,
  resolveTheme,
} from './themes'
import { STYLE_VARIANTS, createVariant, resolveVariant } from './variants'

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

export type { IsoExtrusionSpec } from './iso'

export type { RenderSvgOptions } from './render'
export type { ShapeRenderContext } from './shapes'
export type { SketchOptions } from './sketch'
export type { GlyphTextOptions } from './text'
export type {
  BlueprintTheme,
  CreateThemeOverrides,
  ThemePalette,
} from './themes'
export type { StyleVariantConfig } from './variants'
