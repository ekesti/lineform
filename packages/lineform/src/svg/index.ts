/**
 * Public entrypoint for the framework-agnostic multi-variant Lineform SVG
 * renderer, deterministic sketch geometry engine, pluggable SVG asset
 * helpers, style variant registry, and CSS token sheet.
 */

import {
  CHROME_HEADER_H,
  computeArtRect,
  computeContentRect,
  computeIconSlot,
  hasWindowChrome,
  renderSvgAsset,
  resolveSvgAsset,
} from './assets'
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
  isUprightIsoPlane,
  isoCornerRadius,
  isoPartLiftPx,
  parsePlaneTransform,
  renderIsoExtrusion,
  renderIsoShadow,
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
  BUILTIN_THEMES_CSS,
  LINEFORM_THEMES,
  createTheme,
  renderThemeCss,
  resolveTheme,
} from './themes'
import { STYLE_VARIANTS, createVariant, resolveVariant } from './variants'

export const SVG_MODULE_READY = true as const

export {
  BUILTIN_THEMES_CSS,
  CHROME_HEADER_H,
  ISO_SLAB_RADIUS,
  ISO_STORE_LIFT_PX,
  ISO_STORE_MAX_RADIUS,
  LINEFORM_CSS,
  LINEFORM_THEMES,
  STYLE_VARIANTS,
  computeArtRect,
  computeContentRect,
  computeIconSlot,
  createTheme,
  createVariant,
  escapeXml,
  fmt,
  formatAttrs,
  hasWindowChrome,
  hashSeed,
  isUprightIsoPlane,
  isoCornerRadius,
  isoPartLiftPx,
  mulberry32,
  parsePlaneTransform,
  renderGlyphText,
  renderIsoExtrusion,
  renderIsoShadow,
  renderIsoSlab,
  renderPart,
  renderScene,
  renderSvgAsset,
  renderThemeCss,
  resolveSvgAsset,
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

export type { AssetResolvers, ResolvedSvgAsset } from './assets'
export type { IsoExtrusionSpec } from './iso'
export type { RenderOptions } from './render'
export type { ShapeRenderContext } from './shapes'
export type { SketchOptions } from './sketch'
export type { GlyphTextOptions, WordsRenderExtras } from './text'
export type {
  CreateThemeOverrides,
  LineformTheme,
  ThemePalette,
} from './themes'
export type { StyleVariantConfig } from './variants'
