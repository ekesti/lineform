/**
 * Semantic validation for structured `record`/`packet` fields, auto-field
 * ports, ANSI/custom colors, themes, wire curves, and `start`/`end`
 * state-machine markers.
 */

import {
  BUILTIN_THEME_SET,
  COLOR_ALIASES,
  COLOR_NAMES,
  isSafeSvgPath,
  isSafeViewBox,
  isValidColorValue,
} from '#src/ir'
import type {
  AxisDir,
  ChromeStyle,
  ColorValue,
  Diagnostic,
  FieldEntry,
  GridMode,
  GridSpec,
  IsoPlane,
  RadiusStyle,
  ResolvedPortSpec,
  ShadowStyle,
  ShapeNodeSpec,
  Span,
  StateKind,
  SymbolDef,
  WallStyle,
  WireCurve,
  WireEndMarker,
  WireMidMarker,
} from '#src/ir'

import { findClosest } from './levenshtein'

const VALID_CURVES: ReadonlySet<WireCurve> = new Set(['ortho', 'smooth'])

const VALID_STATES: ReadonlySet<StateKind> = new Set([
  'initial',
  'terminal',
])

const VALID_GRID_MODES: ReadonlySet<GridMode> = new Set([
  'plan',
  'iso',
  'none',
])

const VALID_ISO_PLANES: ReadonlySet<IsoPlane> = new Set(['xy', 'xz', 'yz'])

const VALID_WALL_STYLES: ReadonlySet<WallStyle> = new Set([
  'solid',
  'dots',
  'layered',
])

const VALID_SHADOW_STYLES: ReadonlySet<ShadowStyle> = new Set([
  'none',
  'dots',
  'soft',
])

const VALID_CHROME_STYLES: ReadonlySet<ChromeStyle> = new Set([
  'none',
  'window',
])

const VALID_RADIUS_NAMES: ReadonlySet<'default' | 'sharp' | 'pill'> =
  new Set(['default', 'sharp', 'pill'])

const VALID_AXIS_DIRS: ReadonlySet<AxisDir> = new Set(['lr', 'tb'])

const VALID_WIRE_MID: ReadonlySet<WireMidMarker> = new Set([
  'dot',
  'chevron',
])

const VALID_WIRE_END: ReadonlySet<WireEndMarker> = new Set([
  'none',
  'arrow',
  'dot',
])

function build_enum_fix(
  raw: string,
  suggestion: string | undefined,
  span: Span | undefined,
) {
  if (!suggestion || !span) return undefined
  return {
    message: `replace '${raw}' with '${suggestion}'`,
    span,
    replacement: suggestion,
  }
}

function validate_enum<T extends string>(
  raw: string | undefined,
  allowed: ReadonlySet<T>,
  label: string,
  diagnostics: Diagnostic[],
  span?: Span,
): T | undefined {
  if (raw === undefined || allowed.has(raw as T)) {
    return raw as T | undefined
  }
  const suggestion = findClosest(raw, allowed)
  const hint = suggestion
    ? `did you mean '${suggestion}'?`
    : `expected one of: ${[...allowed].join(', ')}`
  diagnostics.push({
    code: 'LF2008',
    severity: 'error',
    message: `invalid ${label} '${raw}'`,
    span,
    hint,
    fix: build_enum_fix(raw, suggestion, span),
  })
  return undefined
}

function suggest_color(raw: string): string | undefined {
  const lower = raw.trim().toLowerCase()
  return COLOR_ALIASES[lower] ?? findClosest(lower, COLOR_NAMES)
}

/**
 * Validates a {@link ColorValue} against ANSI names, `'accent'`, or safe CSS
 * color literals, emitting `LF2008` with a suggestion on mismatch.
 */
export function validateColorValue(
  rawColor: ColorValue | undefined,
  label: string,
  diagnostics: Diagnostic[],
  span?: Span,
): ColorValue | undefined {
  if (rawColor === undefined) return undefined
  if (isValidColorValue(rawColor)) return rawColor.trim()
  const suggestion = suggest_color(rawColor)
  const hint = suggestion
    ? `did you mean '${suggestion}'?`
    : 'expected an ANSI color (black, red, green, yellow, blue, magenta, cyan, white), \'accent\', or a safe CSS color literal (e.g. "#e06c75")'
  diagnostics.push({
    code: 'LF2008',
    severity: 'error',
    message: `invalid ${label} '${rawColor}'`,
    span,
    hint,
    fix: build_enum_fix(rawColor, suggestion, span),
  })
  return undefined
}

