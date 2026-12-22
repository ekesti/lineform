/**
 * `@style` preset indexing, validation (`LF2010`), and ordered attribute
 * merging for nodes, containers, wires, dims, marks, and lane phases.
 */

import type {
  ColorValue,
  ContainerNodeSpec,
  Diagnostic,
  DimSpec,
  LanePhaseSpec,
  MarkSpec,
  NodeCommonSpec,
  ShapeNodeSpec,
  Span,
  StylePresetSpec,
  WireSpec,
} from '#src/ir'

import { resolveWireCurve, validateColorValue } from './fields'
import { findClosest } from './levenshtein'
import { getSubSpan } from './spans'

function emit_duplicate_style(
  diagnostics: Diagnostic[],
  style: StylePresetSpec,
  prev: StylePresetSpec,
): void {
  diagnostics.push({
    code: 'LF2010',
    severity: 'error',
    message: `duplicate style preset '${style.name}'`,
    span: style.span,
    related: prev.span
      ? [{ message: 'first defined here', span: prev.span }]
      : undefined,
  })
}

function sanitize_preset(
  style: StylePresetSpec,
  diagnostics: Diagnostic[],
): StylePresetSpec {
  const color = validateColorValue(
    style.color,
    'style color',
    diagnostics,
    style.span,
  )
  const curve = resolveWireCurve(style.curve, diagnostics, style.span)
  const { color: _c, curve: _v, ...rest } = style
  return {
    ...rest,
    ...(color !== undefined ? { color } : {}),
    ...(curve !== undefined ? { curve } : {}),
  }
}

/**
 * Indexes top-level `@style` preset declarations by name, reporting
 * duplicates via `LF2010` and validating preset color/curve values once.
 */
export function buildStyleMap(
  styles: readonly StylePresetSpec[] | undefined,
  diagnostics: Diagnostic[],
): ReadonlyMap<string, StylePresetSpec> {
  const map = new Map<string, StylePresetSpec>()
  for (const style of styles ?? []) {
    const prev = map.get(style.name)
    if (prev) emit_duplicate_style(diagnostics, style, prev)
    else map.set(style.name, sanitize_preset(style, diagnostics))
  }
  return map
}

function build_style_fix(
  name: string,
  suggestion: string | undefined,
  span: Span | undefined,
) {
  if (!suggestion || !span) return undefined
  return {
    message: `replace '${name}' with '${suggestion}'`,
    span,
    replacement: suggestion,
  }
}

function emit_unknown_style(
  name: string,
  styleMap: ReadonlyMap<string, StylePresetSpec>,
  diagnostics: Diagnostic[],
  diagSpan?: Span,
  fixSpan?: Span,
): void {
  const suggestion = findClosest(name, styleMap.keys())
  const hint = suggestion
    ? `did you mean '${suggestion}'?`
    : 'declare this style with a top-level `@style <name> { ... }` block'
  diagnostics.push({
    code: 'LF2010',
    severity: 'error',
    message: `unknown style preset '${name}'`,
    span: diagSpan,
    hint,
    fix: build_style_fix(name, suggestion, fixSpan),
  })
}

const STYLE_KEYS: readonly (keyof Omit<
  StylePresetSpec,
  'name' | 'span'
>)[] = [
  'color',
  'accent',
  'fill',
  'border',
  'badge',
  'style',
  'curve',
  'arrow',
  'align',
  'justify',
  'gap',
  'colGap',
  'rowGap',
  'padding',
  'layer',
  'portLabels',
  'depth',
  'wall',
  'shadow',
  'chrome',
  'mono',
  'radius',
  'divider',
  'mid',
  'start',
  'end',
]

function clear_overridden_color_accent(
  target: Record<string, unknown>,
  preset: StylePresetSpec,
): void {
  if (preset.color !== undefined && preset.accent === undefined) {
    delete target.accent
  }
  if (preset.accent === true && preset.color === undefined) {
    delete target.color
  }
}

function merge_preset_into(
  target: Record<string, unknown>,
  preset: StylePresetSpec,
): void {
  clear_overridden_color_accent(target, preset)
  for (const key of STYLE_KEYS) {
    const val = preset[key]
    if (val !== undefined) target[key] = val
  }
}

function resolve_style_item(
  name: string,
  index: number,
  styleMap: ReadonlyMap<string, StylePresetSpec>,
  diagnostics: Diagnostic[],
  specObj: object,
  fallbackSpan: Span | undefined,
  merged: Record<string, unknown>,
): void {
  const preset = styleMap.get(name)
  if (preset) {
    merge_preset_into(merged, preset)
    return
  }
  const itemSpan = getSubSpan(specObj, `use:${index}`)
  const diagSpan = itemSpan ?? getSubSpan(specObj, 'use', fallbackSpan)
  emit_unknown_style(name, styleMap, diagnostics, diagSpan, itemSpan)
}

