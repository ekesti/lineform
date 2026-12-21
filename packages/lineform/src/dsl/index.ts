import { formatLineform } from './format'
import { lexLineform } from './lexer'
import { parseLineform } from './parser'

export const DSL_MODULE_READY = true as const

export { formatLineform, lexLineform, parseLineform }

export type { LexResult, Token, TokenKind } from './tokens'
export type { ParseResult } from './parser'