/**
 * Validates an optional {@link ColorValue} and normalizes it with the
 * `accent` boolean shorthand flag.
 */
export function resolveColorAndAccent(
  rawColor: ColorValue | undefined,
  rawAccent: boolean | undefined,
  diagnostics: Diagnostic[],
  span?: Span,
): { readonly color?: ColorValue; readonly accent: boolean } {
  const validColor = validateColorValue(
    rawColor,
    'color',
    diagnostics,
    span,
  )
  const color = validColor ?? (rawAccent ? 'accent' : undefined)
  const accent = rawAccent ?? validColor === 'accent'
  return color !== undefined ? { color, accent } : { accent }
}

function build_allowed_themes(
  customThemeNames: ReadonlySet<string> | undefined,
): ReadonlySet<string> {
  if (!customThemeNames) return BUILTIN_THEME_SET as ReadonlySet<string>
  return new Set<string>([...BUILTIN_THEME_SET, ...customThemeNames])
}

/**
 * Validates an optional diagram `theme` name against built-in themes and
 * any registered custom themes.
 */
export function validateThemeName(
  rawTheme: string | undefined,
  customThemeNames: ReadonlySet<string> | undefined,
  diagnostics: Diagnostic[],
  span?: Span,
): string | undefined {
  if (rawTheme === undefined) return undefined
  const allowed = build_allowed_themes(customThemeNames)
  return validate_enum(rawTheme, allowed, 'theme', diagnostics, span)
}

/**
 * Validates an optional {@link WireCurve} (`'ortho' | 'smooth'`).
 */
export function resolveWireCurve(
  rawCurve: WireCurve | undefined,
  diagnostics: Diagnostic[],
  span?: Span,
): WireCurve | undefined {
  return validate_enum(
    rawCurve,
    VALID_CURVES,
    'wire curve',
    diagnostics,
    span,
  )
}

/**
 * Validates an optional {@link StateKind} (`'initial' | 'terminal'`).
 */
export function resolveStateKind(
  rawState: StateKind | undefined,
  diagnostics: Diagnostic[],
  span?: Span,
): StateKind | undefined {
  return validate_enum(rawState, VALID_STATES, 'state', diagnostics, span)
}

/**
 * Validates an optional {@link GridSpec} from programmatic TS specs.
 */
export function validateGridSpec(
  grid: GridSpec | undefined,
  diagnostics: Diagnostic[],
): GridSpec | undefined {
  if (!grid) return undefined
  const mode = validate_enum(
    grid.mode,
    VALID_GRID_MODES,
    'grid mode',
    diagnostics,
  )
  if (!mode) return undefined
  return grid.dashed ? { mode, dashed: true } : { mode }
}

function validate_one_symbol(
  def: SymbolDef,
  diagnostics: Diagnostic[],
): SymbolDef | undefined {
  if (!isSafeSvgPath(def.path)) {
    diagnostics.push({
      code: 'LF1016',
      severity: 'error',
      message: `unsafe SVG path data in @symbol '${def.name}'`,
      span: def.span,
      hint: 'only SVG path commands (M, L, H, V, C, S, Q, T, A, Z) and numeric coordinates are allowed',
    })
    return undefined
  }
  if (def.viewBox !== undefined && !isSafeViewBox(def.viewBox)) {
    diagnostics.push({
      code: 'LF1016',
      severity: 'error',
      message: `invalid view_box '${def.viewBox}' in @symbol '${def.name}'`,
      span: def.span,
      hint: 'expected four numbers such as "0 0 24 24"',
    })
    return undefined
  }
  return def
}

/**
 * Validates all `@symbol` entries (including programmatic TS specs),
 * emitting `LF1016` for unsafe SVG path data or invalid `viewBox` strings.
 */
