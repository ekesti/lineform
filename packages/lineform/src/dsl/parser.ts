/**
 * Error-recovering recursive-descent parser for the Lineform v0.2.0 DSL.
 */

import { findClosest } from '#src/analyze/levenshtein'
import { setSubSpan } from '#src/analyze/spans'
import {
  BUILTIN_THEME_SET,
  isSafeSvgPath,
  isSafeViewBox,
  mergeSpans,
} from '#src/ir'
import type {
  Align,
  ArrowKind,
  ChromeStyle,
  ColorValue,
  Diagnostic,
  DimSpec,
  Fill,
  GridSpec,
  GroupBorder,
  Justify,
  LanePhaseSpec,
  LayerSpec,
  LayoutKind,
  LineformSpec,
  MarkKind,
  MarkSpec,
  NodeSpec,
  NoteSide,
  NoteSpec,
  Point,
  Projection,
  RadiusStyle,
  SequenceBranchSpec,
  SequenceFrameKind,
  SequenceFrameSpec,
  SequenceItemSpec,
  ShadowStyle,
  ShapeKind,
  Span,
  StepSpec,
  StylePresetSpec,
  SymbolDef,
  Variant,
  WallStyle,
  WireCurve,
  WireEndMarker,
  WireMidMarker,
  WireSpec,
  WireStyle,
} from '#src/ir'

import { lexLineform } from './lexer'
import {
  asBoolean,
  asColor,
  asEnum,
  asNumber,
  asPoint,
  asPositiveNumber,
  asRadius,
  asSpannedUseList,
  asString,
  asStringList,
  asTargetValue,
  recordItemSubSpans,
  reportUnknownAttr,
} from './parser-attrs'
import {
  ParserCursor,
  isWireStart,
  parseAttrs,
  parseNumber,
  parsePoint,
  parseTarget,
} from './parser-cursor'
import type { ParsedAttr, Spanned } from './parser-cursor'
import {
  parseContainerNode,
  parseShapeNode,
  parseWireChain,
} from './parser-nodes'
import type { BlockTarget } from './parser-nodes'
import {
  ALIGNS,
  ARROW_KINDS,
  CHROME_STYLES,
  CONTAINER_KINDS,
  FILLS,
  GRID_MODES,
  GROUP_BORDERS,
  JUSTIFIES,
  MARK_KINDS,
  NOTE_SIDES,
  PROJECTIONS,
  SEQUENCE_FRAME_KINDS,
  SHADOW_STYLES,
  SHAPE_ALIASES,
  SHAPE_KINDS,
  STYLE_FLAG_KEYS,
  VARIANTS,
  WALL_STYLES,
  WIRE_CURVES,
  WIRE_END_MARKERS,
  WIRE_MID_MARKERS,
  WIRE_STYLES,
} from './tokens'

/**
 * Output of {@link parseLineform}: parsed {@link LineformSpec} plus all
 * lexing and parsing diagnostics.
 */
export interface ParseResult {
  readonly spec: LineformSpec
  readonly diagnostics: readonly Diagnostic[]
}

interface _MutableLineform {
  title?: string
  caption?: string
  variant?: Variant
  theme?: string
  accent?: ColorValue
  projection?: Projection
  grid?: GridSpec
  canvas?: Point
  origin?: Point
  seed?: number
  portLabels?: boolean
  symbols: Record<string, SymbolDef>
  styles: StylePresetSpec[]
  nodes: NodeSpec[]
  wires: WireSpec[]
  dims: DimSpec[]
  notes: NoteSpec[]
  marks: MarkSpec[]
  steps: StepSpec[]
  layers: LayerSpec[]
}

const ACCENT_FLAGS: ReadonlySet<string> = new Set(['accent'])
const LAYER_FLAGS: ReadonlySet<string> = new Set(['visible'])
const GRID_FLAGS: ReadonlySet<string> = new Set(['dashed'])
const GRID_ATTRS: ReadonlySet<string> = new Set(['dashed'])
const SYMBOL_ATTRS: ReadonlySet<string> = new Set(['path', 'view_box'])
const EMPTY_FLAGS: ReadonlySet<string> = new Set()

const DIM_ATTRS = new Set([
  'label',
  'offset',
  'accent',
  'color',
  'layer',
  'use',
])
const PHASE_ATTRS = new Set([
  'label',
  'from',
  'to',
  'accent',
  'color',
  'layer',
  'use',
])
const NOTE_ATTRS = new Set(['at', 'side', 'dist', 'text', 'n', 'layer'])
const MARK_ATTRS = new Set([
  'r',
  'to',
  'ticks',
  'labels',
  'accent',
  'color',
  'layer',
  'use',
])
const STEP_ATTRS = new Set([
  'id',
  'title',
  'caption',
  'focus',
  'wires',
  'layers',
])
const LAYER_ATTRS = new Set(['label', 'visible'])

const ALL_NODE_KINDS = new Set<string>([
  ...CONTAINER_KINDS,
  ...SHAPE_KINDS,
  ...Object.keys(SHAPE_ALIASES),
])

function read_optional_string(cursor: ParserCursor): string | undefined {
  return cursor.at('string') ? cursor.advance().value : undefined
}

function is_named_node_start(cursor: ParserCursor): boolean {
  return cursor.at('ident') && cursor.peek(1).kind === 'colon'
}

function parse_inline_text_and_attrs(
  cursor: ParserCursor,
  flags: ReadonlySet<string>,
): {
  readonly text: string | undefined
  readonly attrs: readonly ParsedAttr[]
} {
  const preText = read_optional_string(cursor)
  const preAttrs = parseAttrs(cursor, flags)
  if (preText !== undefined) return { text: preText, attrs: preAttrs }
  const postText = read_optional_string(cursor)
  if (postText === undefined) return { text: undefined, attrs: preAttrs }
  const postAttrs = parseAttrs(cursor, flags)
  return { text: postText, attrs: [...preAttrs, ...postAttrs] }
}

/* -------------------------------------------------------------------------- */
/* Scoped annotations: dim, note, mark                                        */
/* -------------------------------------------------------------------------- */

interface _MutableDim {
  from: string | Point
  to: string | Point
  label?: string
  offset?: number
  accent?: boolean
  color?: ColorValue
  layer?: string
  use?: readonly string[]
  span?: Span
}

const DIM_HANDLERS: Readonly<
  Record<string, (c: ParserCursor, d: _MutableDim, a: ParsedAttr) => void>
> = {
  label: (c, d, a) => {
    d.label = asString(c, a.value, a.rawKey) ?? d.label
  },
  offset: (c, d, a) => {
    d.offset = asNumber(c, a.value, a.rawKey) ?? d.offset
  },
  accent: (c, d, a) => {
    d.accent = asBoolean(c, a.value, a.rawKey) ?? d.accent
  },
  color: (c, d, a) => {
    const v = asColor(c, a.value)
    if (v !== undefined) {
      d.color = v
      setSubSpan(d, 'color', a.value.span)
    }
  },
  layer: (c, d, a) => {
    const v = asString(c, a.value, a.rawKey)
    if (v) {
      d.layer = v
      setSubSpan(d, 'layer', a.value.span)
    }
  },
  use: (c, d, a) => {
    const items = asSpannedUseList(c, a.value)
    if (items) {
      d.use = recordItemSubSpans('use', items, (k, sp) => {
        setSubSpan(d, k, sp)
      })
      setSubSpan(d, 'use', a.value.span)
    }
  },
}

