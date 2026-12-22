/**
 * Type-safe attribute decoders and enum validators with snake_case and
 * Levenshtein fix suggestions for the Lineform DSL parser.
 */

import { findClosest } from '#src/analyze/levenshtein'
import { COLOR_ALIASES, COLOR_NAMES, isValidColorValue } from '#src/ir'
import type {
  AxisTickValue,
  ColorValue,
  Point,
  PortObjectSpec,
  PortSpec,
  RadiusStyle,
  Side,
  Span,
} from '#src/ir'

import type {
  AttrValue,
  ParsedAttr,
  ParserCursor,
  Spanned,
} from './parser-cursor'
import { RADIUS_NAMES, SIDES } from './tokens'

const CAMEL_RE = /([a-z0-9])([A-Z])/g

function to_snake_case(raw: string): string {
  return raw.replace(CAMEL_RE, '$1_$2').toLowerCase()
}

const LEGACY_ATTR_RENAMES: Readonly<Record<string, string>> = {
  tone: 'color',
  note: 'sub',
}

function suggest_renamed_key(
  key: string,
  allowed: ReadonlySet<string>,
): string | undefined {
  const renamed = LEGACY_ATTR_RENAMES[key]
  if (renamed && allowed.has(renamed)) return renamed
  const snake = to_snake_case(key)
  return snake !== key && allowed.has(snake) ? snake : undefined
}

function suggest_attr_key(
  key: string,
  allowed: ReadonlySet<string>,
): string | undefined {
  return suggest_renamed_key(key, allowed) ?? findClosest(key, allowed)
}

/**
 * Reports an unknown attribute key diagnostic (`LF1013`) with a snake_case
 * or Levenshtein fix suggestion when a close valid key exists.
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
    'LF1013',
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
    'LF1012',
    `invalid ${label} '${raw ?? val.kind}'`,
    val.span,
    hint,
    fix,
  )
}

/**
 * Validates and extracts an enum value from an attribute, emitting `LF1012`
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
    'LF1012',
    `invalid ${label} '${raw ?? val.kind}'`,
    val.span,
    hint,
    fix,
  )
}

/**
 * Validates and extracts an ANSI color name, `'accent'`, or safe CSS color
 * literal from an attribute, emitting `LF1012` with alias/Levenshtein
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
  cursor.error('LF1014', `attribute '${name}' expects a string`, val.span)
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
  cursor.error('LF1014', `attribute '${name}' expects a number`, val.span)
  return undefined
}

/**
 * Extracts a strictly positive finite number from an attribute.
 */
export function asPositiveNumber(
  cursor: ParserCursor,
  val: AttrValue,
  name: string,
): number | undefined {
  const num = asNumber(cursor, val, name)
  if (num === undefined) return undefined
  if (Number.isFinite(num) && num > 0) return num
  cursor.error(
    'LF1012',
    `attribute '${name}' expects a positive number`,
    val.span,
  )
  return undefined
}

/**
 * Extracts a {@link RadiusStyle} (`'default' | 'sharp' | 'pill'` or a
 * non-negative number) from an attribute.
 */
export function asRadius(
  cursor: ParserCursor,
  val: AttrValue,
): RadiusStyle | undefined {
  if (val.kind !== 'number') {
    return asEnum(cursor, val, RADIUS_NAMES, 'radius')
  }
  if (Number.isFinite(val.value) && val.value >= 0) return val.value
  cursor.error(
    'LF1012',
    `invalid radius '${val.value}'`,
    val.span,
    'expected default, sharp, pill, or a non-negative number',
  )
  return undefined
}

function item_as_axis_tick(item: AttrValue): AxisTickValue | undefined {
  if (item.kind === 'number') return item.value
  if (item.kind === 'string' || item.kind === 'ident') return item.value
  return undefined
}

/**
 * Extracts a list of numeric or string tick values for an `axis` shape.
 */
