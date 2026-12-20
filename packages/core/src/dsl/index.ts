import { formatBlueprint } from './format.ts'
import { lexBlueprint } from './lexer.ts'
import { parseBlueprint } from './parser.ts'

export const DSL_MODULE_READY = true as const

export { formatBlueprint, lexBlueprint, parseBlueprint }

export type { LexResult, Token, TokenKind } from './tokens.ts'
export type { ParseResult } from './parser.ts'
