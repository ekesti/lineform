/**
 * Fast single-pass `charCodeAt` lexer for the Lineform DSL with exact
 * `LineIndex` spans and error recovery.
 */

import { LineIndex } from '#src/ir'
import type { Diagnostic } from '#src/ir'

import type { LexResult, Token, TokenKind } from './tokens'

const CH_TAB = 9
const CH_LF = 10
const CH_CR = 13
const CH_SPACE = 32
const CH_DQUOTE = 34
const CH_HASH = 35
const CH_SQUOTE = 39
const CH_COMMA = 44
const CH_MINUS = 45
const CH_DOT = 46
const CH_SLASH = 47
const CH_0 = 48
const CH_9 = 57
const CH_COLON = 58
const CH_SEMI = 59
const CH_LT = 60
const CH_EQ = 61
const CH_GT = 62
const CH_AT = 64
const CH_A = 65
const CH_Z = 90
const CH_LBRACKET = 91
const CH_BSLASH = 92
const CH_RBRACKET = 93
const CH_UNDERSCORE = 95
const CH_LOWER_A = 97
const CH_LOWER_Z = 122
const CH_LBRACE = 123
const CH_RBRACE = 125

const SINGLE_CHAR_TOKENS: ReadonlyMap<number, TokenKind> = new Map([
  [CH_AT, 'at'],
  [CH_EQ, 'equals'],
  [CH_COMMA, 'comma'],
  [CH_LBRACE, 'lbrace'],
  [CH_RBRACE, 'rbrace'],
  [CH_LBRACKET, 'lbracket'],
  [CH_RBRACKET, 'rbracket'],
  [CH_SEMI, 'semi'],
  [CH_LF, 'newline'],
])

const ESCAPE_MAP: ReadonlyMap<number, string> = new Map([
  [110, '\n'], // n
  [116, '\t'], // t
  [114, '\r'], // r
  [CH_DQUOTE, '"'],
  [CH_SQUOTE, "'"],
  [CH_BSLASH, '\\'],
])

function is_digit(code: number): boolean {
  return code >= CH_0 && code <= CH_9
}

function is_alpha(code: number): boolean {
  const upper = code >= CH_A && code <= CH_Z
  const lower = code >= CH_LOWER_A && code <= CH_LOWER_Z
  return upper || lower || code === CH_UNDERSCORE
}

function is_ident_char(code: number): boolean {
  return is_alpha(code) || is_digit(code)
}

function is_horizontal_space(code: number): boolean {
  return code === CH_SPACE || code === CH_TAB || code === CH_CR
}

interface _LexState {
  readonly src: string
  readonly index: LineIndex
  readonly sourceName?: string
  readonly tokens: Token[]
  readonly diagnostics: Diagnostic[]
  pos: number
}

function emit_token(
  state: _LexState,
  kind: TokenKind,
  value: string,
  start: number,
  end: number,
): void {
  state.tokens.push({
    kind,
    value,
    span: state.index.span(start, end, state.sourceName),
  })
}

function skip_comment(state: _LexState): void {
  const { src } = state
  while (state.pos < src.length && src.charCodeAt(state.pos) !== CH_LF) {
    state.pos += 1
  }
}

function decode_escape(code: number, raw: string): string {
  return ESCAPE_MAP.get(code) ?? raw
}

function read_escape(state: _LexState): string {
  state.pos += 1
  if (state.pos >= state.src.length) return '\\'
  const next = state.src.charCodeAt(state.pos)
  const raw = state.src[state.pos] ?? ''
  state.pos += 1
  return decode_escape(next, raw)
}

function scan_string_step(state: _LexState, ch: number): string {
  if (ch === CH_BSLASH) return read_escape(state)
  const char = state.src[state.pos] ?? ''
  state.pos += 1
  return char
}

function scan_string(state: _LexState, quote: number): void {
  const start = state.pos
  state.pos += 1
  let out = ''

  while (state.pos < state.src.length) {
    const ch = state.src.charCodeAt(state.pos)
    if (ch === quote) {
      state.pos += 1
      emit_token(state, 'string', out, start, state.pos)
      return
    }
    if (ch === CH_LF) break
    out += scan_string_step(state, ch)
  }

  emit_unterminated_string(state, quote, start, out)
}

function emit_unterminated_string(
  state: _LexState,
  quote: number,
  start: number,
  out: string,
): void {
  const quoteChar = String.fromCharCode(quote)
  state.diagnostics.push({
    code: 'LF1001',
    severity: 'error',
    message: 'unterminated string literal',
    span: state.index.span(start, state.pos, state.sourceName),
    hint: `close the string with ${quoteChar}`,
  })
  emit_token(state, 'string', out, start, state.pos)
}

function scan_digits(state: _LexState): void {
  while (
    state.pos < state.src.length &&
    is_digit(state.src.charCodeAt(state.pos))
  ) {
    state.pos += 1
  }
}

function scan_number(state: _LexState): void {
  const start = state.pos
  if (state.src.charCodeAt(state.pos) === CH_MINUS) state.pos += 1
  scan_digits(state)
  const isFraction =
    state.src.charCodeAt(state.pos) === CH_DOT &&
    is_digit(state.src.charCodeAt(state.pos + 1))
  if (isFraction) {
    state.pos += 1
    scan_digits(state)
  }
  emit_token(
    state,
    'number',
    state.src.slice(start, state.pos),
    start,
    state.pos,
  )
}

