/**
 * Public entrypoint for the framework-agnostic multi-variant Lineform SVG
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
import { renderScene } from './render'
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
import { LINEFORM_CSS } from './styles'
import { renderGlyphText } from './text'
import {
  LINEFORM_THEMES,
  BUILTIN_THEMES_CSS,
  createTheme,
  renderThemeCss,
  resolveTheme,
} from './themes'
import { STYLE_VARIANTS, createVariant, resolveVariant } from './variants'

export const SVG_MODULE_READY = true as const

export {
  LINEFORM_CSS,
  LINEFORM_THEMES,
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
  renderScene,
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

export type { RenderOptions } from './render'
export type { ShapeRenderContext } from './shapes'
export type { SketchOptions } from './sketch'
export type { GlyphTextOptions } from './text'
export type {
  LineformTheme,
  CreateThemeOverrides,
  ThemePalette,
} from './themes'
export type { StyleVariantConfig } from './variants'
