/**
 * Unified Blueprint compiler pipeline: DSL / Spec -> Analyze -> Layout +
 * Route -> Multi-variant SVG.
 */

import { analyzeBlueprint } from './analyze'
import { parseBlueprint } from './dsl'
import type { InteractionSnapshot } from './interact'
import type {
  AnalyzedBlueprint,
  BlueprintScene,
  BlueprintSpec,
  ColorValue,
  Diagnostic,
  Variant,
} from './ir'
import { hasErrors } from './ir/diagnostics'
import { layoutBlueprint } from './layout'
import { renderSvg } from './svg'
import type {
  BlueprintTheme,
  RenderSvgOptions,
  StyleVariantConfig,
} from './svg'

/**
 * Options configuring {@link compileBlueprint} and
 * {@link compileBlueprintSvg}.
 */
export interface CompileOptions {
  /**
   * Optional visual variant override (preset name or custom config).
   */
  readonly variant?: Variant | StyleVariantConfig
  /**
   * Optional ANSI color theme override (built-in name or custom theme key).
   */
  readonly theme?: string
  /**
   * Optional diagram-level accent color override (ANSI name or CSS color).
   */
  readonly accent?: ColorValue
  /**
   * Custom themes registered for this compilation, keyed by theme name.
   */
  readonly customThemes?: Readonly<Record<string, BlueprintTheme>>
  /**
   * Unique `<defs>` ID prefix preventing collisions across multiple
   * diagrams on the same page.
   */
  readonly idPrefix?: string
  /**
   * Embeds `BLUEPRINT_CSS` inside `<style>` for standalone SVG export.
   */
  readonly inlineStyles?: boolean
  /**
   * Optional interaction snapshot for SSR or static highlight/step exports.
   */
  readonly activeState?: InteractionSnapshot
  /**
   * Extra CSS class names appended to the root `<svg>` element.
   */
  readonly className?: string
  /**
   * Adds `.is-armed` for scroll-reveal draw-in choreography.
   */
  readonly armed?: boolean
  /**
   * Adds `.is-live` to activate animations immediately.
   */
  readonly live?: boolean
}

/**
 * Full artifact bundle returned by {@link compileBlueprint}.
 */
export interface CompileResult {
  readonly spec: BlueprintSpec
  readonly analyzed: AnalyzedBlueprint
  readonly scene: BlueprintScene
  readonly svg: string
  readonly diagnostics: readonly Diagnostic[]
  readonly ok: boolean
}

function diagnostic_key(diag: Diagnostic): string {
  const start = diag.span?.start.offset ?? -1
  const end = diag.span?.end.offset ?? -1
  return `${diag.code}|${diag.severity}|${start}:${end}|${diag.message}`
}

function dedupe_diagnostics(
  groups: readonly (readonly Diagnostic[])[],
): readonly Diagnostic[] {
  const seen = new Set<string>()
  const merged: Diagnostic[] = []
  for (const list of groups) {
    for (const diag of list) {
      const key = diagnostic_key(diag)
      if (!seen.has(key)) {
        seen.add(key)
        merged.push(diag)
      }
    }
  }
  return merged
}

function resolve_spec_input(input: string | BlueprintSpec): {
  readonly spec: BlueprintSpec
  readonly parseDiagnostics: readonly Diagnostic[]
} {
  if (typeof input === 'string') {
    const parsed = parseBlueprint(input)
    return { spec: parsed.spec, parseDiagnostics: parsed.diagnostics }
  }
  return { spec: input, parseDiagnostics: [] }
}

function to_render_options(
  options: CompileOptions | undefined,
): RenderSvgOptions {
  if (!options) return {}
  return options
}

function apply_variant_override(
  analyzed: AnalyzedBlueprint,
  options: CompileOptions | undefined,
): AnalyzedBlueprint {
  const optVariant = options?.variant
  if (typeof optVariant === 'string') {
    return { ...analyzed, variant: optVariant }
  }
  if (optVariant?.showMarginTicks) {
    return { ...analyzed, variant: 'technical' }
  }
  return analyzed
}

/**
 * Compiles either a Blueprint DSL string or a structured
 * {@link BlueprintSpec} through the full parse -> analyze -> layout -> route
 * -> SVG render pipeline.
 *
 * @param input Blueprint DSL source or structured spec object.
 * @param options Optional variant, `<defs>` prefix, inline CSS, and SSR
 *   interaction state settings.
 *
 * @returns Full compilation result including IR, scene, SVG, diagnostics,
 *   and error-free `ok` flag.
 */
function custom_theme_names(
  options: CompileOptions | undefined,
): ReadonlySet<string> | undefined {
  if (!options?.customThemes) return undefined
  return new Set(Object.keys(options.customThemes))
}

export function compileBlueprint(
  input: string | BlueprintSpec,
  options?: CompileOptions,
): CompileResult {
  const { spec, parseDiagnostics } = resolve_spec_input(input)
  const analyzed = apply_variant_override(
    analyzeBlueprint(spec, parseDiagnostics, custom_theme_names(options)),
    options,
  )
  const scene = layoutBlueprint(analyzed)
  const diagnostics = dedupe_diagnostics([
    parseDiagnostics,
    analyzed.diagnostics,
    scene.diagnostics,
  ])
  const finalScene: BlueprintScene =
    diagnostics.length === scene.diagnostics.length
      ? scene
      : { ...scene, diagnostics }
  const svg = renderSvg(finalScene, to_render_options(options))

  return {
    spec,
    analyzed,
    scene: finalScene,
    svg,
    diagnostics,
    ok: !hasErrors(diagnostics),
  }
}

/**
 * Convenience wrapper compiling a Blueprint DSL string or
 * {@link BlueprintSpec} directly into a rendered SVG string.
 *
 * @param input Blueprint DSL source or structured spec object.
 * @param options Optional rendering and variant configuration.
 *
 * @returns Rendered SVG markup string.
 */
export function compileBlueprintSvg(
  input: string | BlueprintSpec,
  options?: CompileOptions,
): string {
  return compileBlueprint(input, options).svg
}
