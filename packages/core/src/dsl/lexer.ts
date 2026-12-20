/**
 * Fast single-pass `charCodeAt` lexer for the Blueprint DSL with exact
 * `LineIndex` spans and error recovery.
 */

import { LineIndex } from '#src/ir/index.ts'
import type { Diagnostic } from '#src/ir/index.ts'

import type { LexResult, Token, TokenKind } from './tokens.ts'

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
  [CH_COLON, 'colon'],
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

function isDigit(code: number): boolean {
  return code >= CH_0 && code <= CH_9
}

function isAlpha(code: number): boolean {
  const upper = code >= CH_A && code <= CH_Z
  const lower = code >= CH_LOWER_A && code <= CH_LOWER_Z
  return upper || lower || code === CH_UNDERSCORE
}

function isIdentChar(code: number): boolean {
  return isAlpha(code) || isDigit(code)
}

function isHorizontalSpace(code: number): boolean {
  return code === CH_SPACE || code === CH_TAB || code === CH_CR
}

interface LexState {
  readonly src: string
  readonly index: LineIndex
  readonly sourceName?: string
  readonly tokens: Token[]
  readonly diagnostics: Diagnostic[]
  pos: number
}

function emitToken(
  state: LexState,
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

function skipComment(state: LexState): void {
  const { src } = state
  while (state.pos < src.length && src.charCodeAt(state.pos) !== CH_LF) {
    state.pos += 1
  }
}

function decodeEscape(code: number, raw: string): string {
  return ESCAPE_MAP.get(code) ?? raw
}

function readEscape(state: LexState): string {
  state.pos += 1
  if (state.pos >= state.src.length) return '\\'
  const next = state.src.charCodeAt(state.pos)
  const raw = state.src[state.pos] ?? ''
  state.pos += 1
  return decodeEscape(next, raw)
}

function scanStringStep(state: LexState, ch: number): string {
  if (ch === CH_BSLASH) return readEscape(state)
  const char = state.src[state.pos] ?? ''
  state.pos += 1
  return char
}

function scanString(state: LexState, quote: number): void {
  const start = state.pos
  state.pos += 1
  let out = ''

  while (state.pos < state.src.length) {
    const ch = state.src.charCodeAt(state.pos)
    if (ch === quote) {
      state.pos += 1
      emitToken(state, 'string', out, start, state.pos)
      return
    }
    if (ch === CH_LF) break
    out += scanStringStep(state, ch)
  }

  emitUnterminatedString(state, quote, start, out)
}

function emitUnterminatedString(
  state: LexState,
  quote: number,
  start: number,
  out: string,
): void {
  const quoteChar = String.fromCharCode(quote)
  state.diagnostics.push({
    code: 'BP1001',
    severity: 'error',
    message: 'unterminated string literal',
    span: state.index.span(start, state.pos, state.sourceName),
    hint: `close the string with ${quoteChar}`,
  })
  emitToken(state, 'string', out, start, state.pos)
}

function scanDigits(state: LexState): void {
  while (
    state.pos < state.src.length &&
    isDigit(state.src.charCodeAt(state.pos))
  ) {
    state.pos += 1
  }
}

function scanNumber(state: LexState): void {
  const start = state.pos
  if (state.src.charCodeAt(state.pos) === CH_MINUS) state.pos += 1
  scanDigits(state)
  const isFraction =
    state.src.charCodeAt(state.pos) === CH_DOT &&
    isDigit(state.src.charCodeAt(state.pos + 1))
  if (isFraction) {
    state.pos += 1
    scanDigits(state)
  }
  emitToken(
    state,
    'number',
    state.src.slice(start, state.pos),
    start,
    state.pos,
  )
}

function canContinueIdent(src: string, pos: number): boolean {
  const ch = src.charCodeAt(pos)
  if (isIdentChar(ch)) return true
  return ch === CH_MINUS && isIdentChar(src.charCodeAt(pos + 1))
}

function scanIdent(state: LexState): void {
  const start = state.pos
  state.pos += 1
  while (
    state.pos < state.src.length &&
    canContinueIdent(state.src, state.pos)
  ) {
    state.pos += 1
  }
  emitToken(
    state,
    'ident',
    state.src.slice(start, state.pos),
    start,
    state.pos,
  )
}

function scanMinus(state: LexState): void {
  const start = state.pos
  const next = state.src.charCodeAt(start + 1)
  if (next === CH_GT) {
    state.pos += 2
    emitToken(state, 'arrow', '->', start, state.pos)
    return
  }
  if (next === CH_MINUS) {
    state.pos += 2
    emitToken(state, 'arrow', '--', start, state.pos)
    return
  }
  if (isDigit(next)) {
    scanNumber(state)
    return
  }
  reportUnexpected(state)
}

function scanLessThan(state: LexState): void {
  const start = state.pos
  if (state.src.charCodeAt(start + 1) !== CH_MINUS) {
    reportUnexpected(state)
    return
  }
  const isBoth = state.src.charCodeAt(start + 2) === CH_GT
  state.pos += isBoth ? 3 : 2
  emitToken(state, 'arrow', isBoth ? '<->' : '<-', start, state.pos)
}

function scanDot(state: LexState): void {
  const start = state.pos
  if (state.src.charCodeAt(start + 1) === CH_DOT) {
    state.pos += 2
    emitToken(state, 'range', '..', start, state.pos)
    return
  }
  state.pos += 1
  emitToken(state, 'dot', '.', start, state.pos)
}

function scanSlash(state: LexState): void {
  if (state.src.charCodeAt(state.pos + 1) === CH_SLASH) {
    skipComment(state)
    return
  }
  reportUnexpected(state)
}

function reportUnexpected(state: LexState): void {
  const start = state.pos
  const ch = state.src[start] ?? ''
  state.pos += 1
  state.diagnostics.push({
    code: 'BP1002',
    severity: 'error',
    message: `unexpected character '${ch}'`,
    span: state.index.span(start, state.pos, state.sourceName),
    hint: 'remove this character or wrap text in quotes',
  })
}

function scanComplexToken(state: LexState, ch: number): void {
  if (ch === CH_DQUOTE || ch === CH_SQUOTE) {
    scanString(state, ch)
    return
  }
  if (ch === CH_MINUS) {
    scanMinus(state)
    return
  }
  if (ch === CH_LT) {
    scanLessThan(state)
    return
  }
  scanRestToken(state, ch)
}

function scanRestToken(state: LexState, ch: number): void {
  if (ch === CH_DOT) {
    scanDot(state)
    return
  }
  if (ch === CH_SLASH) {
    scanSlash(state)
    return
  }
  if (isDigit(ch)) {
    scanNumber(state)
    return
  }
  if (isAlpha(ch)) {
    scanIdent(state)
    return
  }
  reportUnexpected(state)
}

function scanNext(state: LexState): void {
  const ch = state.src.charCodeAt(state.pos)
  if (isHorizontalSpace(ch)) {
    state.pos += 1
    return
  }
  if (ch === CH_HASH) {
    skipComment(state)
    return
  }
  const simple = SINGLE_CHAR_TOKENS.get(ch)
  if (simple) {
    const start = state.pos
    state.pos += 1
    emitToken(state, simple, state.src[start] ?? '', start, state.pos)
    return
  }
  scanComplexToken(state, ch)
}

/**
 * Lexes Blueprint DSL source text in a single pass with exact source spans
 * and non-fatal error recovery.
 */
export function lexBlueprint(
  source: string,
  sourceName?: string,
): LexResult {
  const state: LexState = {
    src: source,
    index: new LineIndex(source),
    sourceName,
    tokens: [],
    diagnostics: [],
    pos: 0,
  }

  while (state.pos < source.length) {
    scanNext(state)
  }

  emitToken(state, 'eof', '', source.length, source.length)
  return { tokens: state.tokens, diagnostics: state.diagnostics }
}
