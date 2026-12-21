/**
 * Error-recovering recursive-descent parser for the Lineform DSL.
 */

import { findClosest } from '#src/analyze/levenshtein'
import { setSubSpan } from '#src/analyze/spans'
import { BUILTIN_THEME_SET, mergeSpans } from '#src/ir'
import type {
  LineformSpec,
  ColorValue,
  Diagnostic,
  DimSpec,
  LanePhaseSpec,
  LayerSpec,
  LayoutKind,
  MarkKind,
  MarkSpec,
  NodeSpec,
  NoteSide,
  NoteSpec,
  Point,
  Projection,
  SequenceFrameKind,
  SequenceFrameSpec,
  ShapeKind,
  Span,
  StepSpec,
  Variant,
  WireSpec,
} from '#src/ir'

import { lexLineform } from './lexer'
import {
  asBoolean,
  asColor,
  asEnum,
  asNumber,
  asPoint,
  asString,
  asStringList,
  asTargetValue,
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
import {
  CONTAINER_KINDS,
  MARK_KINDS,
  NOTE_SIDES,
  PROJECTIONS,
  SEQUENCE_FRAME_KINDS,
  SHAPE_ALIASES,
  SHAPE_KINDS,
  VARIANTS,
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
  label?: string
  variant?: Variant
  theme?: string
  accent?: ColorValue
  projection?: Projection
  grid?: Point
  origin?: Point
  seed?: number
  portLabels?: boolean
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
const EMPTY_FLAGS: ReadonlySet<string> = new Set()

const DIM_ATTRS = new Set(['label', 'offset', 'accent', 'color', 'layer'])
const PHASE_ATTRS = new Set([
  'label',
  'from',
  'to',
  'accent',
  'color',
  'layer',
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

function parse_sequence_frame_body(
  cursor: ParserCursor,
  wires: WireSpec[],
  frames: SequenceFrameSpec[],
): Span {
  const open = cursor.advance()
  cursor.skipSeparators()
  while (!cursor.at('rbrace') && !cursor.at('eof')) {
    parse_sequence_frame_statement(cursor, wires, frames)
    cursor.skipSeparators()
  }
  const close = cursor.match('rbrace')
  if (!close) {
    cursor.error('LF1015', "unclosed block: expected '}'", open.span)
    return cursor.peek().span
  }
  return close.span
}

function parse_sequence_frame_statement(
  cursor: ParserCursor,
  wires: WireSpec[],
  frames: SequenceFrameSpec[],
): void {
  if (isWireStart(cursor)) {
    parseWireChain(cursor, wires)
    return
  }
  if (try_parse_sequence_frame(cursor, frames)) return
  const tok = cursor.peek()
  cursor.error(
    'LF1010',
    `unexpected token '${tok.value || tok.kind}' inside sequence frame`,
    tok.span,
  )
  cursor.syncToStmtEnd()
}

function parse_sequence_frame(
  cursor: ParserCursor,
  kind: SequenceFrameKind,
  startSpan: Span,
): SequenceFrameSpec {
  const label = read_optional_string(cursor)
  const wires: WireSpec[] = []
  const nested: SequenceFrameSpec[] = []
  let endSpan = cursor.prevSpan(startSpan)
  if (cursor.at('lbrace')) {
    endSpan = parse_sequence_frame_body(cursor, wires, nested)
  } else {
    cursor.error(
      'LF1011',
      `expected '{' after '${kind}' frame`,
      cursor.peek().span,
    )
  }
  return {
    kind,
    ...(label !== undefined ? { label } : {}),
    ...(wires.length > 0 ? { wires } : {}),
    ...(nested.length > 0 ? { frames: nested } : {}),
    span: mergeSpans(startSpan, endSpan),
  }
}

function try_parse_sequence_frame(
  cursor: ParserCursor,
  frames: SequenceFrameSpec[] | undefined,
): boolean {
  if (!frames) return false
  const tok = cursor.peek()
  if (
    tok.kind !== 'ident' ||
    !SEQUENCE_FRAME_KINDS.has(tok.value as SequenceFrameKind)
  ) {
    return false
  }
  cursor.advance()
  frames.push(
    parse_sequence_frame(cursor, tok.value as SequenceFrameKind, tok.span),
  )
  return true
}

interface _MutableLanePhase {
  label?: string
  from?: number
  to?: number
  accent?: boolean
  color?: ColorValue
  layer?: string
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
}

function apply_phase_attr(
  cursor: ParserCursor,
  phase: _MutableLanePhase,
  attr: ParsedAttr,
): void {
  const handler = PHASE_HANDLERS[attr.key]
  if (handler) handler(cursor, phase, attr)
  else reportUnknownAttr(cursor, attr, PHASE_ATTRS, 'phase')
}

function build_lane_phase(
  cursor: ParserCursor,
  startSpan: Span,
): LanePhaseSpec | undefined {
  const { text, attrs } = parse_inline_text_and_attrs(cursor, ACCENT_FLAGS)
  const phase: _MutableLanePhase = text !== undefined ? { label: text } : {}
  for (const attr of attrs) apply_phase_attr(cursor, phase, attr)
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

function parse_block_body(
  cursor: ParserCursor,
  nodes: NodeSpec[],
  wires: WireSpec[],
  platePrefix?: string,
  frames?: SequenceFrameSpec[],
  phases?: LanePhaseSpec[],
): Span {
  const open = cursor.advance()
  cursor.skipSeparators()
  while (!cursor.at('rbrace') && !cursor.at('eof')) {
    parse_member_statement(
      cursor,
      nodes,
      wires,
      platePrefix,
      frames,
      phases,
    )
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
  prefixId: Spanned<string> | undefined,
  nodes: NodeSpec[],
  wires: WireSpec[],
): boolean {
  if (CONTAINER_KINDS.has(kind as LayoutKind)) {
    nodes.push(
      parseContainerNode(
        cursor,
        kind as LayoutKind,
        startSpan,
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
        prefixId,
        parse_block_body,
        wires,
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
        prefixId,
        parse_block_body,
        wires,
        alias.state,
      ),
    )
    return true
  }
  return false
}

function parse_named_node(
  cursor: ParserCursor,
  nodes: NodeSpec[],
  wires: WireSpec[],
): void {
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
      prefixId,
      nodes,
      wires,
    )
    return
  }
  report_invalid_kind(cursor, kindTok.value, kindTok.span)
  cursor.syncToStmtEnd()
}

function report_invalid_kind(
  cursor: ParserCursor,
  raw: string,
  span: Span,
): void {
  const suggestion = raw ? findClosest(raw, ALL_NODE_KINDS) : undefined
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

function try_parse_keyword_node(
  cursor: ParserCursor,
  nodes: NodeSpec[],
  wires: WireSpec[],
): boolean {
  const tok = cursor.peek()
  if (tok.kind !== 'ident' || !ALL_NODE_KINDS.has(tok.value)) return false
  cursor.advance()
  return parse_node_by_kind(
    cursor,
    tok.value,
    tok.span,
    undefined,
    nodes,
    wires,
  )
}

function is_named_node_start(cursor: ParserCursor): boolean {
  return cursor.at('ident') && cursor.peek(1).kind === 'colon'
}

function try_parse_member_node_or_frame(
  cursor: ParserCursor,
  nodes: NodeSpec[],
  wires: WireSpec[],
  frames?: SequenceFrameSpec[],
  phases?: LanePhaseSpec[],
): boolean {
  if (try_parse_sequence_frame(cursor, frames)) return true
  if (try_parse_lane_phase(cursor, phases)) return true
  return try_parse_keyword_node(cursor, nodes, wires)
}

function parse_member_statement(
  cursor: ParserCursor,
  nodes: NodeSpec[],
  wires: WireSpec[],
  platePrefix?: string,
  frames?: SequenceFrameSpec[],
  phases?: LanePhaseSpec[],
): void {
  if (isWireStart(cursor)) {
    parseWireChain(cursor, wires, platePrefix)
    return
  }
  if (is_named_node_start(cursor)) {
    parse_named_node(cursor, nodes, wires)
    return
  }
  if (
    try_parse_member_node_or_frame(cursor, nodes, wires, frames, phases)
  ) {
    return
  }
  const tok = cursor.peek()
  cursor.error(
    'LF1010',
    `unexpected token '${tok.value || tok.kind}' inside block`,
    tok.span,
  )
  cursor.syncToStmtEnd()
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

function parse_dim_stmt(cursor: ParserCursor, lf: _MutableLineform): void {
  const kw = cursor.advance()
  const from = parseTarget(cursor)
  if (!from || !cursor.match('range')) {
    cursor.error(
      'LF1011',
      "expected 'dim <from> .. <to>'",
      mergeSpans(kw.span, cursor.peek().span),
      'example: dim a.w .. b.e "12u" [offset=-1.5]',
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
  const dim = build_dim_spec(cursor, from, to, label, attrs, kw.span)
  lf.dims.push(dim)
}

function build_dim_spec(
  cursor: ParserCursor,
  from: Spanned<string | Point>,
  to: Spanned<string | Point>,
  inlineLabel: string | undefined,
  attrs: readonly ParsedAttr[],
  startSpan: Span,
): DimSpec {
  const dim: {
    from: string | Point
    to: string | Point
    label?: string
    offset?: number
    accent?: boolean
    layer?: string
    span?: Span
  } = {
    from: from.value,
    to: to.value,
    ...(inlineLabel !== undefined ? { label: inlineLabel } : {}),
    span: mergeSpans(startSpan, to.span),
  }
  setSubSpan(dim, 'from', from.span)
  setSubSpan(dim, 'to', to.span)

  for (const attr of attrs) {
    apply_dim_attr(cursor, dim, attr)
  }
  return dim
}

interface _MutableDim {
  from: string | Point
  to: string | Point
  label?: string
  offset?: number
  accent?: boolean
  color?: ColorValue
  layer?: string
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
}

function apply_dim_attr(
  cursor: ParserCursor,
  dim: _MutableDim,
  attr: ParsedAttr,
): void {
  const handler = DIM_HANDLERS[attr.key]
  if (handler) handler(cursor, dim, attr)
  else reportUnknownAttr(cursor, attr, DIM_ATTRS, 'dim')
}

function parse_note_stmt(cursor: ParserCursor, lf: _MutableLineform): void {
  const kw = cursor.advance()
  const target = parseTarget(cursor)
  if (!target) {
    cursor.error('LF1011', 'expected target after note', kw.span)
    cursor.syncToStmtEnd()
    return
  }
  const { text, attrs } = parse_inline_text_and_attrs(cursor, EMPTY_FLAGS)
  const note = build_note_spec(cursor, target, text, attrs, kw.span)
  if (note) lf.notes.push(note)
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
    span: mergeSpans(startSpan, target.span),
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

function parse_mark_stmt(cursor: ParserCursor, lf: _MutableLineform): void {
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
  lf.marks.push(mark)
}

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

function apply_step_attrs(
  cursor: ParserCursor,
  step: _MutableStep,
  attrs: readonly ParsedAttr[],
): void {
  for (const attr of attrs) {
    const handler = STEP_HANDLERS[attr.key]
    if (handler) handler(cursor, step, attr)
    else reportUnknownAttr(cursor, attr, STEP_ATTRS, 'step')
  }
}

function finalize_step(
  cursor: ParserCursor,
  step: _MutableStep,
  attrs: readonly ParsedAttr[],
  kwSpan: Span,
  lf: _MutableLineform,
): void {
  apply_step_attrs(cursor, step, attrs)
  if (!step.title) {
    cursor.error('LF1011', 'step requires a title string', kwSpan)
    return
  }
  lf.steps.push(step)
}

function parse_step_stmt(cursor: ParserCursor, lf: _MutableLineform): void {
  const kw = cursor.advance()
  const id = read_optional_step_id(cursor)
  const titleTok = cursor.match('string')
  const attrs = parseAttrs(cursor, EMPTY_FLAGS)
  const trailingCaption = read_optional_string(cursor)
  const step: _MutableStep = {
    title: titleTok?.value ?? '',
    span: mergeSpans(kw.span, cursor.prevSpan(kw.span)),
  }
  if (id !== undefined) step.id = id
  if (trailingCaption !== undefined) step.caption = trailingCaption
  finalize_step(cursor, step, attrs, kw.span, lf)
}

function parse_layer_stmt(
  cursor: ParserCursor,
  lf: _MutableLineform,
): void {
  const kw = cursor.advance()
  const idTok =
    cursor.at('ident') || cursor.at('string') ? cursor.advance() : undefined
  if (!idTok) {
    cursor.error('LF1011', 'expected layer id', kw.span)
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
    span: mergeSpans(kw.span, idTok.span),
  }
  apply_layer_attrs(cursor, layer, attrs)
  lf.layers.push(layer)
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
    else reportUnknownAttr(cursor, attr, LAYER_ATTRS, 'layer')
  }
}

function parse_enum_directive<T extends string>(
  cursor: ParserCursor,
  allowed: ReadonlySet<T>,
  label: string,
): T | undefined {
  cursor.advance()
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

function parse_string_directive(
  cursor: ParserCursor,
  name: string,
): string | undefined {
  const kw = cursor.advance()
  cursor.match('equals')
  const tok = cursor.match('string')
  if (!tok) {
    cursor.error('LF1011', `expected string after '${name}'`, kw.span)
    cursor.syncToStmtEnd()
    return undefined
  }
  return tok.value
}

function parse_point_directive(
  cursor: ParserCursor,
  name: string,
): Point | undefined {
  const kw = cursor.advance()
  cursor.match('equals')
  const pt = parsePoint(cursor)
  if (!pt) {
    cursor.error('LF1011', `expected [x, y] after '${name}'`, kw.span)
    cursor.syncToStmtEnd()
    return undefined
  }
  return pt.value
}

function is_grid_directive(cursor: ParserCursor): boolean {
  if (!cursor.atIdent('grid')) return false
  if (cursor.peek(1).kind === 'equals') return true
  return (
    cursor.peek(1).kind === 'lbracket' && cursor.peek(2).kind === 'number'
  )
}

const LABEL_DIR_END: ReadonlySet<string> = new Set([
  'newline',
  'semi',
  'eof',
])

function is_label_directive(cursor: ParserCursor): boolean {
  if (!cursor.atIdent('label')) return false
  if (cursor.peek(1).kind === 'equals') return true
  if (cursor.peek(1).kind !== 'string') return false
  return LABEL_DIR_END.has(cursor.peek(2).kind)
}

function parse_seed_directive(cursor: ParserCursor): number | undefined {
  const kw = cursor.advance()
  cursor.match('equals')
  const num = parseNumber(cursor)
  if (!num) {
    cursor.error('LF1011', "expected numeric seed after 'seed'", kw.span)
    cursor.syncToStmtEnd()
    return undefined
  }
  return num.value
}

function parse_boolean_directive(
  cursor: ParserCursor,
  name: string,
): boolean | undefined {
  const kw = cursor.advance()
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
    `expected boolean (true or false) after '${name}'`,
    kw.span,
  )
  cursor.syncToStmtEnd()
  return undefined
}

function parse_color_directive(
  cursor: ParserCursor,
  label: string,
): ColorValue | undefined {
  cursor.advance()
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

const DIRECTIVE_HANDLERS: Readonly<
  Record<string, (c: ParserCursor, lf: _MutableLineform) => void>
> = {
  title: (c, lf) => {
    lf.title = parse_string_directive(c, 'title') ?? lf.title
  },
  variant: (c, lf) => {
    lf.variant = parse_enum_directive(c, VARIANTS, 'variant') ?? lf.variant
  },
  theme: (c, lf) => {
    lf.theme =
      parse_enum_directive(c, BUILTIN_THEME_SET, 'theme') ?? lf.theme
  },
  accent: (c, lf) => {
    lf.accent = parse_color_directive(c, 'accent') ?? lf.accent
  },
  projection: (c, lf) => {
    lf.projection =
      parse_enum_directive(c, PROJECTIONS, 'projection') ?? lf.projection
  },
  origin: (c, lf) => {
    lf.origin = parse_point_directive(c, 'origin') ?? lf.origin
  },
  seed: (c, lf) => {
    lf.seed = parse_seed_directive(c) ?? lf.seed
  },
  port_labels: (c, lf) => {
    lf.portLabels =
      parse_boolean_directive(c, 'port_labels') ?? lf.portLabels
  },
  portLabels: (c, lf) => {
    lf.portLabels =
      parse_boolean_directive(c, 'portLabels') ?? lf.portLabels
  },
}

function try_parse_ambiguous_directive(
  cursor: ParserCursor,
  lf: _MutableLineform,
): boolean {
  if (is_label_directive(cursor)) {
    lf.label = parse_string_directive(cursor, 'label') ?? lf.label
    return true
  }
  if (is_grid_directive(cursor)) {
    lf.grid = parse_point_directive(cursor, 'grid') ?? lf.grid
    return true
  }
  return false
}

function try_parse_directive(
  cursor: ParserCursor,
  lf: _MutableLineform,
): boolean {
  if (is_named_node_start(cursor)) return false
  if (try_parse_ambiguous_directive(cursor, lf)) return true
  const tok = cursor.peek()
  const handler =
    tok.kind === 'ident' ? DIRECTIVE_HANDLERS[tok.value] : undefined
  if (!handler) return false
  handler(cursor, lf)
  return true
}

const TOP_STATEMENT_HANDLERS: Readonly<
  Record<string, (c: ParserCursor, lf: _MutableLineform) => void>
> = {
  dim: parse_dim_stmt,
  note: parse_note_stmt,
  mark: parse_mark_stmt,
  step: parse_step_stmt,
  layer: parse_layer_stmt,
}

function parse_top_level_statement(
  cursor: ParserCursor,
  lf: _MutableLineform,
): void {
  if (isWireStart(cursor)) {
    parseWireChain(cursor, lf.wires)
    return
  }
  if (try_parse_directive(cursor, lf)) return
  const tok = cursor.peek()
  const special =
    tok.kind === 'ident' ? TOP_STATEMENT_HANDLERS[tok.value] : undefined
  if (special) {
    special(cursor, lf)
    return
  }
  parse_member_statement(cursor, lf.nodes, lf.wires)
}

function non_empty<T>(list: readonly T[]): readonly T[] | undefined {
  return list.length > 0 ? list : undefined
}

function build_spec(lf: _MutableLineform): LineformSpec {
  const raw: Record<string, unknown> = {
    title: lf.title,
    label: lf.label,
    variant: lf.variant,
    theme: lf.theme,
    accent: lf.accent,
    projection: lf.projection,
    grid: lf.grid,
    origin: lf.origin,
    seed: lf.seed,
    portLabels: lf.portLabels,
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
    nodes: [],
    wires: [],
    dims: [],
    notes: [],
    marks: [],
    steps: [],
    layers: [],
  }

  cursor.skipSeparators()
  while (!cursor.at('eof')) {
    const before = cursor.pos
    parse_top_level_statement(cursor, lf)
    if (cursor.pos === before) cursor.advance()
    cursor.skipSeparators()
  }

  return { spec: build_spec(lf), diagnostics }
}
