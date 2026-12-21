/**
 * Semantic validation and parsing for `record`/`packet` fields, auto-field
 * ports, semantic tones, wire curves, and state-machine markers.
 */

import type {
  Diagnostic,
  FieldEntry,
  ResolvedPortSpec,
  ShapeNodeSpec,
  Span,
  StateKind,
  Tone,
  WireCurve,
} from '#src/ir/index.ts'

import { findClosest } from './levenshtein.ts'

const VALID_TONES: ReadonlySet<Tone> = new Set([
  'accent',
  'ok',
  'warn',
  'danger',
  'info',
  'muted',
])

const VALID_CURVES: ReadonlySet<WireCurve> = new Set(['ortho', 'smooth'])

const VALID_STATES: ReadonlySet<StateKind> = new Set([
  'initial',
  'terminal',
])

function buildEnumFix(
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

function validateEnum<T extends string>(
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
    fix: buildEnumFix(raw, suggestion, span),
  })
  return undefined
}

/**
 * Validates an optional semantic {@link Tone} and normalizes it with the
 * legacy `accent` boolean flag.
 */
export function resolveToneAndAccent(
  rawTone: Tone | undefined,
  rawAccent: boolean | undefined,
  diagnostics: Diagnostic[],
  span?: Span,
): { readonly tone?: Tone; readonly accent: boolean } {
  const validTone = validateEnum(
    rawTone,
    VALID_TONES,
    'tone',
    diagnostics,
    span,
  )
  const tone = validTone ?? (rawAccent ? 'accent' : undefined)
  const accent = rawAccent ?? validTone === 'accent'
  return tone !== undefined ? { tone, accent } : { accent }
}

/**
 * Validates an optional {@link WireCurve} (`'ortho' | 'smooth'`).
 */
export function resolveWireCurve(
  rawCurve: WireCurve | undefined,
  diagnostics: Diagnostic[],
  span?: Span,
): WireCurve | undefined {
  return validateEnum(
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
  return validateEnum(rawState, VALID_STATES, 'state', diagnostics, span)
}

function splitFieldEntry(
  raw: string,
): readonly [string, string | undefined] {
  const idx = raw.indexOf(':')
  if (idx === -1) return [raw.trim(), undefined]
  return [raw.slice(0, idx).trim(), raw.slice(idx + 1).trim()]
}

function parseRecordField(
  raw: string,
  diagnostics: Diagnostic[],
  span?: Span,
): FieldEntry | undefined {
  const [name, type] = splitFieldEntry(raw)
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

function parsePositiveBits(raw: string | undefined): number | undefined {
  if (!raw) return undefined
  const bits = Number(raw)
  return Number.isInteger(bits) && bits > 0 ? bits : undefined
}

function parsePacketField(
  raw: string,
  diagnostics: Diagnostic[],
  span?: Span,
): FieldEntry | undefined {
  const [name, bitsRaw] = splitFieldEntry(raw)
  const bits = parsePositiveBits(bitsRaw)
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
    spec.shape === 'packet' ? parsePacketField : parseRecordField
  return spec.fields
    .map((raw) => parser(raw, diagnostics, span))
    .filter((entry): entry is FieldEntry => entry !== undefined)
}

function appendMissingFieldPorts(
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
  appendMissingFieldPorts(
    parsedFields,
    spec.label ? 1.25 : 0,
    existing,
    out,
  )
  return out
}
