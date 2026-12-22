/**
 * Token types, keyword tables, and lexing result definitions for the
 * Lineform DSL frontend.
 */

import type {
  Align,
  ArrowKind,
  AutoDir,
  AxisDir,
  ChromeStyle,
  Diagnostic,
  Fill,
  GridMode,
  GroupBorder,
  IsoPlane,
  Justify,
  LayoutKind,
  MarkKind,
  NoteSide,
  Projection,
  SequenceFrameKind,
  ShadowStyle,
  ShapeKind,
  Side,
  Span,
  StateKind,
  Variant,
  WallStyle,
  WireCurve,
  WireEndMarker,
  WireMidMarker,
  WireStyle,
} from '#src/ir'

export type TokenKind =
  | 'ident'
  | 'string'
  | 'number'
  | 'arrow'
  | 'range'
  | 'at'
  | 'hash'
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
 * Output of {@link lexLineform}: token stream plus any lexical errors.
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
  'axis',
])

export interface ShapeAlias {
  readonly shape: ShapeKind
  readonly state?: StateKind
}

export const SHAPE_ALIASES: Readonly<Record<string, ShapeAlias>> = {
  start: { shape: 'circle', state: 'initial' },
  end: { shape: 'circle', state: 'terminal' },
}

export const SEQUENCE_FRAME_KINDS: ReadonlySet<SequenceFrameKind> = new Set(
  ['alt', 'loop', 'opt'],
)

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
  'lines',
])

export const GRID_MODES: ReadonlySet<GridMode> = new Set([
  'plan',
  'iso',
  'none',
])

export const ISO_PLANES: ReadonlySet<IsoPlane> = new Set(['xy', 'xz', 'yz'])

export const WALL_STYLES: ReadonlySet<WallStyle> = new Set([
  'solid',
  'dots',
  'layered',
])

export const SHADOW_STYLES: ReadonlySet<ShadowStyle> = new Set([
  'none',
  'dots',
  'soft',
])

export const CHROME_STYLES: ReadonlySet<ChromeStyle> = new Set([
  'none',
  'window',
])

export const RADIUS_NAMES: ReadonlySet<'default' | 'sharp' | 'pill'> =
  new Set(['default', 'sharp', 'pill'])

export const AXIS_DIRS: ReadonlySet<AxisDir> = new Set(['lr', 'tb'])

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
  'dotted',
  'signal',
])

export const WIRE_MID_MARKERS: ReadonlySet<WireMidMarker> = new Set([
  'dot',
  'chevron',
])

export const WIRE_END_MARKERS: ReadonlySet<WireEndMarker> = new Set([
  'none',
  'arrow',
  'dot',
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
  'port_labels',
  'mono',
  'divider',
])

export const STYLE_FLAG_KEYS: ReadonlySet<string> = new Set([
  'accent',
  'port_labels',
  'mono',
  'divider',
])
