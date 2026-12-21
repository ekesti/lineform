/**
 * Semantic validation and parsing for `record`/`packet` fields, auto-field
 * ports, ANSI/custom colors, themes, wire curves, and state-machine
 * markers.
 */

import {
  BUILTIN_THEME_SET,
  COLOR_ALIASES,
  COLOR_NAMES,
  isValidColorValue,
} from '#src/ir'
import type {
  ColorValue,
  Diagnostic,
  FieldEntry,
  ResolvedPortSpec,
  ShapeNodeSpec,
  Span,
  StateKind,
  WireCurve,
} from '#src/ir'

import { findClosest } from './levenshtein'

const VALID_CURVES: ReadonlySet<WireCurve> = new Set(['ortho', 'smooth'])

const VALID_STATES: ReadonlySet<StateKind> = new Set([
  'initial',
  'terminal',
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
    code: 'BP2008',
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
 * color literals, emitting `BP2008` with a suggestion on mismatch.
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
    code: 'BP2008',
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
 * `[accent]` boolean shorthand flag.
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

function split_field_entry(
  raw: string,
): readonly [string, string | undefined] {
  const idx = raw.indexOf(':')
  if (idx === -1) return [raw.trim(), undefined]
  return [raw.slice(0, idx).trim(), raw.slice(idx + 1).trim()]
}

function parse_record_field(
  raw: string,
  diagnostics: Diagnostic[],
  span?: Span,
): FieldEntry | undefined {
  const [name, type] = split_field_entry(raw)
  if (!name) {
    diagnostics.push({
      code: 'BP2009',
      severity: 'error',
      message: `invalid record field '${raw}': missing field name`,
      span,
      hint: "expected '<name>' or '<name>: <type>', e.g. 'id: uuid'",
    })
    return undefined
  }
  return type ? { name, type } : { name }
}

function parse_positive_bits(raw: string | undefined): number | undefined {
  if (!raw) return undefined
  const bits = Number(raw)
  return Number.isInteger(bits) && bits > 0 ? bits : undefined
}

function parse_packet_field(
  raw: string,
  diagnostics: Diagnostic[],
  span?: Span,
): FieldEntry | undefined {
  const [name, bitsRaw] = split_field_entry(raw)
  const bits = parse_positive_bits(bitsRaw)
  if (!name || bits === undefined) {
    diagnostics.push({
      code: 'BP2009',
      severity: 'error',
      message: `invalid packet field '${raw}': expected positive integer bit count`,
      span,
      hint: "expected '<name>:<bits>', e.g. 'magic:16'",
    })
    return undefined
  }
  return { name, bits }
}

/**
 * Parses `fields` declarations on `record` (`"name: type"`) and `packet`
 * (`"name:bits"`) shapes into structured {@link FieldEntry} items.
 */
export function parseShapeFields(
  spec: ShapeNodeSpec,
  diagnostics: Diagnostic[],
  span?: Span,
): readonly FieldEntry[] | undefined {
  if (!spec.fields?.length) return undefined
  const parser =
    spec.shape === 'packet' ? parse_packet_field : parse_record_field
  return spec.fields
    .map((raw) => parser(raw, diagnostics, span))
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
 * `user.id -> session.user_id` resolves cleanly without `BP2004`.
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
