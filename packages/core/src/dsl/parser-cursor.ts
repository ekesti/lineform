/**
 * Token cursor, diagnostic emission, error recovery synchronization, and
 * generic value/attribute parsing for the Blueprint DSL parser.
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

const SNAKE_RE = /_([a-z])/g

/**
 * Normalizes `snake_case` attribute names to `camelCase`.
 */
export function normalizeAttrKey(raw: string): string {
  return raw.replace(SNAKE_RE, (_, ch: string) => ch.toUpperCase())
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

function skip_endpoint_segments(
  cursor: ParserCursor,
  start: number,
): number {
  let i = start
  while (
    cursor.peek(i).kind === 'dot' &&
    cursor.peek(i + 1).kind === 'ident'
  ) {
    i += 2
  }
  return i
}

/**
 * Checks whether the current statement begins with a wire endpoint
 * immediately followed by an arrow token.
 */
export function isWireStart(cursor: ParserCursor): boolean {
  if (cursor.peek(0).kind !== 'ident') return false
  let i = skip_endpoint_segments(cursor, 1)
  if (
    cursor.peek(i).kind === 'colon' &&
    cursor.peek(i + 1).kind === 'number'
  ) {
    i += 2
  }
  return cursor.peek(i).kind === 'arrow'
}

function read_endpoint_along(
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

/**
 * Parses a dotted endpoint with optional `:along` suffix (e.g.
 * `edge.api.s:0.25`).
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

  return read_endpoint_along(cursor, { value: text, span })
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
      'BP1011',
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
    cursor.error('BP1011', `expected '${label}' to close literal`, openSpan)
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

function parse_object_entry(
  cursor: ParserCursor,
  entries: Map<string, AttrValue>,
): boolean {
  const keyTok = read_object_key(cursor)
  if (!keyTok) return false
  if (!cursor.match('colon') && !cursor.match('equals')) {
    cursor.error(
      'BP1011',
      `expected ':' or '=' after '${keyTok.value}'`,
      cursor.peek().span,
    )
    return false
  }
  const val = parseAttrValue(cursor)
  if (!val) return false
  entries.set(normalizeAttrKey(keyTok.value), val)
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

function read_ident_colon_suffix(
  cursor: ParserCursor,
  ep: Spanned<string>,
): AttrValue {
  if (cursor.at('colon') && cursor.peek(1).kind === 'ident') {
    cursor.advance()
    const rhs = cursor.advance()
    return {
      kind: 'ident',
      value: `${ep.value}:${rhs.value}`,
      span: mergeSpans(ep.span, rhs.span),
    }
  }
  return { kind: 'ident', value: ep.value, span: ep.span }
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
  return read_ident_colon_suffix(cursor, ep)
}

function parse_compound_attr_value(
  cursor: ParserCursor,
  tok: Token,
): AttrValue | undefined {
  if (tok.kind === 'lbracket') return parse_list_value(cursor)
  if (tok.kind === 'lbrace') return parse_object_value(cursor)
  if (tok.kind === 'ident') return parse_ident_or_wire_attr(cursor)
  cursor.error(
    'BP1011',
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

function parse_bare_string_bracket_attr(
  cursor: ParserCursor,
  out: ParsedAttr[],
): boolean {
  const strTok = cursor.advance()
  out.push({
    key: 'fields',
    rawKey: 'fields',
    keySpan: strTok.span,
    value: { kind: 'string', value: strTok.value, span: strTok.span },
  })
  return true
}

function parse_named_bracket_attr(
  cursor: ParserCursor,
  out: ParsedAttr[],
): void {
  const keyTok = cursor.advance()
  const key = normalizeAttrKey(keyTok.value)
  if (!cursor.match('equals')) {
    out.push({
      key,
      rawKey: keyTok.value,
      keySpan: keyTok.span,
      value: { kind: 'boolean', value: true, span: keyTok.span },
    })
    return
  }
  const value = parseAttrValue(cursor)
  if (value) {
    out.push({ key, rawKey: keyTok.value, keySpan: keyTok.span, value })
  }
}

function parse_one_bracket_attr(
  cursor: ParserCursor,
  out: ParsedAttr[],
): boolean {
  if (cursor.at('string')) {
    return parse_bare_string_bracket_attr(cursor, out)
  }
  if (cursor.at('ident')) {
    parse_named_bracket_attr(cursor, out)
    return true
  }
  const tok = cursor.advance()
  cursor.error(
    'BP1010',
    `expected attribute name inside '[...]', found '${tok.value || tok.kind}'`,
    tok.span,
  )
  return true
}

function parse_bracket_attrs(
  cursor: ParserCursor,
  out: ParsedAttr[],
): void {
  const open = cursor.advance()
  cursor.skipNewlines()
  while (!cursor.at('rbracket') && !cursor.at('eof')) {
    if (!parse_one_bracket_attr(cursor, out)) break
    cursor.match('comma')
    cursor.skipNewlines()
  }
  if (!cursor.match('rbracket')) {
    cursor.error('BP1011', "expected ']' to close attributes", open.span)
  }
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
      key: normalizeAttrKey(tok.value),
      rawKey: tok.value,
      keySpan: tok.span,
      value,
    })
  }
}

function try_parse_inline_attr(
  cursor: ParserCursor,
  out: ParsedAttr[],
  flagKeys: ReadonlySet<string>,
): boolean {
  if (cursor.at('lbracket')) {
    parse_bracket_attrs(cursor, out)
    return true
  }
  if (!cursor.at('ident')) return false
  if (cursor.peek(1).kind === 'equals') {
    parse_inline_key_eq(cursor, out)
    return true
  }
  return try_parse_inline_flag(cursor, out, flagKeys)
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
    key: normalizeAttrKey(tok.value),
    rawKey: tok.value,
    keySpan: tok.span,
    value: { kind: 'boolean', value: true, span: tok.span },
  })
  return true
}

/**
 * Parses zero or more inline `key=value`, bare boolean flags, and `[...]`
 * bracketed attribute lists.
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
