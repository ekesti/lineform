/**
 * Token types, keyword tables, and lexing result definitions for the
 * Blueprint DSL frontend.
 */

import type {
  Align,
  ArrowKind,
  AutoDir,
  Diagnostic,
  Fill,
  GroupBorder,
  Justify,
  LayoutKind,
  MarkKind,
  NoteSide,
  Projection,
  SequenceFrameKind,
  ShapeKind,
  Side,
  Span,
  StateKind,
  Tone,
  Variant,
  WireCurve,
  WireStyle,
} from '#src/ir/index.ts'

export type TokenKind =
  | 'ident'
  | 'string'
  | 'number'
  | 'arrow'
  | 'range'
  | 'colon'
  | 'dot'
  | 'equals'
  | 'comma'
  | 'lbrace'
  | 'rbrace'
  | 'lbracket'
  | 'rbracket'
  | 'semi'
  | 'newline'
  | 'eof'

/**
 * A single lexical token with its source {@link Span}.
 */
export interface Token {
  readonly kind: TokenKind
  readonly value: string
  readonly span: Span
}

/**
 * Output of {@link lexBlueprint}: token stream plus any lexical errors.
 */
export interface LexResult {
  readonly tokens: readonly Token[]
  readonly diagnostics: readonly Diagnostic[]
}

export const CONTAINER_KINDS: ReadonlySet<LayoutKind> = new Set([
  'row',
  'col',
  'grid',
  'group',
  'lanes',
  'lane',
  'stack',
  'auto',
  'manual',
  'sequence',
])

export const SHAPE_KINDS: ReadonlySet<ShapeKind> = new Set([
  'box',
  'plate',
  'store',
  'bus',
  'chip',
  'circle',
  'bar',
  'label',
  'region',
  'diamond',
  'cards',
  'record',
  'packet',
])

export interface ShapeAlias {
  readonly shape: ShapeKind
  readonly state?: StateKind
}

export const SHAPE_ALIASES: Readonly<Record<string, ShapeAlias>> = {
  participant: { shape: 'box' },
  start: { shape: 'circle', state: 'initial' },
  end: { shape: 'circle', state: 'terminal' },
}

export const SEQUENCE_FRAME_KINDS: ReadonlySet<SequenceFrameKind> = new Set(
  ['alt', 'else', 'loop', 'opt'],
)

export const TONES: ReadonlySet<Tone> = new Set([
  'accent',
  'ok',
  'warn',
  'danger',
  'info',
  'muted',
])

export const WIRE_CURVES: ReadonlySet<WireCurve> = new Set([
  'ortho',
  'smooth',
])

export const STATE_KINDS: ReadonlySet<StateKind> = new Set([
  'initial',
  'terminal',
])

export const VARIANTS: ReadonlySet<Variant> = new Set([
  'draft',
  'sketch',
  'technical',
  'minimal',
])

export const PROJECTIONS: ReadonlySet<Projection> = new Set(['plan', 'iso'])

export const FILLS: ReadonlySet<Fill> = new Set([
  'none',
  'hatch',
  'dots',
  'grid',
  'solid',
  'accent',
])

export const ALIGNS: ReadonlySet<Align> = new Set([
  'start',
  'center',
  'end',
  'stretch',
])

export const JUSTIFIES: ReadonlySet<Justify> = new Set([
  'start',
  'center',
  'end',
  'between',
])

export const AUTO_DIRS: ReadonlySet<AutoDir> = new Set([
  'lr',
  'tb',
  'rl',
  'bt',
])

export const WIRE_STYLES: ReadonlySet<WireStyle> = new Set([
  'line',
  'dashed',
  'signal',
])

export const ARROW_KINDS: ReadonlySet<ArrowKind> = new Set([
  'end',
  'start',
  'both',
  'none',
])

export const GROUP_BORDERS: ReadonlySet<GroupBorder> = new Set([
  'dashed',
  'solid',
  'none',
])

export const NOTE_SIDES: ReadonlySet<NoteSide> = new Set([
  'n',
  'ne',
  'e',
  'se',
  's',
  'sw',
  'w',
  'nw',
])

export const MARK_KINDS: ReadonlySet<MarkKind> = new Set([
  'orbit',
  'target',
  'cross',
  'axis',
])

export const SIDES: ReadonlySet<Side> = new Set(['n', 'e', 's', 'w'])

export const NODE_FLAG_KEYS: ReadonlySet<string> = new Set([
  'accent',
  'wrap',
])
