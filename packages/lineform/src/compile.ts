/**
 * Unified Lineform compiler pipeline: DSL / Spec -> Analyze -> Layout +
 * Route -> Multi-variant SVG.
 */

import { analyzeLineform } from './analyze'
import { parseLineform } from './dsl'
import type {
  AnalyzedLineform,
  Diagnostic,
  LineformScene,
  LineformSpec,
} from './ir'
import { hasErrors } from './ir/diagnostics'
import { layoutLineform } from './layout'
import { renderScene } from './svg'
import type { RenderOptions } from './svg'

/**
 * Options configuring {@link compile} and {@link render}.
 */
export type Options = RenderOptions

/**
 * Full artifact bundle returned by {@link compile}.
 */
export interface Result {
  readonly spec: LineformSpec
  readonly analyzed: AnalyzedLineform
  readonly scene: LineformScene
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

function resolve_spec_input(input: string | LineformSpec): {
  readonly spec: LineformSpec
  readonly parseDiagnostics: readonly Diagnostic[]
} {
  if (typeof input === 'string') {
    const parsed = parseLineform(input)
    return { spec: parsed.spec, parseDiagnostics: parsed.diagnostics }
  }
  return { spec: input, parseDiagnostics: [] }
}

function apply_variant_override(
  analyzed: AnalyzedLineform,
  options: Options | undefined,
): AnalyzedLineform {
  const optVariant = options?.variant
  if (typeof optVariant === 'string') {
    return { ...analyzed, variant: optVariant }
  }
  if (optVariant?.showMarginTicks) {
    return { ...analyzed, variant: 'technical' }
  }
  return analyzed
}

function custom_theme_names(
  options: Options | undefined,
): ReadonlySet<string> | undefined {
  if (!options?.themes) return undefined
  return new Set(Object.keys(options.themes))
}

function is_scene_input(
  input: LineformScene | LineformSpec | string,
): input is LineformScene {
  return typeof input === 'object' && 'parts' in input
}

/**
 * Compiles either a Lineform DSL string or a structured {@link LineformSpec}
 * through the full parse -> analyze -> layout -> route -> SVG render
 * pipeline.
 */
export function compile(
  input: string | LineformSpec,
  options?: Options,
): Result {
  const { spec, parseDiagnostics } = resolve_spec_input(input)
  const analyzed = apply_variant_override(
    analyzeLineform(spec, parseDiagnostics, custom_theme_names(options)),
    options,
  )
  const scene = layoutLineform(analyzed)
  const diagnostics = dedupe_diagnostics([
    parseDiagnostics,
    analyzed.diagnostics,
    scene.diagnostics,
  ])
  const finalScene: LineformScene =
    diagnostics.length === scene.diagnostics.length
      ? scene
      : { ...scene, diagnostics }
  const svg = renderScene(finalScene, options)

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
 * Renders a laid-out {@link LineformScene}, structured {@link LineformSpec},
 * or Lineform DSL string directly into an accessible SVG string.
 */
export function render(
  input: LineformScene | LineformSpec | string,
  options?: Options,
): string {
  if (is_scene_input(input)) {
    return renderScene(input, options)
  }
  return compile(input, options).svg
}