/**
 * Resolves an element's `use=[...]` preset list in order, emitting `LF2010`
 * with a non-destructive Levenshtein fix suggestion when per-item sub-spans
 * (`use:<index>`) are present.
 */
export function resolveStylePresets(
  use: readonly string[] | undefined,
  styleMap: ReadonlyMap<string, StylePresetSpec>,
  diagnostics: Diagnostic[],
  specObj: object,
  fallbackSpan?: Span,
): Partial<StylePresetSpec> {
  if (!use?.length) return {}
  const merged: Record<string, unknown> = {}
  for (let i = 0; i < use.length; i += 1) {
    resolve_style_item(
      use[i]!,
      i,
      styleMap,
      diagnostics,
      specObj,
      fallbackSpan,
      merged,
    )
  }
  return merged as Partial<StylePresetSpec>
}

interface _Colorable {
  readonly color?: ColorValue
  readonly accent?: boolean
}

function pick_preset_color_accent(preset: Partial<StylePresetSpec>): {
  readonly color?: ColorValue
  readonly accent?: boolean
} {
  const out: { color?: ColorValue; accent?: boolean } = {}
  if (preset.color !== undefined) out.color = preset.color
  if (preset.accent !== undefined) out.accent = preset.accent
  return out
}

/**
 * Merges `color` and `accent` from a preset with explicit element
 * overrides, ensuring explicit `color` clears inherited `accent` and
 * explicit `accent` clears inherited `color`.
 */
export function mergeStyleColorAccent(
  preset: Partial<StylePresetSpec>,
  elem: _Colorable,
): { readonly color?: ColorValue; readonly accent?: boolean } {
  if (elem.color !== undefined) {
    return elem.accent !== undefined
      ? { color: elem.color, accent: elem.accent }
      : { color: elem.color }
  }
  if (elem.accent !== undefined) return { accent: elem.accent }
  return pick_preset_color_accent(preset)
}

function pick_defined<
  T extends object,
  K extends keyof T & keyof StylePresetSpec,
>(
  primary: T,
  fallback: Partial<StylePresetSpec>,
  keys: readonly K[],
): Partial<Pick<T, K>> {
  const out: Partial<Pick<T, K>> = {}
  for (const key of keys) {
    const val = primary[key] ?? (fallback[key] as T[K] | undefined)
    if (val !== undefined) out[key] = val
  }
  return out
}

const NODE_STYLE_KEYS = [
  'fill',
  'border',
  'badge',
  'align',
  'layer',
  'portLabels',
  'shadow',
  'chrome',
  'radius',
] as const

const SHAPE_STYLE_KEYS = ['depth', 'wall', 'mono', 'divider'] as const

const CONTAINER_STYLE_KEYS = [
  'justify',
  'gap',
  'colGap',
  'rowGap',
  'padding',
] as const

/**
 * Resolves style-merged common fields for a shape or container node.
 */
export function mergeNodeStyle(
  spec: NodeCommonSpec,
  preset: Partial<StylePresetSpec>,
) {
  return {
    ...mergeStyleColorAccent(preset, spec),
    ...pick_defined(spec, preset, NODE_STYLE_KEYS),
  }
}

const WIRE_STYLE_KEYS = [
  'style',
  'curve',
  'arrow',
  'mid',
  'start',
  'end',
  'layer',
] as const

/**
 * Resolves style-merged shape-specific fields (`depth`, `wall`, `mono`,
 * `divider`, plus `arrow` for `axis`).
 */
export function mergeShapeStyle(
  spec: ShapeNodeSpec,
  preset: Partial<StylePresetSpec>,
): Partial<
  Pick<ShapeNodeSpec, 'depth' | 'wall' | 'mono' | 'divider' | 'arrow'>
> {
  const base = pick_defined(spec, preset, SHAPE_STYLE_KEYS)
  const arrow =
    spec.shape === 'axis' ? (spec.arrow ?? preset.arrow) : spec.arrow
  return arrow !== undefined ? { ...base, arrow } : base
}

/**
 * Resolves style-merged layout fields for a container node.
 */
export function mergeContainerStyle(
  spec: ContainerNodeSpec,
  preset: Partial<StylePresetSpec>,
) {
  return pick_defined(spec, preset, CONTAINER_STYLE_KEYS)
}

/**
 * Resolves style-merged visual fields for a wire.
 */
export function mergeWireStyle(
  wire: WireSpec,
  preset: Partial<StylePresetSpec>,
) {
  return {
    ...mergeStyleColorAccent(preset, wire),
    ...pick_defined(wire, preset, WIRE_STYLE_KEYS),
  }
}

/**
 * Resolves style-merged visual fields for a dim, mark, or lane phase.
 */
export function mergeAnnotationStyle(
  item: DimSpec | MarkSpec | LanePhaseSpec,
  preset: Partial<StylePresetSpec>,
) {
  return {
    ...mergeStyleColorAccent(preset, item),
    layer: item.layer ?? preset.layer,
  }
}
