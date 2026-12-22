/**
 * Token cursor, diagnostic emission, error recovery synchronization, and
 * generic value/attribute parsing for the Lineform DSL parser.
 */

import { mergeSpans } from '#src/ir'
import type { Diagnostic, FixSuggestion, Point, Span } from '#src/ir'

import type { Token, TokenKind } from './tokens'

export type AttrValue =
  | { readonly kind: 'string'; readonly value: string; readonly span: Span }
  | { readonly kind: 'number'; readonly value: number; readonly span: Span }
  | {
      readonly kind: 'boolean'
      readonly value: boolean
      readonly span: Span
    }
  | { readonly kind: 'ident'; readonly value: string; readonly span: Span }
  | {
      readonly kind: 'list'
      readonly items: readonly AttrValue[]
      readonly span: Span
    }
  | {
      readonly kind: 'object'
      readonly entries: ReadonlyMap<string, AttrValue>
      readonly span: Span
    }

export interface ParsedAttr {
  readonly key: string
  readonly rawKey: string
  readonly keySpan: Span
  readonly value: AttrValue
}

export interface Spanned<T> {
  readonly value: T
  readonly span: Span
}

/**
 * Stateful token stream cursor with diagnostic recording and recovery.
 */
export class ParserCursor {
  readonly tokens: readonly Token[]
  readonly diagnostics: Diagnostic[]
  pos = 0

  constructor(tokens: readonly Token[], diagnostics: Diagnostic[]) {
    this.tokens = tokens
    this.diagnostics = diagnostics
  }

  peek(offset = 0): Token {
    const idx = Math.min(this.pos + offset, this.tokens.length - 1)
    return this.tokens[idx] ?? this.tokens[this.tokens.length - 1]!
  }

  at(kind: TokenKind): boolean {
    return this.peek().kind === kind
  }

  atIdent(name: string): boolean {
    const tok = this.peek()
    return tok.kind === 'ident' && tok.value === name
  }

  advance(): Token {
    const tok = this.peek()
    if (this.pos < this.tokens.length - 1) this.pos += 1
    return tok
  }

  prevSpan(fallback: Span): Span {
    return this.pos > 0
      ? (this.tokens[this.pos - 1]?.span ?? fallback)
      : fallback
  }

  match(kind: TokenKind): Token | undefined {
    return this.at(kind) ? this.advance() : undefined
  }

  isStmtEnd(): boolean {
    const { kind } = this.peek()
    return (
      kind === 'newline' ||
      kind === 'semi' ||
      kind === 'rbrace' ||
      kind === 'eof'
    )
  }

  skipSeparators(): void {
    while (this.at('newline') || this.at('semi')) {
      this.advance()
    }
  }

  skipNewlines(): void {
    while (this.at('newline')) {
      this.advance()
    }
  }

  syncToStmtEnd(): void {
    while (!this.isStmtEnd()) {
      this.advance()
    }
    if (this.at('newline') || this.at('semi')) this.advance()
  }

  error(
    code: string,
    message: string,
    span?: Span,
    hint?: string,
    fix?: FixSuggestion,
  ): void {
    this.diagnostics.push({
      code,
      severity: 'error',
      message,
      span: span ?? this.peek().span,
      hint,
      fix,
    })
  }
}

function skip_dot_segments(cursor: ParserCursor, start: number): number {
  let i = start
  while (
    cursor.peek(i).kind === 'dot' &&
    cursor.peek(i + 1).kind === 'ident'
  ) {
    i += 2
  }
  return i
}

function is_hash_key_kind(kind: TokenKind): boolean {
  return kind === 'ident' || kind === 'number'
}

function skip_geom_along(cursor: ParserCursor, afterKey: number): number {
  const hasAlong =
    cursor.peek(afterKey).kind === 'colon' &&
    cursor.peek(afterKey + 1).kind === 'number'
  return hasAlong ? afterKey + 2 : afterKey
}