function build_dim_spec(
  cursor: ParserCursor,
  from: Spanned<string | Point>,
  to: Spanned<string | Point>,
  inlineLabel: string | undefined,
  attrs: readonly ParsedAttr[],
  startSpan: Span,
): DimSpec {
  const dim: _MutableDim = {
    from: from.value,
    to: to.value,
    ...(inlineLabel !== undefined ? { label: inlineLabel } : {}),
    span: mergeSpans(startSpan, cursor.prevSpan(to.span)),
  }
  setSubSpan(dim, 'from', from.span)
  setSubSpan(dim, 'to', to.span)
  for (const attr of attrs) {
    const handler = DIM_HANDLERS[attr.key]
    if (handler) handler(cursor, dim, attr)
    else reportUnknownAttr(cursor, attr, DIM_ATTRS, 'dim')
  }
  return dim
}

function parse_dim_stmt(cursor: ParserCursor, dims: DimSpec[]): void {
  const kw = cursor.advance()
  const from = parseTarget(cursor)
  if (!from || !cursor.match('range')) {
    cursor.error(
      'LF1011',
      "expected 'dim <from> .. <to>'",
      mergeSpans(kw.span, cursor.peek().span),
      'example: dim a#w .. b#e "12u" offset=-1.5',
    )
    cursor.syncToStmtEnd()
    return
  }
  const to = parseTarget(cursor)
  if (!to) {
    cursor.error('LF1011', "expected target after '..'", cursor.peek().span)
    cursor.syncToStmtEnd()
    return
  }
  const { text: label, attrs } = parse_inline_text_and_attrs(
    cursor,
    ACCENT_FLAGS,
  )
  dims.push(build_dim_spec(cursor, from, to, label, attrs, kw.span))
}

interface _MutableNote {
  to: string | Point
  at?: Point
  side?: NoteSide
  dist?: number
  text: string
  n?: number | string
  layer?: string
  span?: Span
}

const NOTE_HANDLERS: Readonly<
  Record<string, (c: ParserCursor, n: _MutableNote, a: ParsedAttr) => void>
> = {
  at: (c, n, a) => {
    n.at = asPoint(c, a.value, a.rawKey) ?? n.at
  },
  side: (c, n, a) => {
    n.side = asEnum(c, a.value, NOTE_SIDES, 'note side') ?? n.side
  },
  dist: (c, n, a) => {
    n.dist = asNumber(c, a.value, a.rawKey) ?? n.dist
  },
  text: (c, n, a) => {
    n.text = asString(c, a.value, a.rawKey) ?? n.text
  },
  n: (c, n, a) => {
    if (a.value.kind === 'number') {
      n.n = a.value.value
    } else {
      n.n = asString(c, a.value, a.rawKey) ?? n.n
    }
  },
  layer: (c, n, a) => {
    const v = asString(c, a.value, a.rawKey)
    if (v) {
      n.layer = v
      setSubSpan(n, 'layer', a.value.span)
    }
  },
}

function build_note_spec(
  cursor: ParserCursor,
  target: Spanned<string | Point>,
  inlineText: string | undefined,
  attrs: readonly ParsedAttr[],
  startSpan: Span,
): NoteSpec | undefined {
  const note: _MutableNote = {
    to: target.value,
    text: inlineText ?? '',
    span: mergeSpans(startSpan, cursor.prevSpan(target.span)),
  }
  setSubSpan(note, 'to', target.span)
  for (const attr of attrs) {
    const handler = NOTE_HANDLERS[attr.key]
    if (handler) handler(cursor, note, attr)
    else reportUnknownAttr(cursor, attr, NOTE_ATTRS, 'note')
  }
  if (!note.text) {
    cursor.error('LF1011', 'note requires text string', startSpan)
    return undefined
  }
  return note
}

function parse_note_stmt(
  cursor: ParserCursor,
  emit: (note: NoteSpec) => void,
): void {
  const kw = cursor.advance()
  const target = parseTarget(cursor)
  if (!target) {
    cursor.error('LF1011', 'expected target after note', kw.span)
    cursor.syncToStmtEnd()
    return
  }
  const { text, attrs } = parse_inline_text_and_attrs(cursor, EMPTY_FLAGS)
  const note = build_note_spec(cursor, target, text, attrs, kw.span)
  if (note) emit(note)
}

interface _MutableMark {
  kind: MarkKind
  at: string | Point
  r?: number
  to?: string | Point
  ticks?: number
  labels?: readonly string[]
  accent?: boolean
  color?: ColorValue
  layer?: string
  use?: readonly string[]
  span?: Span
}

const MARK_HANDLERS: Readonly<
  Record<string, (c: ParserCursor, m: _MutableMark, a: ParsedAttr) => void>
> = {
  r: (c, m, a) => {
    m.r = asNumber(c, a.value, a.rawKey) ?? m.r
  },
  to: (c, m, a) => {
    const v = asTargetValue(c, a.value, a.rawKey)
    if (v !== undefined) {
      m.to = v
      setSubSpan(m, 'to', a.value.span)
    }
  },
  ticks: (c, m, a) => {
    m.ticks = asNumber(c, a.value, a.rawKey) ?? m.ticks
  },
  labels: (c, m, a) => {
    m.labels = asStringList(c, a.value, a.rawKey) ?? m.labels
  },
  accent: (c, m, a) => {
    m.accent = asBoolean(c, a.value, a.rawKey) ?? m.accent
  },
  color: (c, m, a) => {
    const v = asColor(c, a.value)
    if (v !== undefined) {
      m.color = v
      setSubSpan(m, 'color', a.value.span)
    }
  },
  layer: (c, m, a) => {
    const v = asString(c, a.value, a.rawKey)
    if (v) {
      m.layer = v
      setSubSpan(m, 'layer', a.value.span)
    }
  },
  use: (c, m, a) => {
    const items = asSpannedUseList(c, a.value)
    if (items) {
      m.use = recordItemSubSpans('use', items, (k, sp) => {
        setSubSpan(m, k, sp)
      })
      setSubSpan(m, 'use', a.value.span)
    }
  },
}

function read_mark_kind(cursor: ParserCursor): MarkKind | undefined {
  const tok = cursor.peek()
  if (tok.kind !== 'ident') {
    cursor.error(
      'LF1011',
      'expected mark kind (orbit, target, cross, axis)',
      tok.span,
    )
    return undefined
  }
  cursor.advance()
  return asEnum(
    cursor,
    { kind: 'ident', value: tok.value, span: tok.span },
    MARK_KINDS,
    'mark kind',
  )
}

