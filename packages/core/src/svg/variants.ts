/**
 * Extensible style variant registry defining the 4 curated Blueprint visual
 * themes (`draft`, `sketch`, `technical`, `minimal`).
 */

import type { Variant } from '../ir/spec.ts'

/**
 * Visual configuration controlling paper background, drafting ticks, stroke
 * language, hand-drawn wobble, and typography.
 */
export interface StyleVariantConfig {
  readonly name: Variant | (string & {})
  readonly showGridPaper: boolean
  readonly showMarginTicks: boolean
  readonly cornerRadius: number
  readonly strokeWidth: number
  readonly handDrawn: boolean
  readonly dashArray: string
  readonly fontFamily: string
  readonly monoFontFamily: string
}

const SANS_STACK = 'var(--bp-font, ui-sans-serif, system-ui, sans-serif)'
const MONO_STACK =
  'var(--bp-mono, ui-monospace, SFMono-Regular, Menlo, monospace)'

/**
 * Curated built-in Blueprint style variants.
 */
export const STYLE_VARIANTS: Readonly<Record<Variant, StyleVariantConfig>> =
  {
    draft: {
      name: 'draft',
      showGridPaper: true,
      showMarginTicks: false,
      cornerRadius: 3,
      strokeWidth: 1.25,
      handDrawn: false,
      dashArray: '4 3',
      fontFamily: SANS_STACK,
      monoFontFamily: MONO_STACK,
    },
    sketch: {
      name: 'sketch',
      showGridPaper: true,
      showMarginTicks: false,
      cornerRadius: 4,
      strokeWidth: 1.35,
      handDrawn: true,
      dashArray: '5 4',
      fontFamily: SANS_STACK,
      monoFontFamily: MONO_STACK,
    },
    technical: {
      name: 'technical',
      showGridPaper: true,
      showMarginTicks: true,
      cornerRadius: 0,
      strokeWidth: 1.1,
      handDrawn: false,
      dashArray: '6 2 1.5 2',
      fontFamily: MONO_STACK,
      monoFontFamily: MONO_STACK,
    },
    minimal: {
      name: 'minimal',
      showGridPaper: false,
      showMarginTicks: false,
      cornerRadius: 8,
      strokeWidth: 1.15,
      handDrawn: false,
      dashArray: '4 4',
      fontFamily: SANS_STACK,
      monoFontFamily: MONO_STACK,
    },
  }

/**
 * Resolves a variant name or custom {@link StyleVariantConfig} against the
 * built-in registry, falling back to `fallback` (default `'draft'`).
 */
export function resolveVariant(
  variant: Variant | StyleVariantConfig | undefined,
  fallback: Variant = 'draft',
): StyleVariantConfig {
  if (variant === undefined) return STYLE_VARIANTS[fallback]
  if (typeof variant === 'string') return STYLE_VARIANTS[variant]
  return variant
}

/**
 * Creates a custom style variant by extending one of the built-in presets.
 */
export function createVariant(
  base: Variant,
  overrides: Partial<StyleVariantConfig>,
): StyleVariantConfig {
  return { ...STYLE_VARIANTS[base], ...overrides }
}