function can_continue_ident(src: string, pos: number): boolean {
  const ch = src.charCodeAt(pos)
  if (is_ident_char(ch)) return true
  return ch === CH_MINUS && is_ident_char(src.charCodeAt(pos + 1))
}

function scan_ident(state: _LexState): void {
  const start = state.pos
  state.pos += 1
  while (
    state.pos < state.src.length &&
    can_continue_ident(state.src, state.pos)
  ) {
    state.pos += 1
  }
  emit_token(
    state,
    'ident',
    state.src.slice(start, state.pos),
    start,
    state.pos,
  )
}

function scan_double_minus(state: _LexState, start: number): void {
  const isDashedRight = state.src.charCodeAt(start + 2) === CH_GT
  state.pos += isDashedRight ? 3 : 2
  emit_token(state, 'arrow', isDashedRight ? '-->' : '--', start, state.pos)
}

function scan_minus(state: _LexState): void {
  const start = state.pos
  const next = state.src.charCodeAt(start + 1)
  if (next === CH_GT) {
    state.pos += 2
    emit_token(state, 'arrow', '->', start, state.pos)
    return
  }
  if (next === CH_MINUS) {
    scan_double_minus(state, start)
    return
  }
  if (is_digit(next)) {
    scan_number(state)
    return
  }
  report_unexpected(state)
}

function scan_dashed_left(state: _LexState, start: number): void {
  const isDashedBoth = state.src.charCodeAt(start + 3) === CH_GT
  state.pos += isDashedBoth ? 4 : 3
  emit_token(
    state,
    'arrow',
    isDashedBoth ? '<-->' : '<--',
    start,
    state.pos,
  )
}

function scan_less_than(state: _LexState): void {
  const start = state.pos
  if (state.src.charCodeAt(start + 1) !== CH_MINUS) {
    report_unexpected(state)
    return
  }
  const third = state.src.charCodeAt(start + 2)
  if (third === CH_MINUS) {
    scan_dashed_left(state, start)
    return
  }
  const isBoth = third === CH_GT
  state.pos += isBoth ? 3 : 2
  emit_token(state, 'arrow', isBoth ? '<->' : '<-', start, state.pos)
}

function scan_colon(state: _LexState): void {
  const start = state.pos
  if (state.src.charCodeAt(start + 1) === CH_COLON) {
    state.pos += 2
    emit_token(state, 'dcolon', '::', start, state.pos)
    return
  }
  state.pos += 1
  emit_token(state, 'colon', ':', start, state.pos)
}

function scan_dot(state: _LexState): void {
  const start = state.pos
  if (state.src.charCodeAt(start + 1) === CH_DOT) {
    state.pos += 2
    emit_token(state, 'range', '..', start, state.pos)
    return
  }
  state.pos += 1
  emit_token(state, 'dot', '.', start, state.pos)
}

function scan_slash(state: _LexState): void {
  if (state.src.charCodeAt(state.pos + 1) === CH_SLASH) {
    skip_comment(state)
    return
  }
  report_unexpected(state)
}

function report_unexpected(state: _LexState): void {
  const start = state.pos
  const ch = state.src[start] ?? ''
  state.pos += 1
  state.diagnostics.push({
    code: 'LF1002',
    severity: 'error',
    message: `unexpected character '${ch}'`,
    span: state.index.span(start, state.pos, state.sourceName),
    hint: 'remove this character or wrap text in quotes',
  })
}

function scan_complex_token(state: _LexState, ch: number): void {
  if (ch === CH_DQUOTE || ch === CH_SQUOTE) {
    scan_string(state, ch)
    return
  }
  if (ch === CH_COLON) {
    scan_colon(state)
    return
  }
  if (ch === CH_MINUS) {
    scan_minus(state)
    return
  }
  scan_rest_token(state, ch)
}

function scan_rest_token(state: _LexState, ch: number): void {
  if (ch === CH_LT) {
    scan_less_than(state)
    return
  }
  if (ch === CH_DOT) {
    scan_dot(state)
    return
  }
  if (ch === CH_SLASH) {
    scan_slash(state)
    return
  }
  scan_atom_token(state, ch)
}

function scan_atom_token(state: _LexState, ch: number): void {
  if (is_digit(ch)) {
    scan_number(state)
    return
  }
  if (is_alpha(ch)) {
    scan_ident(state)
    return
  }
  report_unexpected(state)
}

function scan_next(state: _LexState): void {
  const ch = state.src.charCodeAt(state.pos)
  if (is_horizontal_space(ch)) {
    state.pos += 1
    return
  }
  if (ch === CH_HASH) {
    skip_comment(state)
    return
  }
  const simple = SINGLE_CHAR_TOKENS.get(ch)
  if (simple) {
    const start = state.pos
    state.pos += 1
    emit_token(state, simple, state.src[start] ?? '', start, state.pos)
    return
  }
  scan_complex_token(state, ch)
}

/**
 * Lexes Lineform DSL source text in a single pass with exact source spans
 * and non-fatal error recovery.
 */
export function lexLineform(
  source: string,
  sourceName?: string,
): LexResult {
  const state: _LexState = {
    src: source,
    index: new LineIndex(source),
    sourceName,
    tokens: [],
    diagnostics: [],
    pos: 0,
  }

  while (state.pos < source.length) {
    scan_next(state)
  }

  emit_token(state, 'eof', '', source.length, source.length)
  return { tokens: state.tokens, diagnostics: state.diagnostics }
}