function parse_mark_stmt(cursor: ParserCursor, marks: MarkSpec[]): void {
  const kw = cursor.advance()
  const kind = read_mark_kind(cursor)
  if (!kind) {
    cursor.syncToStmtEnd()
    return
  }
  const at = parseTarget(cursor)
  if (!at) {
    cursor.error('LF1011', `expected target after 'mark ${kind}'`, kw.span)
    cursor.syncToStmtEnd()
    return
  }
  const mark: _MutableMark = {
    kind,
    at: at.value,
    span: mergeSpans(kw.span, at.span),
  }
  setSubSpan(mark, 'at', at.span)
  for (const attr of parseAttrs(cursor, ACCENT_FLAGS)) {
    const handler = MARK_HANDLERS[attr.key]
    if (handler) handler(cursor, mark, attr)
    else reportUnknownAttr(cursor, attr, MARK_ATTRS, 'mark')
  }
  mark.span = mergeSpans(kw.span, cursor.prevSpan(at.span))
  marks.push(mark)
}

/* -------------------------------------------------------------------------- */
/* Sequence frames (`alt ... else ...`, `loop`, `opt`) & lanes `phase`        */
/* -------------------------------------------------------------------------- */

function try_parse_sequence_frame_item(
  cursor: ParserCursor,
  items: SequenceItemSpec[],
): boolean {
  if (isWireStart(cursor)) {
    parseWireChain(cursor, (wire) => {
      items.push({ itemType: 'wire', wire })
    })
    return true
  }
  if (cursor.atIdent('note') && !is_named_node_start(cursor)) {
    parse_note_stmt(cursor, (note) => {
      items.push({ itemType: 'note', note })
    })
    return true
  }
  return try_parse_sequence_frame(cursor, items)
}

function parse_sequence_frame_statement(
  cursor: ParserCursor,
  items: SequenceItemSpec[],
): void {
  if (try_parse_sequence_frame_item(cursor, items)) return
  const tok = cursor.peek()
  cursor.error(
    'LF1010',
    `unexpected token '${tok.value || tok.kind}' inside sequence frame`,
    tok.span,
  )
  cursor.syncToStmtEnd()
}

function parse_sequence_frame_body(cursor: ParserCursor): {
  readonly items: SequenceItemSpec[]
  readonly endSpan: Span
} {
  const open = cursor.advance()
  const items: SequenceItemSpec[] = []
  cursor.skipSeparators()
  while (!cursor.at('rbrace') && !cursor.at('eof')) {
    const before = cursor.pos
    parse_sequence_frame_statement(cursor, items)
    if (cursor.pos === before) cursor.syncToStmtEnd()
    cursor.skipSeparators()
  }
  const close = cursor.match('rbrace')
  if (!close) {
    cursor.error('LF1015', "unclosed block: expected '}'", open.span)
    return { items, endSpan: cursor.peek().span }
  }
  return { items, endSpan: close.span }
}

function peek_else_after_newlines(cursor: ParserCursor): number {
  let offset = 0
  while (cursor.peek(offset).kind === 'newline') {
    offset += 1
  }
  const tok = cursor.peek(offset)
  return tok.kind === 'ident' && tok.value === 'else' ? offset : -1
}

function parse_frame_block_or_error(
  cursor: ParserCursor,
  keyword: string,
  fallbackSpan: Span,
): { readonly items: SequenceItemSpec[]; readonly endSpan: Span } {
  if (cursor.at('lbrace')) return parse_sequence_frame_body(cursor)
  cursor.error(
    'LF1011',
    `expected '{' after '${keyword}'`,
    cursor.peek().span,
  )
  return { items: [], endSpan: fallbackSpan }
}

function parse_else_branches(
  cursor: ParserCursor,
  firstBranch: SequenceBranchSpec,
): {
  readonly branches: readonly SequenceBranchSpec[]
  readonly endSpan: Span
} {
  const branches: SequenceBranchSpec[] = [firstBranch]
  let endSpan = firstBranch.span!
  while (true) {
    const offset = peek_else_after_newlines(cursor)
    if (offset === -1) break
    for (let i = 0; i < offset; i += 1) cursor.advance()
    const elseTok = cursor.advance()
    const elseLabel = read_optional_string(cursor)
    const { items, endSpan: bodyEnd } = parse_frame_block_or_error(
      cursor,
      'else',
      elseTok.span,
    )
    branches.push({
      ...(elseLabel !== undefined ? { label: elseLabel } : {}),
      items,
      span: mergeSpans(elseTok.span, bodyEnd),
    })
    endSpan = bodyEnd
  }
  return { branches, endSpan }
}

function build_alt_with_else(
  cursor: ParserCursor,
  label: string | undefined,
  items: readonly SequenceItemSpec[],
  startSpan: Span,
  firstSpan: Span,
): SequenceFrameSpec {
  const firstBranch: SequenceBranchSpec = {
    ...(label !== undefined ? { label } : {}),
    items,
    span: firstSpan,
  }
  const { branches, endSpan } = parse_else_branches(cursor, firstBranch)
  return {
    kind: 'alt',
    ...(label !== undefined ? { label } : {}),
    branches,
    span: mergeSpans(startSpan, endSpan),
  }
}

function parse_sequence_frame(
  cursor: ParserCursor,
  kind: SequenceFrameKind,
  startSpan: Span,
): SequenceFrameSpec {
  const label = read_optional_string(cursor)
  const body = parse_frame_block_or_error(cursor, kind, startSpan)
  const firstSpan = mergeSpans(startSpan, body.endSpan)

  if (kind === 'alt' && peek_else_after_newlines(cursor) !== -1) {
    return build_alt_with_else(
      cursor,
      label,
      body.items,
      startSpan,
      firstSpan,
    )
  }

  return {
    kind,
    ...(label !== undefined ? { label } : {}),
    items: body.items,
    span: firstSpan,
  }
}

function try_parse_sequence_frame(
  cursor: ParserCursor,
  items: SequenceItemSpec[] | undefined,
): boolean {
  if (!items) return false
  const tok = cursor.peek()
  if (tok.kind !== 'ident') return false
  if (tok.value === 'else') {
    cursor.advance()
    cursor.error(
      'LF1010',
      "'else' must immediately follow an 'alt' block",
      tok.span,
      'example: alt "hit" { ... } else "miss" { ... }',
    )
    cursor.syncToStmtEnd()
    return true
  }
  if (!SEQUENCE_FRAME_KINDS.has(tok.value as SequenceFrameKind)) {
    return false
  }
  cursor.advance()
  const frame = parse_sequence_frame(
    cursor,
    tok.value as SequenceFrameKind,
    tok.span,
  )
  items.push({ itemType: 'frame', frame })
  return true
}

interface _MutableLanePhase {
  label?: string
  from?: number
  to?: number
  accent?: boolean
  color?: ColorValue
  layer?: string
  use?: readonly string[]
  span?: Span
}

type _PhaseAttrHandler = (
  cursor: ParserCursor,
  phase: _MutableLanePhase,
  attr: ParsedAttr,
) => void