function skip_geom_attachment(cursor: ParserCursor, start: number): number {
  const keyKind = cursor.peek(start + 1).kind
  if (cursor.peek(start).kind !== 'hash' || !is_hash_key_kind(keyKind)) {
    return start
  }
  const afterKey = start + 2
  return keyKind === 'ident' ? skip_geom_along(cursor, afterKey) : afterKey
}

function skip_single_endpoint(cursor: ParserCursor, start: number): number {
  if (cursor.peek(start).kind !== 'ident') return -1
  const afterDots = skip_dot_segments(cursor, start + 1)
  return skip_geom_attachment(cursor, afterDots)
}

function skip_newlines_at(cursor: ParserCursor, start: number): number {
  let i = start
  while (cursor.peek(i).kind === 'newline') i += 1
  return i
}

function skip_fan_in_items(cursor: ParserCursor, start: number): number {
  let i = start
  while (i < cursor.tokens.length) {
    const next = skip_single_endpoint(cursor, i)
    if (next === -1) return -1
    i = skip_newlines_at(cursor, next)
    if (cursor.peek(i).kind !== 'comma') return i
    i = skip_newlines_at(cursor, i + 1)
    if (cursor.peek(i).kind === 'rbracket') return i
  }
  return -1
}

function skip_fan_in_list(cursor: ParserCursor): number {
  const first = skip_newlines_at(cursor, 1)
  if (cursor.peek(first).kind === 'rbracket') return -1
  const after = skip_fan_in_items(cursor, first)
  if (after === -1) return -1
  return cursor.peek(after).kind === 'rbracket' ? after + 1 : -1
}

/**
 * Checks whether the current statement begins with a wire endpoint (or `[a,
 * b]` fan-in list) immediately followed by an arrow token.
 */
export function isWireStart(cursor: ParserCursor): boolean {
  if (cursor.at('lbracket')) {
    const after = skip_fan_in_list(cursor)
    return after !== -1 && cursor.peek(after).kind === 'arrow'
  }
  const after = skip_single_endpoint(cursor, 0)
  return after !== -1 && cursor.peek(after).kind === 'arrow'
}

function read_geom_along(
  cursor: ParserCursor,
  base: Spanned<string>,
): Spanned<string> {
  if (cursor.at('colon') && cursor.peek(1).kind === 'number') {
    cursor.advance()
    const num = cursor.advance()
    return {
      value: `${base.value}:${num.value}`,
      span: mergeSpans(base.span, num.span),
    }
  }
  return base
}

function read_geom_attachment(
  cursor: ParserCursor,
  base: Spanned<string>,
): Spanned<string> {
  const nextKind = cursor.peek(1).kind
  if (!cursor.at('hash') || !is_hash_key_kind(nextKind)) {
    return base
  }
  cursor.advance()
  const keyTok = cursor.advance()
  const attached: Spanned<string> = {
    value: `${base.value}#${keyTok.value}`,
    span: mergeSpans(base.span, keyTok.span),
  }
  return keyTok.kind === 'ident'
    ? read_geom_along(cursor, attached)
    : attached
}

/**
 * Parses an endpoint `<ident>(.<ident>)*(#<ident>(:<number>)?)?` (e.g.
 * `primary.db#n`, `api#e:0.25`, `users.id#w`).
 */
export function parseEndpoint(
  cursor: ParserCursor,
): Spanned<string> | undefined {
  if (!cursor.at('ident')) return undefined
  const first = cursor.advance()
  let text = first.value
  let { span } = first

  while (cursor.at('dot') && cursor.peek(1).kind === 'ident') {
    cursor.advance()
    const seg = cursor.advance()
    text = `${text}.${seg.value}`
    span = mergeSpans(span, seg.span)
  }

  return read_geom_attachment(cursor, { value: text, span })
}

/**
 * Parses a `[x, y]` grid coordinate point.
 */
