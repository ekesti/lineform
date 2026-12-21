/**
 * Type-safe attribute decoders and enum validators with Levenshtein fix
 * suggestions for the Blueprint DSL parser.
 */

import { findClosest } from '#src/analyze/levenshtein'
import { COLOR_ALIASES, COLOR_NAMES, isValidColorValue } from '#src/ir'
import type {
  ColorValue,
  Point,
  PortObjectSpec,
  PortSpec,
  Side,
} from '#src/ir'

import type { AttrValue, ParsedAttr, ParserCursor } from './parser-cursor'
import { SIDES } from './tokens'

function suggest_attr_key(
  key: string,
  allowed: ReadonlySet<string>,
): string | undefined {
  if (key === 'tone' && allowed.has('color')) return 'color'
  return findClosest(key, allowed)
}

/**
 * Reports an unknown attribute key diagnostic with a Levenshtein hint/fix
 * when a close valid key exists.
 */
export function reportUnknownAttr(
  cursor: ParserCursor,
  attr: ParsedAttr,
  allowed: ReadonlySet<string>,
  context: string,
): void {
  const suggestion = suggest_attr_key(attr.key, allowed)
  const hint = suggestion
    ? `did you mean '${suggestion}'?`
    : `allowed attributes: ${[...allowed].join(', ')}`
  const fix = suggestion
    ? {
        message: `replace '${attr.rawKey}' with '${suggestion}'`,
        span: attr.keySpan,
        replacement: suggestion,
      }
    : undefined
  cursor.error(
    'BP1013',
    `unknown attribute '${attr.rawKey}' on ${context}`,
    attr.keySpan,
    hint,
    fix,
  )
}

function extract_raw_text(val: AttrValue): string | undefined {
  return val.kind === 'ident' || val.kind === 'string'
    ? val.value
    : undefined
}

function report_invalid_enum(
  cursor: ParserCursor,
  val: AttrValue,
  raw: string | undefined,
  allowed: ReadonlySet<string>,
  label: string,
): void {
  const suggestion = raw ? findClosest(raw, allowed) : undefined
  const hint = suggestion
    ? `did you mean '${suggestion}'?`
    : `expected one of: ${[...allowed].join(', ')}`
  const fix = suggestion
    ? {
        message: `replace '${raw}' with '${suggestion}'`,
        span: val.span,
        replacement: suggestion,
      }
    : undefined
  cursor.error(
    'BP1012',
    `invalid ${label} '${raw ?? val.kind}'`,
    val.span,
    hint,
    fix,
  )
}

/**
 * Validates and extracts an enum value from an attribute, emitting `BP1012`
 * with a Levenshtein suggestion on mismatch.
 */
export function asEnum<T extends string>(
  cursor: ParserCursor,
  val: AttrValue,
  allowed: ReadonlySet<T>,
  label: string,
): T | undefined {
  const raw = extract_raw_text(val)
  if (raw !== undefined && allowed.has(raw as T)) return raw as T
  report_invalid_enum(cursor, val, raw, allowed, label)
  return undefined
}

function suggest_color_name(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  const lower = raw.trim().toLowerCase()
  return COLOR_ALIASES[lower] ?? findClosest(lower, COLOR_NAMES)
}

function report_invalid_color(
  cursor: ParserCursor,
  val: AttrValue,
  raw: string | undefined,
  label: string,
): void {
  const suggestion = suggest_color_name(raw)
  const hint = suggestion
    ? `did you mean '${suggestion}'?`
    : 'expected an ANSI color (black, red, green, yellow, blue, magenta, cyan, white), \'accent\', or a safe CSS color literal (e.g. "#e06c75")'
  const fix = suggestion
    ? {
        message: `replace '${raw}' with '${suggestion}'`,
        span: val.span,
        replacement: suggestion,
      }
    : undefined
  cursor.error(
    'BP1012',
    `invalid ${label} '${raw ?? val.kind}'`,
    val.span,
    hint,
    fix,
  )
}

/**
 * Validates and extracts an ANSI color name, `'accent'`, or safe CSS color
 * literal from an attribute, emitting `BP1012` with alias/Levenshtein
 * suggestions on mismatch.
 */
export function asColor(
  cursor: ParserCursor,
  val: AttrValue,
  label = 'color',
): ColorValue | undefined {
  const raw = extract_raw_text(val)
  if (raw !== undefined && isValidColorValue(raw)) return raw.trim()
  report_invalid_color(cursor, val, raw, label)
  return undefined
}

/**
 * Extracts a string or identifier value from an attribute.
 */
export function asString(
  cursor: ParserCursor,
  val: AttrValue,
  name: string,
): string | undefined {
  if (val.kind === 'string' || val.kind === 'ident') return val.value
  cursor.error('BP1014', `attribute '${name}' expects a string`, val.span)
  return undefined
}

/**
 * Extracts a number from an attribute.
 */
export function asNumber(
  cursor: ParserCursor,
  val: AttrValue,
  name: string,
): number | undefined {
  if (val.kind === 'number') return val.value
  cursor.error('BP1014', `attribute '${name}' expects a number`, val.span)
  return undefined
}

/**
 * Extracts a boolean from an attribute.
 */
export function asBoolean(
  cursor: ParserCursor,
  val: AttrValue,
  name: string,
): boolean | undefined {
  if (val.kind === 'boolean') return val.value
  cursor.error('BP1014', `attribute '${name}' expects a boolean`, val.span)
  return undefined
}