const PHASE_HANDLERS: Readonly<Record<string, _PhaseAttrHandler>> = {
  from: (c, p, a) => {
    p.from = asNumber(c, a.value, a.rawKey)
  },
  to: (c, p, a) => {
    p.to = asNumber(c, a.value, a.rawKey)
  },
  label: (c, p, a) => {
    p.label = asString(c, a.value, a.rawKey)
  },
  accent: (c, p, a) => {
    p.accent = asBoolean(c, a.value, a.rawKey)
  },
  color: (c, p, a) => {
    const v = asColor(c, a.value)
    if (v !== undefined) {
      p.color = v
      setSubSpan(p, 'color', a.value.span)
    }
  },
  layer: (c, p, a) => {
    const v = asString(c, a.value, a.rawKey)
    if (v) {
      p.layer = v
      setSubSpan(p, 'layer', a.value.span)
    }
  },
  use: (c, p, a) => {
    const items = asSpannedUseList(c, a.value)
    if (items) {
      p.use = recordItemSubSpans('use', items, (k, sp) => {
        setSubSpan(p, k, sp)
      })
      setSubSpan(p, 'use', a.value.span)
    }
  },
}

function apply_phase_attrs(
  cursor: ParserCursor,
  phase: _MutableLanePhase,
  attrs: readonly ParsedAttr[],
): void {
  for (const attr of attrs) {
    const handler = PHASE_HANDLERS[attr.key]
    if (handler) handler(cursor, phase, attr)
    else reportUnknownAttr(cursor, attr, PHASE_ATTRS, 'phase')
  }
}

function build_lane_phase(
  cursor: ParserCursor,
  startSpan: Span,
): LanePhaseSpec | undefined {
  const { text, attrs } = parse_inline_text_and_attrs(cursor, ACCENT_FLAGS)
  const phase: _MutableLanePhase = text !== undefined ? { label: text } : {}
  apply_phase_attrs(cursor, phase, attrs)
  const span = mergeSpans(startSpan, cursor.prevSpan(startSpan))
  if (phase.from === undefined || phase.to === undefined) {
    cursor.error(
      'LF1011',
      "phase requires both 'from' and 'to' domain coordinates",
      span,
      'example: phase "8.3 ms" from=0 to=4 accent',
    )
    return undefined
  }
  phase.span = span
  return phase as LanePhaseSpec
}

function try_parse_lane_phase(
  cursor: ParserCursor,
  phases: LanePhaseSpec[] | undefined,
): boolean {
  if (!phases) return false
  const tok = cursor.peek()
  if (tok.kind !== 'ident' || tok.value !== 'phase') return false
  cursor.advance()
  const parsed = build_lane_phase(cursor, tok.span)
  if (parsed) phases.push(parsed)
  return true
}

/* -------------------------------------------------------------------------- */
/* Block body & node dispatch                                                 */
/* -------------------------------------------------------------------------- */

function parse_block_body(cursor: ParserCursor, target: BlockTarget): Span {
  const open = cursor.advance()
  cursor.skipSeparators()
  while (!cursor.at('rbrace') && !cursor.at('eof')) {
    const before = cursor.pos
    parse_member_statement(cursor, target)
    if (cursor.pos === before) cursor.syncToStmtEnd()
    cursor.skipSeparators()
  }
  const close = cursor.match('rbrace')
  if (!close) {
    cursor.error('LF1015', "unclosed block: expected '}'", open.span)
    return cursor.peek().span
  }
  return close.span
}

function parse_node_by_kind(
  cursor: ParserCursor,
  kind: string,
  startSpan: Span,
  kindSpan: Span,
  prefixId: Spanned<string> | undefined,
  nodes: NodeSpec[],
): boolean {
  if (CONTAINER_KINDS.has(kind as LayoutKind)) {
    nodes.push(
      parseContainerNode(
        cursor,
        kind as LayoutKind,
        startSpan,
        kindSpan,
        prefixId,
        parse_block_body,
      ),
    )
    return true
  }
  if (SHAPE_KINDS.has(kind as ShapeKind)) {
    nodes.push(
      parseShapeNode(
        cursor,
        kind as ShapeKind,
        startSpan,
        kindSpan,
        prefixId,
        parse_block_body,
      ),
    )
    return true
  }
  const alias = SHAPE_ALIASES[kind]
  if (alias) {
    nodes.push(
      parseShapeNode(
        cursor,
        alias.shape,
        startSpan,
        kindSpan,
        prefixId,
        parse_block_body,
        alias.state,
        kind,
      ),
    )
    return true
  }
  return false
}

function report_invalid_kind(
  cursor: ParserCursor,
  raw: string,
  span: Span,
): void {
  const suggestion =
    raw === 'participant'
      ? 'box'
      : raw
        ? findClosest(raw, ALL_NODE_KINDS)
        : undefined
  const hint = suggestion
    ? `did you mean '${suggestion}'?`
    : 'expected a shape or container kind after ":"'
  const fix = suggestion
    ? {
        message: `replace '${raw}' with '${suggestion}'`,
        span,
        replacement: suggestion,
      }
    : undefined
  cursor.error('LF1010', `unknown node kind '${raw}'`, span, hint, fix)
}

function parse_named_node(cursor: ParserCursor, nodes: NodeSpec[]): void {
  const idTok = cursor.advance()
  cursor.advance() // ':'
  const kindTok = cursor.peek()
  const prefixId: Spanned<string> = { value: idTok.value, span: idTok.span }

  if (kindTok.kind === 'ident' && ALL_NODE_KINDS.has(kindTok.value)) {
    cursor.advance()
    parse_node_by_kind(
      cursor,
      kindTok.value,
      idTok.span,
      kindTok.span,
      prefixId,
      nodes,
    )
    return
  }
  report_invalid_kind(cursor, kindTok.value, kindTok.span)
  cursor.syncToStmtEnd()
}

function try_parse_keyword_node(
  cursor: ParserCursor,
  nodes: NodeSpec[],
): boolean {
  const tok = cursor.peek()
  if (tok.kind !== 'ident' || !ALL_NODE_KINDS.has(tok.value)) return false
  cursor.advance()
  return parse_node_by_kind(
    cursor,
    tok.value,
    tok.span,
    tok.span,
    undefined,
    nodes,
  )
}

function try_parse_scoped_annotation(
  cursor: ParserCursor,
  target: BlockTarget,
): boolean {
  if (cursor.atIdent('dim')) {
    parse_dim_stmt(cursor, target.dims)
    return true
  }
  if (cursor.atIdent('note')) {
    parse_note_stmt(cursor, (note) => {
      if (target.items) target.items.push({ itemType: 'note', note })
      else target.notes.push(note)
    })
    return true
  }
  if (cursor.atIdent('mark')) {
    parse_mark_stmt(cursor, target.marks)
    return true
  }
  return false
}

function emit_block_wire(target: BlockTarget, wire: WireSpec): void {
  if (target.items) target.items.push({ itemType: 'wire', wire })
  else target.wires.push(wire)
}

function try_parse_member_body(
  cursor: ParserCursor,
  target: BlockTarget,
): boolean {
  if (try_parse_scoped_annotation(cursor, target)) return true
  if (try_parse_sequence_frame(cursor, target.items)) return true
  if (try_parse_lane_phase(cursor, target.phases)) return true
  return try_parse_keyword_node(cursor, target.nodes)
}