export function parsePoint(
  cursor: ParserCursor,
): Spanned<Point> | undefined {
  const open = cursor.match('lbracket')
  if (!open) return undefined
  const x = parseNumber(cursor)
  cursor.match('comma')
  const y = parseNumber(cursor)
  const close = cursor.match('rbracket')
  if (!x || !y || !close) {
    cursor.error(
      'LF1011',
      'expected point literal [x, y]',
      mergeSpans(open.span, cursor.peek().span),
      'example: [4, 2]',
    )
    return undefined
  }
  return {
    value: [x.value, y.value],
    span: mergeSpans(open.span, close.span),
  }
}

/**
 * Parses a numeric literal token.
 */
export function parseNumber(
  cursor: ParserCursor,
): Spanned<number> | undefined {
  if (!cursor.at('number')) return undefined
  const tok = cursor.advance()
  return { value: Number(tok.value), span: tok.span }
}

/**
 * Parses either a `[x, y]` point or a node/port endpoint reference.
 */
export function parseTarget(
  cursor: ParserCursor,
): Spanned<string | Point> | undefined {
  if (cursor.at('lbracket')) return parsePoint(cursor)
  if (cursor.at('string')) {
    const tok = cursor.advance()
    return { value: tok.value, span: tok.span }
  }
  return parseEndpoint(cursor)
}

function expect_close(
  cursor: ParserCursor,
  kind: 'rbracket' | 'rbrace',
  label: string,
  openSpan: Span,
): Span {
  const close = cursor.match(kind)
  if (!close) {
    cursor.error('LF1011', `expected '${label}' to close literal`, openSpan)
    return cursor.peek().span
  }
  return close.span
}

function parse_list_value(cursor: ParserCursor): AttrValue {
  const open = cursor.advance()
  const items: AttrValue[] = []
  cursor.skipNewlines()

  while (!cursor.at('rbracket') && !cursor.at('eof')) {
    const item = parseAttrValue(cursor)
    if (!item) break
    items.push(item)
    cursor.match('comma')
    cursor.skipNewlines()
  }

  const endSpan = expect_close(cursor, 'rbracket', ']', open.span)
  return { kind: 'list', items, span: mergeSpans(open.span, endSpan) }
}

function read_object_key(cursor: ParserCursor): Token | undefined {
  if (cursor.at('ident') || cursor.at('string')) return cursor.advance()
  return undefined
}

function consume_object_separator(
  cursor: ParserCursor,
  keyName: string,
): boolean {
  if (cursor.match('equals')) return true
  const colon = cursor.match('colon')
  if (colon) {
    cursor.error(
      'LF1011',
      `object entries use '=' instead of ':' after '${keyName}'`,
      colon.span,
      `replace ':' with '='`,
      {
        message: "replace ':' with '='",
        span: colon.span,
        replacement: '=',
      },
    )
    return true
  }
  cursor.error(
    'LF1011',
    `expected '=' after '${keyName}'`,
    cursor.peek().span,
  )
  return false
}

function parse_object_entry(
  cursor: ParserCursor,
  entries: Map<string, AttrValue>,
): boolean {
  const keyTok = read_object_key(cursor)
  if (!keyTok) return false
  if (!consume_object_separator(cursor, keyTok.value)) return false
  const val = parseAttrValue(cursor)
  if (!val) return false
  entries.set(keyTok.value, val)
  return true
}

function parse_object_value(cursor: ParserCursor): AttrValue {
  const open = cursor.advance()
  const entries = new Map<string, AttrValue>()
  cursor.skipNewlines()

  while (!cursor.at('rbrace') && !cursor.at('eof')) {
    if (!parse_object_entry(cursor, entries)) break
    cursor.match('comma')
    cursor.skipNewlines()
  }

  const endSpan = expect_close(cursor, 'rbrace', '}', open.span)
  return { kind: 'object', entries, span: mergeSpans(open.span, endSpan) }
}