function num_or_undef(v: AttrValue | undefined): number | undefined {
  return v?.kind === 'number' ? v.value : undefined
}

function extract_numeric_pair(
  items: readonly AttrValue[],
): Point | undefined {
  if (items.length !== 2) return undefined
  const x = num_or_undef(items[0])
  const y = num_or_undef(items[1])
  if (x === undefined || y === undefined) return undefined
  return [x, y]
}

/**
 * Extracts a `[x, y]` numeric point tuple from an attribute.
 */
export function asPoint(
  cursor: ParserCursor,
  val: AttrValue,
  name: string,
): Point | undefined {
  const pt =
    val.kind === 'list' ? extract_numeric_pair(val.items) : undefined
  if (pt) return pt
  cursor.error(
    'BP1014',
    `attribute '${name}' expects a [x, y] point`,
    val.span,
    'example: [2, 1]',
  )
  return undefined
}

/**
 * Extracts an array of `[x, y]` points (for `via=[[1, 2], [3, 4]]`).
 */
export function asPointList(
  cursor: ParserCursor,
  val: AttrValue,
  name: string,
): Point[] | undefined {
  if (val.kind !== 'list') {
    cursor.error(
      'BP1014',
      `attribute '${name}' expects a list of points`,
      val.span,
    )
    return undefined
  }
  const out: Point[] = []
  for (const item of val.items) {
    const pt = asPoint(cursor, item, name)
    if (pt) out.push(pt)
  }
  return out
}

function item_as_string(item: AttrValue): string | undefined {
  if (item.kind === 'string' || item.kind === 'ident') return item.value
  if (item.kind === 'number') return String(item.value)
  return undefined
}

/**
 * Extracts an array of strings/identifiers from a list attribute.
 */
export function asStringList(
  cursor: ParserCursor,
  val: AttrValue,
  name: string,
): string[] | undefined {
  if (val.kind !== 'list') {
    cursor.error('BP1014', `attribute '${name}' expects a list`, val.span)
    return undefined
  }
  const out: string[] = []
  for (const item of val.items) {
    const text = item_as_string(item)
    if (text !== undefined) {
      out.push(text)
    } else {
      cursor.error('BP1014', `expected string item in '${name}'`, item.span)
    }
  }
  return out
}

/**
 * Extracts a 2-tuple of node IDs for `between=[a, b]`.
 */
export function asIdPair(
  cursor: ParserCursor,
  val: AttrValue,
): readonly [string, string] | undefined {
  const list = asStringList(cursor, val, 'between')
  if (!list || list.length !== 2) {
    cursor.error(
      'BP1014',
      "attribute 'between' expects exactly two node IDs [a, b]",
      val.span,
    )
    return undefined
  }
  return [list[0]!, list[1]!]
}

function apply_optional_port_fields(
  cursor: ParserCursor,
  entries: ReadonlyMap<string, AttrValue>,
  port: { id: string; side?: Side; label?: string; along?: number },
): void {
  const sideVal = entries.get('side')
  if (sideVal) port.side = asEnum(cursor, sideVal, SIDES, 'port side')
  const labelVal = entries.get('label')
  if (labelVal) port.label = asString(cursor, labelVal, 'port.label')
  const alongVal = entries.get('along')
  if (alongVal) port.along = asNumber(cursor, alongVal, 'port.along')
}

function decode_port_object(
  cursor: ParserCursor,
  entries: ReadonlyMap<string, AttrValue>,
  span: AttrValue['span'],
): PortObjectSpec | undefined {
  const idVal = entries.get('id')
  const id = idVal ? asString(cursor, idVal, 'port.id') : undefined
  if (!id) {
    cursor.error('BP1014', "port object requires an 'id' field", span)
    return undefined
  }
  const port: { id: string; side?: Side; label?: string; along?: number } =
    {
      id,
    }
  apply_optional_port_fields(cursor, entries, port)
  return port
}

function decode_port_item(
  cursor: ParserCursor,
  item: AttrValue,
): PortSpec | undefined {
  if (item.kind === 'ident' || item.kind === 'string') return item.value
  if (item.kind === 'object') {
    return decode_port_object(cursor, item.entries, item.span)
  }
  cursor.error(
    'BP1014',
    'port must be an identifier or { id, side?, label?, along? } object',
    item.span,
  )
  return undefined
}

/**
 * Extracts a `ports=[...]` list of shorthand port names or structured
 * {@link PortObjectSpec} objects.
 */
export function asPortList(
  cursor: ParserCursor,
  val: AttrValue,
): PortSpec[] | undefined {
  if (val.kind !== 'list') {
    cursor.error('BP1014', "attribute 'ports' expects a list", val.span)
    return undefined
  }
  const out: PortSpec[] = []
  for (const item of val.items) {
    const port = decode_port_item(cursor, item)
    if (port !== undefined) out.push(port)
  }
  return out
}

/**
 * Extracts either a grid `[x, y]` point or a string/endpoint target.
 */
export function asTargetValue(
  cursor: ParserCursor,
  val: AttrValue,
  name: string,
): string | Point | undefined {
  if (val.kind === 'ident' || val.kind === 'string') return val.value
  if (val.kind === 'list') return asPoint(cursor, val, name)
  cursor.error(
    'BP1014',
    `attribute '${name}' expects an endpoint or [x, y] point`,
    val.span,
  )
  return undefined
}