function try_parse_member_primary(
  cursor: ParserCursor,
  target: BlockTarget,
): boolean {
  if (isWireStart(cursor)) {
    parseWireChain(cursor, (wire) => {
      emit_block_wire(target, wire)
    })
    return true
  }
  if (is_named_node_start(cursor)) {
    parse_named_node(cursor, target.nodes)
    return true
  }
  return try_parse_member_body(cursor, target)
}

function parse_member_statement(
  cursor: ParserCursor,
  target: BlockTarget,
): void {
  if (cursor.at('at')) {
    cursor.error(
      'LF1010',
      "directives starting with '@' are only allowed at top level",
      cursor.peek().span,
    )
    cursor.syncToStmtEnd()
    return
  }
  if (try_parse_member_primary(cursor, target)) return
  const tok = cursor.peek()
  cursor.error(
    'LF1010',
    `unexpected token '${tok.value || tok.kind}' inside block`,
    tok.span,
  )
  cursor.syncToStmtEnd()
}

/* -------------------------------------------------------------------------- */
/* Top-level `@` directives: @step, @layer, @style, scalar directives         */
/* -------------------------------------------------------------------------- */

interface _MutableStep {
  id?: string
  title: string
  caption?: string
  focus?: readonly string[]
  wires?: readonly string[]
  layers?: readonly string[]
  span?: Span
}

const STEP_HANDLERS: Readonly<
  Record<string, (c: ParserCursor, s: _MutableStep, a: ParsedAttr) => void>
> = {
  id: (c, s, a) => {
    s.id = asString(c, a.value, a.rawKey) ?? s.id
  },
  title: (c, s, a) => {
    s.title = asString(c, a.value, a.rawKey) ?? s.title
  },
  caption: (c, s, a) => {
    s.caption = asString(c, a.value, a.rawKey) ?? s.caption
  },
  focus: (c, s, a) => {
    s.focus = asStringList(c, a.value, a.rawKey) ?? s.focus
  },
  wires: (c, s, a) => {
    s.wires = asStringList(c, a.value, a.rawKey) ?? s.wires
  },
  layers: (c, s, a) => {
    s.layers = asStringList(c, a.value, a.rawKey) ?? s.layers
  },
}

function read_optional_step_id(cursor: ParserCursor): string | undefined {
  if (cursor.at('ident') && cursor.peek(1).kind === 'string') {
    return cursor.advance().value
  }
  return undefined
}

function check_removed_step_caption(cursor: ParserCursor): void {
  if (!cursor.at('string')) return
  const tok = cursor.advance()
  cursor.error(
    'LF1010',
    'positional caption on \'@step\' was removed; use caption="..."',
    tok.span,
    `write caption=${JSON.stringify(tok.value)}`,
    {
      message: "rewrite as 'caption=...'",
      span: tok.span,
      replacement: `caption=${JSON.stringify(tok.value)}`,
    },
  )
}

function apply_step_attrs(
  cursor: ParserCursor,
  step: _MutableStep,
  attrs: readonly ParsedAttr[],
): void {
  for (const attr of attrs) {
    const handler = STEP_HANDLERS[attr.key]
    if (handler) handler(cursor, step, attr)
    else reportUnknownAttr(cursor, attr, STEP_ATTRS, '@step')
  }
}

function parse_step_directive(
  cursor: ParserCursor,
  startSpan: Span,
  lf: _MutableLineform,
): void {
  const id = read_optional_step_id(cursor)
  const titleTok = cursor.match('string')
  const attrs = parseAttrs(cursor, EMPTY_FLAGS)
  check_removed_step_caption(cursor)
  const step: _MutableStep = {
    title: titleTok?.value ?? '',
    ...(id !== undefined ? { id } : {}),
    span: mergeSpans(startSpan, cursor.prevSpan(startSpan)),
  }
  apply_step_attrs(cursor, step, attrs)
  if (!step.title) {
    cursor.error('LF1011', '@step requires a title string', startSpan)
    return
  }
  lf.steps.push(step)
}

const LAYER_HANDLERS: Readonly<
  Record<
    string,
    (
      c: ParserCursor,
      l: { label?: string; visible?: boolean },
      a: ParsedAttr,
    ) => void
  >
> = {
  label: (c, l, a) => {
    l.label = asString(c, a.value, a.rawKey) ?? l.label
  },
  visible: (c, l, a) => {
    l.visible = asBoolean(c, a.value, a.rawKey) ?? l.visible
  },
}

function apply_layer_attrs(
  cursor: ParserCursor,
  layer: { label?: string; visible?: boolean },
  attrs: readonly ParsedAttr[],
): void {
  for (const attr of attrs) {
    const handler = LAYER_HANDLERS[attr.key]
    if (handler) handler(cursor, layer, attr)
    else reportUnknownAttr(cursor, attr, LAYER_ATTRS, '@layer')
  }
}

function read_ident_or_string(cursor: ParserCursor) {
  return cursor.at('ident') || cursor.at('string')
    ? cursor.advance()
    : undefined
}

function parse_layer_directive(
  cursor: ParserCursor,
  startSpan: Span,
  lf: _MutableLineform,
): void {
  const idTok = read_ident_or_string(cursor)
  if (!idTok) {
    cursor.error('LF1011', 'expected layer id after @layer', startSpan)
    cursor.syncToStmtEnd()
    return
  }
  const label = read_optional_string(cursor)
  const attrs = parseAttrs(cursor, LAYER_FLAGS)
  const layer: {
    id: string
    label?: string
    visible?: boolean
    span?: Span
  } = {
    id: idTok.value,
    ...(label !== undefined ? { label } : {}),
    span: mergeSpans(startSpan, cursor.prevSpan(idTok.span)),
  }
  apply_layer_attrs(cursor, layer, attrs)
  lf.layers.push(layer)
}

interface _MutableStylePreset {
  name: string
  color?: ColorValue
  accent?: boolean
  fill?: Fill
  border?: GroupBorder
  badge?: string
  style?: WireStyle
  curve?: WireCurve
  arrow?: ArrowKind
  align?: Align
  justify?: Justify
  gap?: number
  colGap?: number
  rowGap?: number
  padding?: number
  layer?: string
  portLabels?: boolean
  depth?: number
  wall?: WallStyle
  shadow?: ShadowStyle
  chrome?: ChromeStyle
  mono?: boolean
  radius?: RadiusStyle
  divider?: boolean
  mid?: WireMidMarker
  start?: WireEndMarker
  end?: WireEndMarker
  span?: Span
}

type _StyleHandler = (
  cursor: ParserCursor,
  preset: _MutableStylePreset,
  attr: ParsedAttr,
) => void