export function asAxisTickList(
  cursor: ParserCursor,
  val: AttrValue,
  name: string,
): AxisTickValue[] | undefined {
  if (val.kind !== 'list') {
    cursor.error('LF1014', `attribute '${name}' expects a list`, val.span)
    return undefined
  }
  const out: AxisTickValue[] = []
  for (const item of val.items) {
    const tick = item_as_axis_tick(item)
    if (tick !== undefined) {
      out.push(tick)
    } else {
      cursor.error('LF1014', `expected tick item in '${name}'`, item.span)
    }
  }
  return out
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
  cursor.error('LF1014', `attribute '${name}' expects a boolean`, val.span)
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
    'LF1014',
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
      'LF1014',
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
 * Extracts an array of spanned strings/identifiers from a list attribute.
 */
export function asSpannedStringList(
  cursor: ParserCursor,
  val: AttrValue,
  name: string,
): Spanned<string>[] | undefined {
  if (val.kind !== 'list') {
    cursor.error('LF1014', `attribute '${name}' expects a list`, val.span)
    return undefined
  }
  const out: Spanned<string>[] = []
  for (const item of val.items) {
    const text = item_as_string(item)
    if (text !== undefined) {
      out.push({ value: text, span: item.span })
    } else {
      cursor.error('LF1014', `expected string item in '${name}'`, item.span)
    }
  }
  return out
}

/**
 * Extracts an array of strings/identifiers from a list attribute.
 */
export function asStringList(
  cursor: ParserCursor,
  val: AttrValue,
  name: string,
): string[] | undefined {
  return asSpannedStringList(cursor, val, name)?.map((item) => item.value)
}

/**
 * Extracts one or more spanned `@style` preset names from `use=foo` or
 * `use=[foo, bar]`.
 */
export function asSpannedUseList(
  cursor: ParserCursor,
  val: AttrValue,
): Spanned<string>[] | undefined {
  if (val.kind === 'ident' || val.kind === 'string') {
    return [{ value: val.value, span: val.span }]
  }
  if (val.kind === 'list') return asSpannedStringList(cursor, val, 'use')
  cursor.error(
    'LF1014',
    "attribute 'use' expects a style preset name or list of names",
    val.span,
    'example: use=card or use=[card, highlight]',
  )
  return undefined
}

/**
 * Records per-item sub-spans (`<prefix>:0`, `<prefix>:1`, ...) and returns
 * the extracted string values.
 */
export function recordItemSubSpans(
  prefix: string,
  items: readonly Spanned<string>[],
  record: (key: string, span: Span) => void,
): string[] {
  const values: string[] = []
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!
    values.push(item.value)
    record(`${prefix}:${i}`, item.span)
  }
  return values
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
      'LF1014',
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

const PORT_OBJECT_KEYS: ReadonlySet<string> = new Set([
  'id',
  'side',
  'label',
  'along',
])

function validate_port_object_keys(
  cursor: ParserCursor,
  entries: ReadonlyMap<string, AttrValue>,
): void {
  for (const [k, val] of entries) {
    if (!PORT_OBJECT_KEYS.has(k)) {
      reportUnknownAttr(
        cursor,
        { key: k, rawKey: k, keySpan: val.span, value: val },
        PORT_OBJECT_KEYS,
        'port object',
      )
    }
  }
}

function decode_port_object(
  cursor: ParserCursor,
  entries: ReadonlyMap<string, AttrValue>,
  span: AttrValue['span'],
): PortObjectSpec | undefined {
  validate_port_object_keys(cursor, entries)
  const idVal = entries.get('id')
  const id = idVal ? asString(cursor, idVal, 'port.id') : undefined
  if (!id) {
    cursor.error('LF1014', "port object requires an 'id' field", span)
    return undefined
  }
  const port: { id: string; side?: Side; label?: string; along?: number } =
    { id }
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
    'LF1014',
    'port must be an identifier or { id=..., side=..., label=..., along=... } object',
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
    cursor.error('LF1014', "attribute 'ports' expects a list", val.span)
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
    'LF1014',
    `attribute '${name}' expects an endpoint or [x, y] point`,
    val.span,
  )
  return undefined
}