function parse_ident_or_wire_attr(cursor: ParserCursor): AttrValue {
  const ep = parseEndpoint(cursor)!
  if (ep.value === 'true' || ep.value === 'false') {
    return { kind: 'boolean', value: ep.value === 'true', span: ep.span }
  }
  if (cursor.at('arrow')) {
    const arrow = cursor.advance()
    const rhs = parseEndpoint(cursor)
    if (rhs) {
      return {
        kind: 'ident',
        value: `${ep.value}${arrow.value}${rhs.value}`,
        span: mergeSpans(ep.span, rhs.span),
      }
    }
  }
  return { kind: 'ident', value: ep.value, span: ep.span }
}

function parse_compound_attr_value(
  cursor: ParserCursor,
  tok: Token,
): AttrValue | undefined {
  if (tok.kind === 'lbracket') return parse_list_value(cursor)
  if (tok.kind === 'lbrace') return parse_object_value(cursor)
  if (tok.kind === 'ident') return parse_ident_or_wire_attr(cursor)
  cursor.error(
    'LF1011',
    `expected attribute value, found '${tok.value || tok.kind}'`,
    tok.span,
  )
  return undefined
}

/**
 * Parses a single attribute value: string, number, boolean, endpoint/wire
 * ref, list `[...]`, or object `{...}`.
 */
export function parseAttrValue(
  cursor: ParserCursor,
): AttrValue | undefined {
  const tok = cursor.peek()
  if (tok.kind === 'string') {
    cursor.advance()
    return { kind: 'string', value: tok.value, span: tok.span }
  }
  if (tok.kind === 'number') {
    cursor.advance()
    return { kind: 'number', value: Number(tok.value), span: tok.span }
  }
  return parse_compound_attr_value(cursor, tok)
}

function skip_removed_bracket_attrs(cursor: ParserCursor): void {
  const open = cursor.advance()
  let depth = 1
  while (!cursor.at('eof') && depth > 0) {
    const tok = cursor.advance()
    if (tok.kind === 'lbracket') depth += 1
    else if (tok.kind === 'rbracket') depth -= 1
  }
  const span = mergeSpans(open.span, cursor.prevSpan(open.span))
  cursor.error(
    'LF1010',
    "bracketed attribute wrappers '[...]' were removed; write space-separated 'key=value' attributes instead",
    span,
    'example: color=blue accent',
  )
}

function parse_inline_key_eq(
  cursor: ParserCursor,
  out: ParsedAttr[],
): void {
  const tok = cursor.advance()
  cursor.advance() // '='
  const value = parseAttrValue(cursor)
  if (value) {
    out.push({
      key: tok.value,
      rawKey: tok.value,
      keySpan: tok.span,
      value,
    })
  }
}

function try_parse_inline_flag(
  cursor: ParserCursor,
  out: ParsedAttr[],
  flagKeys: ReadonlySet<string>,
): boolean {
  const tok = cursor.peek()
  if (!flagKeys.has(tok.value)) return false
  cursor.advance()
  out.push({
    key: tok.value,
    rawKey: tok.value,
    keySpan: tok.span,
    value: { kind: 'boolean', value: true, span: tok.span },
  })
  return true
}

function try_parse_inline_attr(
  cursor: ParserCursor,
  out: ParsedAttr[],
  flagKeys: ReadonlySet<string>,
): boolean {
  if (cursor.at('lbracket')) {
    skip_removed_bracket_attrs(cursor)
    return true
  }
  if (!cursor.at('ident')) return false
  if (cursor.peek(1).kind === 'equals') {
    parse_inline_key_eq(cursor, out)
    return true
  }
  return try_parse_inline_flag(cursor, out, flagKeys)
}

/**
 * Parses zero or more space-separated `key=value` attributes and bare
 * boolean flags (optional commas tolerated). Rejects removed `[...]`
 * attribute wrappers with a diagnostic.
 */
export function parseAttrs(
  cursor: ParserCursor,
  flagKeys: ReadonlySet<string>,
): readonly ParsedAttr[] {
  const out: ParsedAttr[] = []
  while (!cursor.isStmtEnd() && !cursor.at('lbrace')) {
    if (!try_parse_inline_attr(cursor, out, flagKeys)) break
    cursor.match('comma')
  }
  return out
}