const STYLE_HANDLERS: Readonly<Record<string, _StyleHandler>> = {
  color: (c, s, a) => {
    const v = asColor(c, a.value)
    if (v !== undefined) {
      s.color = v
      setSubSpan(s, 'color', a.value.span)
    }
  },
  accent: (c, s, a) => {
    s.accent = asBoolean(c, a.value, a.rawKey) ?? s.accent
  },
  fill: (c, s, a) => {
    s.fill = asEnum(c, a.value, FILLS, 'fill') ?? s.fill
  },
  border: (c, s, a) => {
    s.border = asEnum(c, a.value, GROUP_BORDERS, 'border') ?? s.border
  },
  badge: (c, s, a) => {
    s.badge = asString(c, a.value, a.rawKey) ?? s.badge
  },
  style: (c, s, a) => {
    s.style = asEnum(c, a.value, WIRE_STYLES, 'wire style') ?? s.style
  },
  curve: (c, s, a) => {
    const v = asEnum(c, a.value, WIRE_CURVES, 'wire curve')
    if (v) {
      s.curve = v
      setSubSpan(s, 'curve', a.value.span)
    }
  },
  arrow: (c, s, a) => {
    s.arrow = asEnum(c, a.value, ARROW_KINDS, 'arrow kind') ?? s.arrow
  },
  align: (c, s, a) => {
    s.align = asEnum(c, a.value, ALIGNS, 'align') ?? s.align
  },
  justify: (c, s, a) => {
    s.justify = asEnum(c, a.value, JUSTIFIES, 'justify') ?? s.justify
  },
  gap: (c, s, a) => {
    s.gap = asNumber(c, a.value, a.rawKey) ?? s.gap
  },
  col_gap: (c, s, a) => {
    s.colGap = asNumber(c, a.value, a.rawKey) ?? s.colGap
  },
  row_gap: (c, s, a) => {
    s.rowGap = asNumber(c, a.value, a.rawKey) ?? s.rowGap
  },
  padding: (c, s, a) => {
    s.padding = asNumber(c, a.value, a.rawKey) ?? s.padding
  },
  layer: (c, s, a) => {
    const v = asString(c, a.value, a.rawKey)
    if (v) {
      s.layer = v
      setSubSpan(s, 'layer', a.value.span)
    }
  },
  port_labels: (c, s, a) => {
    s.portLabels = asBoolean(c, a.value, a.rawKey) ?? s.portLabels
  },
  depth: (c, s, a) => {
    s.depth = asPositiveNumber(c, a.value, a.rawKey) ?? s.depth
  },
  wall: (c, s, a) => {
    s.wall = asEnum(c, a.value, WALL_STYLES, 'wall') ?? s.wall
  },
  shadow: (c, s, a) => {
    s.shadow = asEnum(c, a.value, SHADOW_STYLES, 'shadow') ?? s.shadow
  },
  chrome: (c, s, a) => {
    s.chrome = asEnum(c, a.value, CHROME_STYLES, 'chrome') ?? s.chrome
  },
  mono: (c, s, a) => {
    s.mono = asBoolean(c, a.value, a.rawKey) ?? s.mono
  },
  radius: (c, s, a) => {
    s.radius = asRadius(c, a.value) ?? s.radius
  },
  divider: (c, s, a) => {
    s.divider = asBoolean(c, a.value, a.rawKey) ?? s.divider
  },
  mid: (c, s, a) => {
    s.mid = asEnum(c, a.value, WIRE_MID_MARKERS, 'wire mid marker') ?? s.mid
  },
  start: (c, s, a) => {
    s.start =
      asEnum(c, a.value, WIRE_END_MARKERS, 'wire start marker') ?? s.start
  },
  end: (c, s, a) => {
    s.end = asEnum(c, a.value, WIRE_END_MARKERS, 'wire end marker') ?? s.end
  },
}

const STYLE_ATTRS = new Set(Object.keys(STYLE_HANDLERS))

function parse_style_block_line(
  cursor: ParserCursor,
  preset: _MutableStylePreset,
): void {
  const before = cursor.pos
  for (const attr of parseAttrs(cursor, STYLE_FLAG_KEYS)) {
    const handler = STYLE_HANDLERS[attr.key]
    if (handler) handler(cursor, preset, attr)
    else reportUnknownAttr(cursor, attr, STYLE_ATTRS, '@style')
  }
  if (cursor.pos === before) {
    const tok = cursor.peek()
    cursor.error(
      'LF1010',
      `unexpected token '${tok.value || tok.kind}' inside @style block`,
      tok.span,
    )
    cursor.syncToStmtEnd()
  }
}

function parse_style_block(
  cursor: ParserCursor,
  preset: _MutableStylePreset,
): Span {
  const open = cursor.advance()
  cursor.skipSeparators()
  while (!cursor.at('rbrace') && !cursor.at('eof')) {
    parse_style_block_line(cursor, preset)
    cursor.skipSeparators()
  }
  const close = cursor.match('rbrace')
  if (!close) {
    cursor.error('LF1015', "unclosed @style block: expected '}'", open.span)
    return cursor.peek().span
  }
  return close.span
}

function parse_style_directive(
  cursor: ParserCursor,
  startSpan: Span,
  lf: _MutableLineform,
): void {
  const nameTok =
    cursor.at('ident') || cursor.at('string') ? cursor.advance() : undefined
  if (!nameTok) {
    cursor.error('LF1011', 'expected style name after @style', startSpan)
    cursor.syncToStmtEnd()
    return
  }
  const preset: _MutableStylePreset = { name: nameTok.value }
  let endSpan = nameTok.span
  if (cursor.at('lbrace')) {
    endSpan = parse_style_block(cursor, preset)
  } else {
    cursor.error(
      'LF1011',
      `expected '{' after '@style ${nameTok.value}'`,
      cursor.peek().span,
    )
    cursor.syncToStmtEnd()
  }
  preset.span = mergeSpans(startSpan, endSpan)
  lf.styles.push(preset)
}

function parse_enum_arg<T extends string>(
  cursor: ParserCursor,
  allowed: ReadonlySet<T>,
  label: string,
): T | undefined {
  cursor.match('equals')
  const tok = cursor.peek()
  if (tok.kind !== 'ident' && tok.kind !== 'string') {
    cursor.error('LF1011', `expected ${label} value`, tok.span)
    cursor.syncToStmtEnd()
    return undefined
  }
  cursor.advance()
  return asEnum(
    cursor,
    { kind: tok.kind, value: tok.value, span: tok.span },
    allowed,
    label,
  )
}

function parse_string_arg(
  cursor: ParserCursor,
  name: string,
  kwSpan: Span,
): string | undefined {
  cursor.match('equals')
  const tok = cursor.match('string')
  if (!tok) {
    cursor.error('LF1011', `expected string after '@${name}'`, kwSpan)
    cursor.syncToStmtEnd()
    return undefined
  }
  return tok.value
}

function parse_point_arg(
  cursor: ParserCursor,
  name: string,
  kwSpan: Span,
): Point | undefined {
  cursor.match('equals')
  const pt = parsePoint(cursor)
  if (!pt) {
    cursor.error('LF1011', `expected [x, y] after '@${name}'`, kwSpan)
    cursor.syncToStmtEnd()
    return undefined
  }
  return pt.value
}

function parse_seed_arg(
  cursor: ParserCursor,
  kwSpan: Span,
): number | undefined {
  cursor.match('equals')
  const num = parseNumber(cursor)
  if (!num) {
    cursor.error('LF1011', "expected numeric seed after '@seed'", kwSpan)
    cursor.syncToStmtEnd()
    return undefined
  }
  return num.value
}