export function validateSymbols(
  symbols: Readonly<Record<string, SymbolDef>> | undefined,
  diagnostics: Diagnostic[],
): Readonly<Record<string, SymbolDef>> | undefined {
  if (!symbols) return undefined
  const out: Record<string, SymbolDef> = {}
  for (const [key, def] of Object.entries(symbols)) {
    const valid = validate_one_symbol(def, diagnostics)
    if (valid) out[key] = valid
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/**
 * Validates an optional positive finite number (`depth`, `step`, `length`),
 * emitting `LF2008` when non-positive or non-finite.
 */
export function validatePositiveNumber(
  value: number | undefined,
  label: string,
  diagnostics: Diagnostic[],
  span?: Span,
): number | undefined {
  if (value === undefined) return undefined
  if (Number.isFinite(value) && value > 0) return value
  diagnostics.push({
    code: 'LF2008',
    severity: 'error',
    message: `invalid ${label} '${value}': expected a positive number`,
    span,
  })
  return undefined
}

/**
 * Validates an optional {@link RadiusStyle} (`'default' | 'sharp' | 'pill'`
 * or a non-negative finite number).
 */
export function validateRadius(
  value: RadiusStyle | undefined,
  diagnostics: Diagnostic[],
  span?: Span,
): RadiusStyle | undefined {
  if (value === undefined) return undefined
  if (typeof value === 'string') {
    return validate_enum(
      value,
      VALID_RADIUS_NAMES,
      'radius',
      diagnostics,
      span,
    )
  }
  if (Number.isFinite(value) && value >= 0) return value
  diagnostics.push({
    code: 'LF2008',
    severity: 'error',
    message: `invalid radius '${value}': expected default, sharp, pill, or a non-negative number`,
    span,
  })
  return undefined
}

/**
 * Validates an optional {@link IsoPlane} (`'xy' | 'xz' | 'yz'`).
 */
export function validateIsoPlane(
  value: IsoPlane | undefined,
  diagnostics: Diagnostic[],
  span?: Span,
): IsoPlane | undefined {
  return validate_enum(value, VALID_ISO_PLANES, 'plane', diagnostics, span)
}

/**
 * Validates an optional {@link WallStyle} (`'solid' | 'dots' | 'layered'`).
 */
export function validateWallStyle(
  value: WallStyle | undefined,
  diagnostics: Diagnostic[],
  span?: Span,
): WallStyle | undefined {
  return validate_enum(value, VALID_WALL_STYLES, 'wall', diagnostics, span)
}

/**
 * Validates an optional {@link ShadowStyle} (`'none' | 'dots' | 'soft'`).
 */
export function validateShadowStyle(
  value: ShadowStyle | undefined,
  diagnostics: Diagnostic[],
  span?: Span,
): ShadowStyle | undefined {
  return validate_enum(
    value,
    VALID_SHADOW_STYLES,
    'shadow',
    diagnostics,
    span,
  )
}

/**
 * Validates an optional {@link ChromeStyle} (`'none' | 'window'`).
 */
export function validateChromeStyle(
  value: ChromeStyle | undefined,
  diagnostics: Diagnostic[],
  span?: Span,
): ChromeStyle | undefined {
  return validate_enum(
    value,
    VALID_CHROME_STYLES,
    'chrome',
    diagnostics,
    span,
  )
}

/**
 * Validates an optional {@link AxisDir} (`'lr' | 'tb'`).
 */
export function validateAxisDir(
  value: AxisDir | undefined,
  diagnostics: Diagnostic[],
  span?: Span,
): AxisDir | undefined {
  return validate_enum(
    value,
    VALID_AXIS_DIRS,
    'axis dir',
    diagnostics,
    span,
  )
}

/**
 * Validates an optional {@link WireMidMarker} (`'dot' | 'chevron'`).
 */
export function validateWireMidMarker(
  value: WireMidMarker | undefined,
  diagnostics: Diagnostic[],
  span?: Span,
): WireMidMarker | undefined {
  return validate_enum(
    value,
    VALID_WIRE_MID,
    'wire mid marker',
    diagnostics,
    span,
  )
}

/**
 * Validates an optional {@link WireEndMarker} (`'none' | 'arrow' | 'dot'`).
 */
export function validateWireEndMarker(
  value: WireEndMarker | undefined,
  label: string,
  diagnostics: Diagnostic[],
  span?: Span,
): WireEndMarker | undefined {
  return validate_enum(value, VALID_WIRE_END, label, diagnostics, span)
}

function has_non_empty_text(text: string | undefined): boolean {
  return text !== undefined && text.trim().length > 0
}

/**
 * Validates that `start`/`end` state markers never carry a non-empty label
 * or subtitle (including when constructed programmatically via TS IR).
 */
export function validateStateMarker(
  spec: ShapeNodeSpec,
  stateKind: StateKind | undefined,
  diagnostics: Diagnostic[],
): void {
  if (stateKind === undefined) return
  if (!has_non_empty_text(spec.label) && !has_non_empty_text(spec.sub)) {
    return
  }
  const markerName = stateKind === 'initial' ? 'start' : 'end'
  diagnostics.push({
    code: 'LF2011',
    severity: 'error',
    message: `state marker '${markerName}' cannot have a label or subtitle`,
    span: spec.span,
    hint: "use 'chip' for a labeled terminator",
  })
}

function is_positive_int(value: number | undefined): value is number {
  return value !== undefined && Number.isInteger(value) && value > 0
}

const FIELD_OPTIONAL_KEYS = [
  'type',
  'bits',
  'badge',
  'detail',
  'span',
] as const

function build_validated_field(
  entry: FieldEntry,
  name: string,
  color: ColorValue | undefined,
): FieldEntry {
  const out: Record<string, unknown> = { name }
  if (color !== undefined) out.color = color
  for (const key of FIELD_OPTIONAL_KEYS) {
    const val = entry[key]
    if (val !== undefined) out[key] = val
  }
  return out as unknown as FieldEntry
}

function validate_record_field(
  entry: FieldEntry,
  diagnostics: Diagnostic[],
  fallbackSpan?: Span,
): FieldEntry | undefined {
  const span = entry.span ?? fallbackSpan
  const name = entry.name.trim()
  if (!name) {
    diagnostics.push({
      code: 'LF2009',
      severity: 'error',
      message: 'invalid record field: missing field name',
      span,
      hint: 'expected `<name>` or `<name>: "<type>"`, e.g. `id: "uuid"`',
    })
    return undefined
  }
  const color = validateColorValue(
    entry.color,
    'field color',
    diagnostics,
    span,
  )
  return build_validated_field(entry, name, color)
}

function validate_packet_field(
  entry: FieldEntry,
  diagnostics: Diagnostic[],
  fallbackSpan?: Span,
): FieldEntry | undefined {
  const span = entry.span ?? fallbackSpan
  const name = entry.name.trim()
  if (!name || !is_positive_int(entry.bits)) {
    diagnostics.push({
      code: 'LF2009',
      severity: 'error',
      message: `invalid packet field '${entry.name}': expected positive integer bit count`,
      span,
      hint: 'expected `<name>: <bits>`, e.g. `magic: 16`',
    })
    return undefined
  }
  const color = validateColorValue(
    entry.color,
    'field color',
    diagnostics,
    span,
  )
  return build_validated_field(entry, name, color)
}

/**
 * Validates structured {@link FieldEntry} items on `record` and `packet`
 * shapes without string splitting.
 */
export function parseShapeFields(
  spec: ShapeNodeSpec,
  diagnostics: Diagnostic[],
  span?: Span,
): readonly FieldEntry[] | undefined {
  if (!spec.fields?.length) return undefined
  const validator =
    spec.shape === 'packet' ? validate_packet_field : validate_record_field
  return spec.fields
    .map((entry) => validator(entry, diagnostics, span))
    .filter((entry): entry is FieldEntry => entry !== undefined)
}

function append_missing_field_ports(
  fields: readonly FieldEntry[],
  headerRows: number,
  existing: Set<string>,
  out: ResolvedPortSpec[],
): void {
  const totalRows = headerRows + fields.length
  for (let i = 0; i < fields.length; i += 1) {
    const field = fields[i]!
    if (existing.has(field.name)) continue
    existing.add(field.name)
    const along = Number(((headerRows + i + 0.5) / totalRows).toFixed(4))
    out.push({ id: field.name, along })
  }
}

/**
 * Automatically registers per-field named ports on `record` shapes so
 * `user.id -> session.user_id` and `user.id#e -> session.user_id#w` resolve
 * cleanly without `LF2004`.
 */
export function mergeRecordFieldPorts(
  spec: ShapeNodeSpec,
  basePorts: readonly ResolvedPortSpec[],
  parsedFields: readonly FieldEntry[] | undefined,
): readonly ResolvedPortSpec[] {
  if (spec.shape !== 'record' || !parsedFields?.length) return basePorts
  const existing = new Set(basePorts.map((port) => port.id))
  const out = [...basePorts]
  append_missing_field_ports(
    parsedFields,
    spec.label ? 1.25 : 0,
    existing,
    out,
  )
  return out
}