function parse_port_labels_arg(
  cursor: ParserCursor,
  kwSpan: Span,
): boolean | undefined {
  if (cursor.isStmtEnd()) return true
  cursor.match('equals')
  const tok = cursor.peek()
  if (
    tok.kind === 'ident' &&
    (tok.value === 'true' || tok.value === 'false')
  ) {
    cursor.advance()
    return tok.value === 'true'
  }
  cursor.error(
    'LF1011',
    "expected boolean (true or false) after '@port_labels'",
    kwSpan,
  )
  cursor.syncToStmtEnd()
  return undefined
}

function parse_color_arg(
  cursor: ParserCursor,
  label: string,
): ColorValue | undefined {
  cursor.match('equals')
  const tok = cursor.peek()
  if (tok.kind !== 'ident' && tok.kind !== 'string') {
    cursor.error('LF1011', `expected ${label} color value`, tok.span)
    cursor.syncToStmtEnd()
    return undefined
  }
  cursor.advance()
  return asColor(
    cursor,
    { kind: tok.kind, value: tok.value, span: tok.span },
    label,
  )
}

type _AtDirectiveHandler = (
  cursor: ParserCursor,
  startSpan: Span,
  lf: _MutableLineform,
) => void

function parse_grid_dashed(cursor: ParserCursor): boolean | undefined {
  let dashed: boolean | undefined
  for (const attr of parseAttrs(cursor, GRID_FLAGS)) {
    if (attr.key === 'dashed') {
      dashed = asBoolean(cursor, attr.value, attr.rawKey) ?? dashed
    } else {
      reportUnknownAttr(cursor, attr, GRID_ATTRS, '@grid')
    }
  }
  return dashed
}

function parse_grid_directive(
  cursor: ParserCursor,
  startSpan: Span,
  lf: _MutableLineform,
): void {
  if (cursor.at('lbracket')) {
    cursor.error(
      'LF1010',
      "directive '@grid [w, h]' was renamed to '@canvas [w, h]'",
      startSpan,
      "did you mean '@canvas'?",
      {
        message: "replace '@grid' with '@canvas'",
        span: startSpan,
        replacement: '@canvas',
      },
    )
    cursor.syncToStmtEnd()
    return
  }
  const mode = parse_enum_arg(cursor, GRID_MODES, 'grid mode')
  if (!mode) return
  const dashed = parse_grid_dashed(cursor)
  lf.grid = dashed ? { mode, dashed: true } : { mode }
}

interface _MutableSymbolAttrs {
  path?: string
  pathSpan?: Span
  viewBox?: string
  viewBoxSpan?: Span
}

function apply_symbol_attr(
  cursor: ParserCursor,
  target: _MutableSymbolAttrs,
  attr: ParsedAttr,
): void {
  if (attr.key === 'path') {
    const val = asString(cursor, attr.value, attr.rawKey)
    if (val !== undefined) {
      target.path = val
      target.pathSpan = attr.value.span
    }
    return
  }
  if (attr.key === 'view_box') {
    const val = asString(cursor, attr.value, attr.rawKey)
    if (val !== undefined) {
      target.viewBox = val
      target.viewBoxSpan = attr.value.span
    }
    return
  }
  reportUnknownAttr(cursor, attr, SYMBOL_ATTRS, '@symbol')
}

function validate_symbol_view_box(
  cursor: ParserCursor,
  name: string,
  fields: _MutableSymbolAttrs,
  startSpan: Span,
): boolean {
  if (fields.viewBox === undefined || isSafeViewBox(fields.viewBox)) {
    return true
  }
  cursor.error(
    'LF1016',
    `invalid view_box '${fields.viewBox}' in @symbol '${name}'`,
    fields.viewBoxSpan ?? startSpan,
    'expected four numbers such as "0 0 24 24"',
  )
  return false
}

function validate_symbol_fields(
  cursor: ParserCursor,
  name: string,
  fields: _MutableSymbolAttrs,
  startSpan: Span,
): boolean {
  if (fields.path === undefined) {
    cursor.error(
      'LF1011',
      `@symbol '${name}' requires a 'path' attribute`,
      startSpan,
    )
    return false
  }
  if (!isSafeSvgPath(fields.path)) {
    cursor.error(
      'LF1016',
      `unsafe SVG path data in @symbol '${name}'`,
      fields.pathSpan ?? startSpan,
      'only SVG path commands (M, L, H, V, C, S, Q, T, A, Z) and numeric coordinates are allowed',
    )
    return false
  }
  return validate_symbol_view_box(cursor, name, fields, startSpan)
}

function record_symbol_def(
  cursor: ParserCursor,
  lf: _MutableLineform,
  def: SymbolDef,
): void {
  const prev = lf.symbols[def.name]
  if (prev) {
    cursor.diagnostics.push({
      code: 'LF2013',
      severity: 'error',
      message: `duplicate @symbol '${def.name}'`,
      span: def.span,
      related: prev.span
        ? [{ message: 'first defined here', span: prev.span }]
        : undefined,
    })
    return
  }
  lf.symbols[def.name] = def
}

function parse_symbol_directive(
  cursor: ParserCursor,
  startSpan: Span,
  lf: _MutableLineform,
): void {
  const nameTok = read_ident_or_string(cursor)
  if (!nameTok) {
    cursor.error('LF1011', 'expected symbol name after @symbol', startSpan)
    cursor.syncToStmtEnd()
    return
  }
  const fields: _MutableSymbolAttrs = {}
  for (const attr of parseAttrs(cursor, EMPTY_FLAGS)) {
    apply_symbol_attr(cursor, fields, attr)
  }
  if (!validate_symbol_fields(cursor, nameTok.value, fields, startSpan)) {
    return
  }
  const span = mergeSpans(startSpan, cursor.prevSpan(nameTok.span))
  record_symbol_def(cursor, lf, {
    name: nameTok.value,
    path: fields.path!,
    ...(fields.viewBox !== undefined ? { viewBox: fields.viewBox } : {}),
    span,
  })
}

const AT_DIRECTIVE_HANDLERS: Readonly<Record<string, _AtDirectiveHandler>> =
  {
    title: (c, s, lf) => {
      lf.title = parse_string_arg(c, 'title', s) ?? lf.title
    },
    caption: (c, s, lf) => {
      lf.caption = parse_string_arg(c, 'caption', s) ?? lf.caption
    },
    variant: (c, _s, lf) => {
      lf.variant = parse_enum_arg(c, VARIANTS, 'variant') ?? lf.variant
    },
    theme: (c, _s, lf) => {
      lf.theme = parse_enum_arg(c, BUILTIN_THEME_SET, 'theme') ?? lf.theme
    },
    accent: (c, _s, lf) => {
      lf.accent = parse_color_arg(c, 'accent') ?? lf.accent
    },
    projection: (c, _s, lf) => {
      lf.projection =
        parse_enum_arg(c, PROJECTIONS, 'projection') ?? lf.projection
    },
    grid: parse_grid_directive,
    canvas: (c, s, lf) => {
      lf.canvas = parse_point_arg(c, 'canvas', s) ?? lf.canvas
    },
    origin: (c, s, lf) => {
      lf.origin = parse_point_arg(c, 'origin', s) ?? lf.origin
    },
    seed: (c, s, lf) => {
      lf.seed = parse_seed_arg(c, s) ?? lf.seed
    },
    port_labels: (c, s, lf) => {
      lf.portLabels = parse_port_labels_arg(c, s) ?? lf.portLabels
    },
    symbol: parse_symbol_directive,
    layer: parse_layer_directive,
    step: parse_step_directive,
    style: parse_style_directive,
  }

const AT_DIRECTIVE_NAMES = new Set(Object.keys(AT_DIRECTIVE_HANDLERS))

const AT_DIRECTIVE_RENAMES: Readonly<Record<string, string>> = {
  label: 'caption',
  portLabels: 'port_labels',
}

function report_unknown_at_directive(
  cursor: ParserCursor,
  name: string,
  fullSpan: Span,
): void {
  const suggestion =
    AT_DIRECTIVE_RENAMES[name] ?? findClosest(name, AT_DIRECTIVE_NAMES)
  const hint = suggestion
    ? `did you mean '@${suggestion}'?`
    : `valid directives: ${[...AT_DIRECTIVE_NAMES].map((d) => `@${d}`).join(', ')}`
  const fix = suggestion
    ? {
        message: `replace '@${name}' with '@${suggestion}'`,
        span: fullSpan,
        replacement: `@${suggestion}`,
      }
    : undefined
  cursor.error(
    'LF1010',
    `unknown directive '@${name}'`,
    fullSpan,
    hint,
    fix,
  )
}

function parse_at_directive(
  cursor: ParserCursor,
  lf: _MutableLineform,
): void {
  const atTok = cursor.advance()
  const nameTok = cursor.peek()
  if (nameTok.kind !== 'ident') {
    cursor.error('LF1010', "expected directive name after '@'", atTok.span)
    cursor.syncToStmtEnd()
    return
  }
  cursor.advance()
  const startSpan = mergeSpans(atTok.span, nameTok.span)
  const handler = AT_DIRECTIVE_HANDLERS[nameTok.value]
  if (handler) {
    handler(cursor, startSpan, lf)
    return
  }
  report_unknown_at_directive(cursor, nameTok.value, startSpan)
  cursor.syncToStmtEnd()
}

/* -------------------------------------------------------------------------- */
/* Removed bare top-level directive diagnostics                               */
/* -------------------------------------------------------------------------- */

const BARE_DIRECTIVE_REDIRECTS: Readonly<Record<string, string>> = {
  title: '@title',
  caption: '@caption',
  variant: '@variant',
  theme: '@theme',
  accent: '@accent',
  projection: '@projection',
  canvas: '@canvas',
  origin: '@origin',
  seed: '@seed',
  port_labels: '@port_labels',
  portLabels: '@port_labels',
  layer: '@layer',
  step: '@step',
  style: '@style',
  symbol: '@symbol',
}

function is_old_grid_directive(cursor: ParserCursor): boolean {
  if (!cursor.atIdent('grid')) return false
  if (cursor.peek(1).kind === 'equals') return true
  return (
    cursor.peek(1).kind === 'lbracket' && cursor.peek(2).kind === 'number'
  )
}

function is_old_label_directive(cursor: ParserCursor): boolean {
  return cursor.atIdent('label') && cursor.peek(1).kind === 'equals'
}

function report_bare_directive(
  cursor: ParserCursor,
  replacement: string,
): void {
  const tok = cursor.advance()
  cursor.error(
    'LF1010',
    `top-level directive '${tok.value}' requires '@' prefix; use '${replacement}'`,
    tok.span,
    `use '${replacement}'`,
    {
      message: `replace '${tok.value}' with '${replacement}'`,
      span: tok.span,
      replacement,
    },
  )
  cursor.syncToStmtEnd()
}

function try_report_removed_bare_directive(cursor: ParserCursor): boolean {
  if (is_old_grid_directive(cursor)) {
    report_bare_directive(cursor, '@canvas')
    return true
  }
  if (is_old_label_directive(cursor)) {
    report_bare_directive(cursor, '@caption')
    return true
  }
  const tok = cursor.peek()
  const redirect =
    tok.kind === 'ident' ? BARE_DIRECTIVE_REDIRECTS[tok.value] : undefined
  if (!redirect) return false
  report_bare_directive(cursor, redirect)
  return true
}

function parse_top_level_statement(
  cursor: ParserCursor,
  lf: _MutableLineform,
  topTarget: BlockTarget,
): void {
  if (cursor.at('at')) {
    parse_at_directive(cursor, lf)
    return
  }
  if (isWireStart(cursor)) {
    parseWireChain(cursor, (wire) => {
      lf.wires.push(wire)
    })
    return
  }
  if (is_named_node_start(cursor)) {
    parse_named_node(cursor, lf.nodes)
    return
  }
  if (try_report_removed_bare_directive(cursor)) return
  parse_member_statement(cursor, topTarget)
}

function non_empty<T>(list: readonly T[]): readonly T[] | undefined {
  return list.length > 0 ? list : undefined
}

function build_spec(lf: _MutableLineform): LineformSpec {
  const raw: Record<string, unknown> = {
    title: lf.title,
    caption: lf.caption,
    variant: lf.variant,
    theme: lf.theme,
    accent: lf.accent,
    projection: lf.projection,
    grid: lf.grid,
    canvas: lf.canvas,
    origin: lf.origin,
    seed: lf.seed,
    portLabels: lf.portLabels,
    symbols: Object.keys(lf.symbols).length > 0 ? lf.symbols : undefined,
    styles: non_empty(lf.styles),
    nodes: lf.nodes,
    wires: non_empty(lf.wires),
    dims: non_empty(lf.dims),
    notes: non_empty(lf.notes),
    marks: non_empty(lf.marks),
    steps: non_empty(lf.steps),
    layers: non_empty(lf.layers),
  }
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (v !== undefined) out[k] = v
  }
  return out as unknown as LineformSpec
}

/**
 * Parses Lineform DSL source text into a canonical {@link LineformSpec} with
 * multi-error recovery and structured diagnostics.
 */
export function parseLineform(
  source: string,
  sourceName?: string,
): ParseResult {
  const lexed = lexLineform(source, sourceName)
  const diagnostics = [...lexed.diagnostics]
  const cursor = new ParserCursor(lexed.tokens, diagnostics)
  const lf: _MutableLineform = {
    symbols: {},
    styles: [],
    nodes: [],
    wires: [],
    dims: [],
    notes: [],
    marks: [],
    steps: [],
    layers: [],
  }
  const topTarget: BlockTarget = {
    nodes: lf.nodes,
    wires: lf.wires,
    dims: lf.dims,
    notes: lf.notes,
    marks: lf.marks,
  }

  cursor.skipSeparators()
  while (!cursor.at('eof')) {
    const before = cursor.pos
    parse_top_level_statement(cursor, lf, topTarget)
    if (cursor.pos === before) cursor.advance()
    cursor.skipSeparators()
  }

  return { spec: build_spec(lf), diagnostics }
}
