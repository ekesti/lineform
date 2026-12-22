/**
 * Node (container & shape), structured `record`/`packet` field blocks, wire
 * chain/fan-out/fan-in, and attribute builders for the Lineform DSL
 * recursive-descent parser.
 */

import { setSubSpan } from '#src/analyze/spans'
import { mergeSpans } from '#src/ir'
import type {
  Align,
  ArrowKind,
  AutoDir,
  AxisDir,
  AxisTickValue,
  ChromeStyle,
  ColorValue,
  ContainerNodeSpec,
  DimSpec,
  FieldEntry,
  Fill,
  GroupBorder,
  IsoPlane,
  Justify,
  LanePhaseSpec,
  LayoutKind,
  MarkSpec,
  NodeSpec,
  NoteSpec,
  Point,
  PortSpec,
  RadiusStyle,
  SequenceItemSpec,
  ShadowStyle,
  ShapeKind,
  ShapeNodeSpec,
  Span,
  StateKind,
  WallStyle,
  WireCurve,
  WireEndMarker,
  WireMidMarker,
  WireSpec,
  WireStyle,
} from '#src/ir'

import {
  asAxisTickList,
  asBoolean,
  asColor,
  asEnum,
  asIdPair,
  asNumber,
  asPoint,
  asPointList,
  asPortList,
  asPositiveNumber,
  asRadius,
  asSpannedStringList,
  asSpannedUseList,
  asString,
  asStringList,
  recordItemSubSpans,
  reportUnknownAttr,
} from './parser-attrs'
import { parseAttrs, parseEndpoint, parseNumber } from './parser-cursor'
import type { ParsedAttr, ParserCursor, Spanned } from './parser-cursor'
import {
  ALIGNS,
  ARROW_KINDS,
  AUTO_DIRS,
  AXIS_DIRS,
  CHROME_STYLES,
  FILLS,
  GROUP_BORDERS,
  ISO_PLANES,
  JUSTIFIES,
  NODE_FLAG_KEYS,
  SHADOW_STYLES,
  STATE_KINDS,
  WALL_STYLES,
  WIRE_CURVES,
  WIRE_END_MARKERS,
  WIRE_MID_MARKERS,
  WIRE_STYLES,
} from './tokens'

export interface BlockTarget {
  readonly nodes: NodeSpec[]
  readonly wires: WireSpec[]
  readonly dims: DimSpec[]
  readonly notes: NoteSpec[]
  readonly marks: MarkSpec[]
  readonly items?: SequenceItemSpec[]
  readonly phases?: LanePhaseSpec[]
}

export type BlockBodyParser = (
  cursor: ParserCursor,
  target: BlockTarget,
) => Span

interface _MutableAnchor {
  rightOf?: string
  leftOf?: string
  above?: string
  below?: string
  between?: readonly [string, string]
  align?: Align
  gap?: number
}

interface _MutableNodeCommon {
  id?: string
  label?: string
  sub?: string
  detail?: string
  href?: string
  layer?: string
  use?: readonly string[]
  at?: Point
  size?: Point
  nudge?: Point
  anchor?: _MutableAnchor
  row?: number
  col?: number
  colSpan?: number
  rowSpan?: number
  fill?: Fill
  accent?: boolean
  color?: ColorValue
  badge?: string
  align?: Align
  border?: GroupBorder
  portLabels?: boolean
  ports?: readonly PortSpec[]
  shadow?: ShadowStyle
  chrome?: ChromeStyle
  radius?: RadiusStyle
  icon?: string
  art?: string
  span?: Span
  subSpans: Map<string, Span>
}

interface _MutableShape extends _MutableNodeCommon {
  nodeType: 'shape'
  shape: ShapeKind
  z?: number
  plane?: IsoPlane
  depth?: number
  wall?: WallStyle
  mono?: boolean
  divider?: boolean
  from?: number
  to?: number
  step?: number
  ticks?: readonly AxisTickValue[]
  labels?: readonly string[]
  stops?: readonly string[]
  unit?: string
  dir?: AxisDir
  arrow?: ArrowKind
  length?: number
  lanes?: readonly string[]
  fields?: readonly FieldEntry[]
  state?: StateKind
  children?: NodeSpec[]
  wires?: WireSpec[]
  dims?: DimSpec[]
  notes?: NoteSpec[]
  marks?: MarkSpec[]
}

interface _MutableContainer extends _MutableNodeCommon {
  nodeType: 'container'
  layout: LayoutKind
  children: NodeSpec[]
  gap?: number
  colGap?: number
  rowGap?: number
  padding?: number
  justify?: Justify
  cols?: number
  wrap?: boolean
  dir?: AutoDir
  dz?: number
  ticks?: readonly string[]
  wires?: WireSpec[]
  items?: SequenceItemSpec[]
  phases?: LanePhaseSpec[]
  dims?: DimSpec[]
  notes?: NoteSpec[]
  marks?: MarkSpec[]
}

interface _MutableWire {
  id?: string
  from: string
  to: string
  style?: WireStyle
  curve?: WireCurve
  arrow?: ArrowKind
  mid?: WireMidMarker
  start?: WireEndMarker
  end?: WireEndMarker
  label?: string
  via?: readonly Point[]
  at?: Point
  layer?: string
  accent?: boolean
  color?: ColorValue
  use?: readonly string[]
  span?: Span
}

type _CommonHandler = (
  cursor: ParserCursor,
  node: _MutableNodeCommon,
  attr: ParsedAttr,
) => void

type _ShapeHandler = (
  cursor: ParserCursor,
  node: _MutableShape,
  attr: ParsedAttr,
) => void

type _ContainerHandler = (
  cursor: ParserCursor,
  node: _MutableContainer,
  attr: ParsedAttr,
) => void

type _WireHandler = (
  cursor: ParserCursor,
  wire: _MutableWire,
  attr: ParsedAttr,
  subSpans: Map<string, Span>,
) => void

function ensure_anchor(node: _MutableNodeCommon): _MutableAnchor {
  node.anchor ??= {}
  return node.anchor
}

function set_anchor_ref(
  cursor: ParserCursor,
  node: _MutableNodeCommon,
  attr: ParsedAttr,
  field: 'rightOf' | 'leftOf' | 'above' | 'below',
): void {
  const ref = asString(cursor, attr.value, attr.rawKey)
  if (!ref) return
  ensure_anchor(node)[field] = ref
  node.subSpans.set(`anchor.${field}`, attr.value.span)
}

const COMMON_HANDLERS: Readonly<Record<string, _CommonHandler>> = {
  label: (c, n, a) => {
    const v = asString(c, a.value, a.rawKey)
    if (v !== undefined) {
      n.label = v
      n.subSpans.set('label', a.value.span)
    }
  },
  sub: (c, n, a) => {
    const v = asString(c, a.value, a.rawKey)
    if (v !== undefined) {
      n.sub = v
      n.subSpans.set('sub', a.value.span)
    }
  },
  detail: (c, n, a) => {
    n.detail = asString(c, a.value, a.rawKey) ?? n.detail
  },
  href: (c, n, a) => {
    n.href = asString(c, a.value, a.rawKey) ?? n.href
  },
  layer: (c, n, a) => {
    const v = asString(c, a.value, a.rawKey)
    if (v) {
      n.layer = v
      n.subSpans.set('layer', a.value.span)
    }
  },
  use: (c, n, a) => {
    const items = asSpannedUseList(c, a.value)
    if (items) {
      n.use = recordItemSubSpans('use', items, (k, sp) => {
        n.subSpans.set(k, sp)
      })
      n.subSpans.set('use', a.value.span)
    }
  },
  at: (c, n, a) => {
    n.at = asPoint(c, a.value, a.rawKey) ?? n.at
  },
  size: (c, n, a) => {
    n.size = asPoint(c, a.value, a.rawKey) ?? n.size
  },
  nudge: (c, n, a) => {
    n.nudge = asPoint(c, a.value, a.rawKey) ?? n.nudge
  },
  row: (c, n, a) => {
    n.row = asNumber(c, a.value, a.rawKey) ?? n.row
  },
  col: (c, n, a) => {
    n.col = asNumber(c, a.value, a.rawKey) ?? n.col
  },
  col_span: (c, n, a) => {
    n.colSpan = asNumber(c, a.value, a.rawKey) ?? n.colSpan
  },
  row_span: (c, n, a) => {
    n.rowSpan = asNumber(c, a.value, a.rawKey) ?? n.rowSpan
  },
  fill: (c, n, a) => {
    n.fill = asEnum(c, a.value, FILLS, 'fill') ?? n.fill
  },
  accent: (c, n, a) => {
    n.accent = asBoolean(c, a.value, a.rawKey) ?? n.accent
  },
  color: (c, n, a) => {
    const v = asColor(c, a.value)
    if (v !== undefined) {
      n.color = v
      n.subSpans.set('color', a.value.span)
    }
  },
  badge: (c, n, a) => {
    n.badge = asString(c, a.value, a.rawKey) ?? n.badge
  },
  border: (c, n, a) => {
    n.border = asEnum(c, a.value, GROUP_BORDERS, 'border') ?? n.border
  },
  port_labels: (c, n, a) => {
    n.portLabels = asBoolean(c, a.value, a.rawKey) ?? n.portLabels
  },
  ports: (c, n, a) => {
    n.ports = asPortList(c, a.value) ?? n.ports
  },
  right_of: (c, n, a) => {
    set_anchor_ref(c, n, a, 'rightOf')
  },
  left_of: (c, n, a) => {
    set_anchor_ref(c, n, a, 'leftOf')
  },
  above: (c, n, a) => {
    set_anchor_ref(c, n, a, 'above')
  },
  below: (c, n, a) => {
    set_anchor_ref(c, n, a, 'below')
  },
  between: (c, n, a) => {
    const pair = asIdPair(c, a.value)
    if (pair) {
      ensure_anchor(n).between = pair
      n.subSpans.set('anchor.between', a.value.span)
    }
  },
  anchor_align: (c, n, a) => {
    const v = asEnum(c, a.value, ALIGNS, 'align')
    if (v) ensure_anchor(n).align = v
  },
  anchor_gap: (c, n, a) => {
    const v = asNumber(c, a.value, a.rawKey)
    if (v !== undefined) ensure_anchor(n).gap = v
  },
}

const OPT_IN_COMMON_HANDLERS: Readonly<Record<string, _CommonHandler>> = {
  shadow: (c, n, a) => {
    n.shadow = asEnum(c, a.value, SHADOW_STYLES, 'shadow') ?? n.shadow
  },
  chrome: (c, n, a) => {
    n.chrome = asEnum(c, a.value, CHROME_STYLES, 'chrome') ?? n.chrome
  },
  radius: (c, n, a) => {
    n.radius = asRadius(c, a.value) ?? n.radius
  },
  icon: (c, n, a) => {
    n.icon = asString(c, a.value, a.rawKey) ?? n.icon
  },
  art: (c, n, a) => {
    n.art = asString(c, a.value, a.rawKey) ?? n.art
  },
}

const SHAPE_HANDLERS: Readonly<Record<string, _ShapeHandler>> = {
  z: (c, n, a) => {
    n.z = asNumber(c, a.value, a.rawKey) ?? n.z
  },
  plane: (c, n, a) => {
    n.plane = asEnum(c, a.value, ISO_PLANES, 'plane') ?? n.plane
  },
  depth: (c, n, a) => {
    n.depth = asPositiveNumber(c, a.value, a.rawKey) ?? n.depth
  },
  wall: (c, n, a) => {
    n.wall = asEnum(c, a.value, WALL_STYLES, 'wall') ?? n.wall
  },
  mono: (c, n, a) => {
    n.mono = asBoolean(c, a.value, a.rawKey) ?? n.mono
  },
  divider: (c, n, a) => {
    n.divider = asBoolean(c, a.value, a.rawKey) ?? n.divider
  },
  from: (c, n, a) => {
    n.from = asNumber(c, a.value, a.rawKey) ?? n.from
  },
  to: (c, n, a) => {
    n.to = asNumber(c, a.value, a.rawKey) ?? n.to
  },
  step: (c, n, a) => {
    n.step = asPositiveNumber(c, a.value, a.rawKey) ?? n.step
  },
  ticks: (c, n, a) => {
    n.ticks = asAxisTickList(c, a.value, a.rawKey) ?? n.ticks
  },
  labels: (c, n, a) => {
    n.labels = asStringList(c, a.value, a.rawKey) ?? n.labels
  },
  stops: (c, n, a) => {
    n.stops = asStringList(c, a.value, a.rawKey) ?? n.stops
  },
  unit: (c, n, a) => {
    n.unit = asString(c, a.value, a.rawKey) ?? n.unit
  },
  dir: (c, n, a) => {
    n.dir = asEnum(c, a.value, AXIS_DIRS, 'axis dir') ?? n.dir
  },
  arrow: (c, n, a) => {
    n.arrow = asEnum(c, a.value, ARROW_KINDS, 'arrow kind') ?? n.arrow
  },
  length: (c, n, a) => {
    n.length = asPositiveNumber(c, a.value, a.rawKey) ?? n.length
  },
  lanes: (c, n, a) => {
    const items = asSpannedStringList(c, a.value, a.rawKey)
    if (items) {
      n.lanes = recordItemSubSpans('lanes', items, (k, sp) => {
        n.subSpans.set(k, sp)
      })
      n.subSpans.set('lanes', a.value.span)
    }
  },
  state: (c, n, a) => {
    const v = asEnum(c, a.value, STATE_KINDS, 'state')
    if (v) {
      n.state = v
      n.subSpans.set('state', a.value.span)
    }
  },
  align: (c, n, a) => {
    n.align = asEnum(c, a.value, ALIGNS, 'align') ?? n.align
  },
  gap: (c, n, a) => {
    const v = asNumber(c, a.value, a.rawKey)
    if (v !== undefined) ensure_anchor(n).gap = v
  },
}

const CONTAINER_HANDLERS: Readonly<Record<string, _ContainerHandler>> = {
  gap: (c, n, a) => {
    n.gap = asNumber(c, a.value, a.rawKey) ?? n.gap
  },
  col_gap: (c, n, a) => {
    n.colGap = asNumber(c, a.value, a.rawKey) ?? n.colGap
  },
  row_gap: (c, n, a) => {
    n.rowGap = asNumber(c, a.value, a.rawKey) ?? n.rowGap
  },
  padding: (c, n, a) => {
    n.padding = asNumber(c, a.value, a.rawKey) ?? n.padding
  },
  align: (c, n, a) => {
    n.align = asEnum(c, a.value, ALIGNS, 'align') ?? n.align
  },
  justify: (c, n, a) => {
    n.justify = asEnum(c, a.value, JUSTIFIES, 'justify') ?? n.justify
  },
  cols: (c, n, a) => {
    n.cols = asNumber(c, a.value, a.rawKey) ?? n.cols
  },
  wrap: (c, n, a) => {
    n.wrap = asBoolean(c, a.value, a.rawKey) ?? n.wrap
  },
  dir: (c, n, a) => {
    n.dir = asEnum(c, a.value, AUTO_DIRS, 'dir') ?? n.dir
  },
  dz: (c, n, a) => {
    n.dz = asNumber(c, a.value, a.rawKey) ?? n.dz
  },
  ticks: (c, n, a) => {
    n.ticks = asStringList(c, a.value, a.rawKey) ?? n.ticks
  },
}

const WIRE_HANDLERS: Readonly<Record<string, _WireHandler>> = {
  id: (c, w, a) => {
    w.id = asString(c, a.value, a.rawKey) ?? w.id
  },
  style: (c, w, a) => {
    w.style = asEnum(c, a.value, WIRE_STYLES, 'wire style') ?? w.style
  },
  curve: (c, w, a, sub) => {
    const v = asEnum(c, a.value, WIRE_CURVES, 'wire curve')
    if (v) {
      w.curve = v
      sub.set('curve', a.value.span)
    }
  },
  arrow: (c, w, a) => {
    w.arrow = asEnum(c, a.value, ARROW_KINDS, 'arrow kind') ?? w.arrow
  },
  mid: (c, w, a) => {
    w.mid = asEnum(c, a.value, WIRE_MID_MARKERS, 'wire mid marker') ?? w.mid
  },
  start: (c, w, a) => {
    w.start =
      asEnum(c, a.value, WIRE_END_MARKERS, 'wire start marker') ?? w.start
  },
  end: (c, w, a) => {
    w.end = asEnum(c, a.value, WIRE_END_MARKERS, 'wire end marker') ?? w.end
  },
  label: (c, w, a) => {
    w.label = asString(c, a.value, a.rawKey) ?? w.label
  },
  via: (c, w, a) => {
    w.via = asPointList(c, a.value, a.rawKey) ?? w.via
  },
  at: (c, w, a) => {
    w.at = asPoint(c, a.value, a.rawKey) ?? w.at
  },
  layer: (c, w, a, sub) => {
    const v = asString(c, a.value, a.rawKey)
    if (v) {
      w.layer = v
      sub.set('layer', a.value.span)
    }
  },
  accent: (c, w, a) => {
    w.accent = asBoolean(c, a.value, a.rawKey) ?? w.accent
  },
  color: (c, w, a, sub) => {
    const v = asColor(c, a.value)
    if (v !== undefined) {
      w.color = v
      sub.set('color', a.value.span)
    }
  },
  use: (c, w, a, sub) => {
    const items = asSpannedUseList(c, a.value)
    if (items) {
      w.use = recordItemSubSpans('use', items, (k, sp) => {
        sub.set(k, sp)
      })
      sub.set('use', a.value.span)
    }
  },
}

const COMMON_KEYS = Object.keys(COMMON_HANDLERS)
const SHAPE_BASE_KEYS = [...COMMON_KEYS, 'align', 'gap', 'mono']

function make_allowed_set(
  base: readonly string[],
  extra: readonly string[],
): ReadonlySet<string> {
  return new Set([...base, ...extra])
}

const ALLOWED_BY_SHAPE: Readonly<Record<ShapeKind, ReadonlySet<string>>> = {
  box: make_allowed_set(SHAPE_BASE_KEYS, [
    'z',
    'plane',
    'depth',
    'wall',
    'shadow',
    'chrome',
    'radius',
    'divider',
    'icon',
    'art',
  ]),
  plate: make_allowed_set(SHAPE_BASE_KEYS, [
    'z',
    'plane',
    'depth',
    'wall',
    'shadow',
    'chrome',
    'radius',
    'divider',
    'icon',
    'art',
  ]),
  store: make_allowed_set(SHAPE_BASE_KEYS, ['shadow', 'icon', 'art']),
  bus: make_allowed_set(SHAPE_BASE_KEYS, []),
  chip: make_allowed_set(SHAPE_BASE_KEYS, ['radius', 'icon', 'art']),
  circle: make_allowed_set(SHAPE_BASE_KEYS, ['state', 'icon', 'art']),
  bar: make_allowed_set(SHAPE_BASE_KEYS, ['from', 'to', 'icon', 'art']),
  label: make_allowed_set(SHAPE_BASE_KEYS, []),
  region: make_allowed_set(SHAPE_BASE_KEYS, [
    'from',
    'to',
    'lanes',
    'icon',
    'art',
  ]),
  diamond: make_allowed_set(SHAPE_BASE_KEYS, []),
  cards: make_allowed_set(SHAPE_BASE_KEYS, [
    'shadow',
    'divider',
    'icon',
    'art',
  ]),
  record: make_allowed_set(SHAPE_BASE_KEYS, []),
  packet: make_allowed_set(SHAPE_BASE_KEYS, []),
  axis: make_allowed_set(SHAPE_BASE_KEYS, [
    'from',
    'to',
    'step',
    'ticks',
    'labels',
    'stops',
    'unit',
    'dir',
    'arrow',
    'length',
  ]),
}

const ALLOWED_BY_LAYOUT: Readonly<Record<LayoutKind, ReadonlySet<string>>> =
  {
    row: make_allowed_set(COMMON_KEYS, [
      'gap',
      'align',
      'justify',
      'wrap',
      'padding',
    ]),
    col: make_allowed_set(COMMON_KEYS, [
      'gap',
      'align',
      'justify',
      'wrap',
      'padding',
    ]),
    grid: make_allowed_set(COMMON_KEYS, [
      'cols',
      'gap',
      'col_gap',
      'row_gap',
      'align',
      'padding',
    ]),
    group: make_allowed_set(COMMON_KEYS, [
      'gap',
      'padding',
      'align',
      'justify',
      'dir',
      'shadow',
      'chrome',
      'radius',
      'icon',
      'art',
    ]),
    lanes: make_allowed_set(COMMON_KEYS, [
      'gap',
      'padding',
      'ticks',
      'align',
    ]),
    lane: make_allowed_set(COMMON_KEYS, ['gap', 'padding', 'align']),
    stack: make_allowed_set(COMMON_KEYS, ['dz', 'gap', 'padding', 'align']),
    auto: make_allowed_set(COMMON_KEYS, [
      'dir',
      'gap',
      'col_gap',
      'row_gap',
      'padding',
      'align',
    ]),
    manual: make_allowed_set(COMMON_KEYS, ['padding', 'align']),
    sequence: make_allowed_set(COMMON_KEYS, ['gap', 'padding', 'align']),
  }

const ALLOWED_WIRE_ATTRS = new Set(Object.keys(WIRE_HANDLERS))
const WIRE_FLAG_KEYS: ReadonlySet<string> = new Set(['accent'])
const EMPTY_FLAGS: ReadonlySet<string> = new Set()

const FIELD_ATTRS: ReadonlySet<string> = new Set([
  'color',
  'badge',
  'detail',
])

function flush_sub_spans(
  target: object,
  subSpans: ReadonlyMap<string, Span>,
): void {
  for (const [k, span] of subSpans) {
    setSubSpan(target, k, span)
  }
}

function finalize_node<T extends _MutableNodeCommon>(
  node: T,
): Omit<T, 'subSpans'> {
  const { subSpans, ...rest } = node
  flush_sub_spans(rest, subSpans)
  return rest
}

function check_removed_positional_id(
  cursor: ParserCursor,
  kindName: string,
  kindSpan: Span,
  prefixId: Spanned<string> | undefined,
): Spanned<string> | undefined {
  if (prefixId) return prefixId
  if (!cursor.at('ident')) return undefined
  const tok = cursor.peek()
  if (cursor.peek(1).kind === 'equals' || NODE_FLAG_KEYS.has(tok.value)) {
    return undefined
  }
  cursor.advance()
  const fullSpan = mergeSpans(kindSpan, tok.span)
  cursor.error(
    'LF1010',
    `positional node ID '${tok.value}' is not allowed; use '${tok.value}: ${kindName}'`,
    fullSpan,
    `use prefix ID syntax: '${tok.value}: ${kindName} ...'`,
    {
      message: `rewrite as '${tok.value}: ${kindName}'`,
      span: fullSpan,
      replacement: `${tok.value}: ${kindName}`,
    },
  )
  return { value: tok.value, span: tok.span }
}

function maybe_read_label(
  cursor: ParserCursor,
): Spanned<string> | undefined {
  if (!cursor.at('string')) return undefined
  const tok = cursor.advance()
  return { value: tok.value, span: tok.span }
}

function report_removed_node_attr(
  cursor: ParserCursor,
  attr: ParsedAttr,
  context: string,
  isFieldShape: boolean,
): boolean {
  if (attr.key === 'id') {
    cursor.error(
      'LF1013',
      `attribute 'id' is not allowed on ${context}`,
      attr.keySpan,
      "declare node IDs with prefix syntax: '<id>: <kind> ...'",
    )
    return true
  }
  if (attr.key === 'fields' && isFieldShape) {
    cursor.error(
      'LF1013',
      "attribute 'fields' was removed; declare fields inside a '{ ... }' block",
      attr.keySpan,
      'example: users: record "Users" { id: "uuid" badge="PK" }',
    )
    return true
  }
  return false
}

function is_field_shape(shape: ShapeKind): boolean {
  return shape === 'record' || shape === 'packet'
}

function lookup_shape_handler(
  key: string,
  allowed: ReadonlySet<string>,
): _ShapeHandler | _CommonHandler | undefined {
  if (!allowed.has(key)) return undefined
  return (
    SHAPE_HANDLERS[key] ??
    COMMON_HANDLERS[key] ??
    OPT_IN_COMMON_HANDLERS[key]
  )
}

function apply_one_shape_attr(
  cursor: ParserCursor,
  node: _MutableShape,
  attr: ParsedAttr,
  allowed: ReadonlySet<string>,
): void {
  if (
    report_removed_node_attr(
      cursor,
      attr,
      `shape '${node.shape}'`,
      is_field_shape(node.shape),
    )
  ) {
    return
  }
  const handler = lookup_shape_handler(attr.key, allowed)
  if (handler) handler(cursor, node, attr)
  else reportUnknownAttr(cursor, attr, allowed, `shape '${node.shape}'`)
}

function apply_shape_attrs(
  cursor: ParserCursor,
  node: _MutableShape,
  attrs: readonly ParsedAttr[],
): void {
  const allowed = ALLOWED_BY_SHAPE[node.shape]
  for (const attr of attrs) {
    apply_one_shape_attr(cursor, node, attr, allowed)
  }
}

function lookup_container_handler(
  key: string,
  allowed: ReadonlySet<string>,
): _ContainerHandler | _CommonHandler | undefined {
  if (!allowed.has(key)) return undefined
  return (
    CONTAINER_HANDLERS[key] ??
    COMMON_HANDLERS[key] ??
    OPT_IN_COMMON_HANDLERS[key]
  )
}

function apply_one_container_attr(
  cursor: ParserCursor,
  node: _MutableContainer,
  attr: ParsedAttr,
  allowed: ReadonlySet<string>,
): void {
  if (
    report_removed_node_attr(
      cursor,
      attr,
      `container '${node.layout}'`,
      false,
    )
  ) {
    return
  }
  const handler = lookup_container_handler(attr.key, allowed)
  if (handler) {
    handler(cursor, node, attr)
  } else {
    reportUnknownAttr(cursor, attr, allowed, `container '${node.layout}'`)
  }
}

function apply_container_attrs(
  cursor: ParserCursor,
  node: _MutableContainer,
  attrs: readonly ParsedAttr[],
): void {
  const allowed = ALLOWED_BY_LAYOUT[node.layout]
  for (const attr of attrs) {
    apply_one_container_attr(cursor, node, attr, allowed)
  }
}

function has_anchor_target(anchor: _MutableAnchor | undefined): boolean {
  if (!anchor) return false
  return (
    [
      anchor.rightOf,
      anchor.leftOf,
      anchor.above,
      anchor.below,
      anchor.between,
    ].find((v) => v !== undefined) !== undefined
  )
}

function reconcile_shape_align(node: _MutableShape): void {
  if (node.align === undefined || !has_anchor_target(node.anchor)) return
  if (node.anchor?.align !== undefined) return
  node.anchor!.align = node.align
  delete node.align
}

function reject_state_text_field(
  cursor: ParserCursor,
  node: _MutableShape,
  key: 'label' | 'sub',
  message: string,
): void {
  const value = node[key]
  if (!value) return
  cursor.error(
    'LF1013',
    message,
    node.subSpans.get(key) ?? node.span,
    "use 'chip' for a labeled terminator",
  )
  delete node[key]
}

function validate_state_marker_text(
  cursor: ParserCursor,
  node: _MutableShape,
  displayKind: string,
): void {
  if (node.shape !== 'circle' || node.state === undefined) return
  reject_state_text_field(
    cursor,
    node,
    'label',
    `'${displayKind}' cannot have a label`,
  )
  reject_state_text_field(
    cursor,
    node,
    'sub',
    `'${displayKind}' cannot have a subtitle ('sub')`,
  )
}

function init_mutable_shape(
  shape: ShapeKind,
  id: Spanned<string> | undefined,
  label: Spanned<string> | undefined,
  defaultState: StateKind | undefined,
): _MutableShape {
  const node: _MutableShape = {
    nodeType: 'shape',
    shape,
    subSpans: new Map(),
  }
  if (id) {
    node.id = id.value
    node.subSpans.set('id', id.span)
  }
  if (label !== undefined) {
    node.label = label.value
    node.subSpans.set('label', label.span)
  }
  if (defaultState !== undefined) node.state = defaultState
  return node
}

interface _MutableField {
  name: string
  type?: string
  bits?: number
  color?: ColorValue
  badge?: string
  detail?: string
  span?: Span
}

const FIELD_HANDLERS: Readonly<
  Record<string, (c: ParserCursor, f: _MutableField, a: ParsedAttr) => void>
> = {
  color: (c, f, a) => {
    const v = asColor(c, a.value)
    if (v !== undefined) {
      f.color = v
      setSubSpan(f, 'color', a.value.span)
    }
  },
  badge: (c, f, a) => {
    f.badge = asString(c, a.value, a.rawKey) ?? f.badge
  },
  detail: (c, f, a) => {
    f.detail = asString(c, a.value, a.rawKey) ?? f.detail
  },
}

function apply_field_attr(
  cursor: ParserCursor,
  field: _MutableField,
  attr: ParsedAttr,
): void {
  const handler = FIELD_HANDLERS[attr.key]
  if (handler) handler(cursor, field, attr)
  else reportUnknownAttr(cursor, attr, FIELD_ATTRS, 'field')
}

function read_field_name(
  cursor: ParserCursor,
): Spanned<string> | undefined {
  if (cursor.at('ident') || cursor.at('string')) {
    const tok = cursor.advance()
    return { value: tok.value, span: tok.span }
  }
  const tok = cursor.peek()
  cursor.error(
    'LF1010',
    `expected field name, found '${tok.value || tok.kind}'`,
    tok.span,
  )
  cursor.syncToStmtEnd()
  return undefined
}

function read_record_field_type(cursor: ParserCursor): string | undefined {
  if (!cursor.match('colon')) return undefined
  if (cursor.at('string') || cursor.at('ident')) {
    return cursor.advance().value
  }
  cursor.error(
    'LF1011',
    "expected field type string after ':'",
    cursor.peek().span,
    'example: id: "uuid"',
  )
  return undefined
}

function parse_record_field_stmt(
  cursor: ParserCursor,
): FieldEntry | undefined {
  const name = read_field_name(cursor)
  if (!name) return undefined
  const type = read_record_field_type(cursor)
  const field: _MutableField = {
    name: name.value,
    ...(type !== undefined ? { type } : {}),
  }
  for (const attr of parseAttrs(cursor, EMPTY_FLAGS)) {
    apply_field_attr(cursor, field, attr)
  }
  field.span = mergeSpans(name.span, cursor.prevSpan(name.span))
  return field
}

function parse_packet_field_stmt(
  cursor: ParserCursor,
): FieldEntry | undefined {
  const name = read_field_name(cursor)
  if (!name) return undefined
  if (!cursor.match('colon')) {
    cursor.error(
      'LF1011',
      `packet field '${name.value}' requires ': <bits>'`,
      cursor.peek().span,
      'example: ver: 4',
    )
    cursor.syncToStmtEnd()
    return undefined
  }
  const bits = parseNumber(cursor)
  if (!bits) {
    cursor.error(
      'LF1011',
      `expected numeric bit count after '${name.value}:'`,
      cursor.peek().span,
      'example: ver: 4',
    )
    cursor.syncToStmtEnd()
    return undefined
  }
  const field: _MutableField = { name: name.value, bits: bits.value }
  for (const attr of parseAttrs(cursor, EMPTY_FLAGS)) {
    apply_field_attr(cursor, field, attr)
  }
  field.span = mergeSpans(name.span, cursor.prevSpan(name.span))
  return field
}

function parse_field_block_step(
  cursor: ParserCursor,
  fields: FieldEntry[],
  parseOne: (c: ParserCursor) => FieldEntry | undefined,
): void {
  const before = cursor.pos
  const entry = parseOne(cursor)
  if (entry) fields.push(entry)
  if (cursor.pos === before) cursor.syncToStmtEnd()
}

function parse_field_block(
  cursor: ParserCursor,
  parseOne: (c: ParserCursor) => FieldEntry | undefined,
): { readonly fields: FieldEntry[]; readonly endSpan: Span } {
  const open = cursor.advance()
  const fields: FieldEntry[] = []
  cursor.skipSeparators()
  while (!cursor.at('rbrace') && !cursor.at('eof')) {
    parse_field_block_step(cursor, fields, parseOne)
    cursor.skipSeparators()
  }
  const close = cursor.match('rbrace')
  if (!close) {
    cursor.error('LF1015', "unclosed block: expected '}'", open.span)
    return { fields, endSpan: cursor.peek().span }
  }
  return { fields, endSpan: close.span }
}

function skip_unexpected_block(
  cursor: ParserCursor,
  shape: ShapeKind,
): Span {
  const open = cursor.advance()
  let depth = 1
  while (!cursor.at('eof') && depth > 0) {
    const tok = cursor.advance()
    if (tok.kind === 'lbrace') depth += 1
    else if (tok.kind === 'rbrace') depth -= 1
  }
  const endSpan = cursor.prevSpan(open.span)
  cursor.error(
    'LF1010',
    `shape '${shape}' does not accept a '{ ... }' block`,
    mergeSpans(open.span, endSpan),
    "only containers, 'plate', 'record', and 'packet' accept '{ ... }' blocks",
  )
  return endSpan
}

function flush_plate_body(node: _MutableShape, target: BlockTarget): void {
  node.children = target.nodes
  if (target.wires.length > 0) node.wires = target.wires
  if (target.dims.length > 0) node.dims = target.dims
  if (target.notes.length > 0) node.notes = target.notes
  if (target.marks.length > 0) node.marks = target.marks
}

function attach_plate_body(
  cursor: ParserCursor,
  node: _MutableShape,
  parseBlock: BlockBodyParser,
): Span {
  const target: BlockTarget = {
    nodes: [],
    wires: [],
    dims: [],
    notes: [],
    marks: [],
  }
  const endSpan = parseBlock(cursor, target)
  flush_plate_body(node, target)
  return endSpan
}

function attach_field_body(
  cursor: ParserCursor,
  node: _MutableShape,
): Span {
  const parseOne =
    node.shape === 'packet'
      ? parse_packet_field_stmt
      : parse_record_field_stmt
  const { fields, endSpan } = parse_field_block(cursor, parseOne)
  if (fields.length > 0) node.fields = fields
  return endSpan
}

function attach_shape_body(
  cursor: ParserCursor,
  node: _MutableShape,
  parseBlock: BlockBodyParser,
  fallbackEnd: Span,
): Span {
  if (!cursor.at('lbrace')) return fallbackEnd
  if (node.shape === 'plate') {
    return attach_plate_body(cursor, node, parseBlock)
  }
  if (node.shape === 'record' || node.shape === 'packet') {
    return attach_field_body(cursor, node)
  }
  return skip_unexpected_block(cursor, node.shape)
}

/**
 * Parses a shape declaration (`box`, `plate`, `store`, `bus`, `chip`,
 * `circle`, `bar`, `label`, `region`, `diamond`, `cards`, `record`,
 * `packet`, or canonical alias `start`/`end`), including `{ ... }` bodies
 * on `plate`, `record`, and `packet`.
 */
export function parseShapeNode(
  cursor: ParserCursor,
  shape: ShapeKind,
  startSpan: Span,
  kindSpan: Span,
  prefixId: Spanned<string> | undefined,
  parseBlock: BlockBodyParser,
  defaultState?: StateKind,
  displayKind?: string,
): ShapeNodeSpec {
  const kindLabel = displayKind ?? shape
  const id = check_removed_positional_id(
    cursor,
    kindLabel,
    kindSpan,
    prefixId,
  )
  const label = maybe_read_label(cursor)
  const attrs = parseAttrs(cursor, NODE_FLAG_KEYS)
  const node = init_mutable_shape(shape, id, label, defaultState)
  apply_shape_attrs(cursor, node, attrs)
  reconcile_shape_align(node)

  const endSpan = attach_shape_body(
    cursor,
    node,
    parseBlock,
    cursor.prevSpan(startSpan),
  )
  node.span = mergeSpans(startSpan, endSpan)
  validate_state_marker_text(cursor, node, kindLabel)
  return finalize_node(node) as ShapeNodeSpec
}

function flush_block_annotations(
  node: { dims?: DimSpec[]; notes?: NoteSpec[]; marks?: MarkSpec[] },
  target: BlockTarget,
): void {
  if (target.dims.length > 0) node.dims = target.dims
  if (target.notes.length > 0) node.notes = target.notes
  if (target.marks.length > 0) node.marks = target.marks
}

function non_empty_list<T>(list: T[] | undefined): T[] | undefined {
  return list && list.length > 0 ? list : undefined
}

function flush_container_body(
  node: _MutableContainer,
  target: BlockTarget,
): void {
  const wires = non_empty_list(target.wires)
  const items = non_empty_list(target.items)
  const phases = non_empty_list(target.phases)
  if (wires) node.wires = wires
  if (items) node.items = items
  if (phases) node.phases = phases
  flush_block_annotations(node, target)
}

function attach_container_body(
  cursor: ParserCursor,
  node: _MutableContainer,
  parseBlock: BlockBodyParser,
  fallbackEnd: Span,
): Span {
  if (!cursor.at('lbrace')) return fallbackEnd
  const target: BlockTarget = {
    nodes: node.children,
    wires: [],
    dims: [],
    notes: [],
    marks: [],
    ...(node.layout === 'sequence' ? { items: [] } : {}),
    ...(node.layout === 'lanes' ? { phases: [] } : {}),
  }
  const endSpan = parseBlock(cursor, target)
  flush_container_body(node, target)
  return endSpan
}

/**
 * Parses a container declaration (`row`, `col`, `grid`, `group`, `lanes`,
 * `lane`, `stack`, `auto`, `manual`, `sequence`) with its `{ ... }` body.
 */
export function parseContainerNode(
  cursor: ParserCursor,
  layout: LayoutKind,
  startSpan: Span,
  kindSpan: Span,
  prefixId: Spanned<string> | undefined,
  parseBlock: BlockBodyParser,
): ContainerNodeSpec {
  const id = check_removed_positional_id(cursor, layout, kindSpan, prefixId)
  const label = maybe_read_label(cursor)
  const attrs = parseAttrs(cursor, NODE_FLAG_KEYS)

  const node: _MutableContainer = {
    nodeType: 'container',
    layout,
    children: [],
    subSpans: new Map(),
  }
  if (id) {
    node.id = id.value
    node.subSpans.set('id', id.span)
  }
  if (label !== undefined) {
    node.label = label.value
    node.subSpans.set('label', label.span)
  }
  apply_container_attrs(cursor, node, attrs)

  const endSpan = attach_container_body(
    cursor,
    node,
    parseBlock,
    cursor.prevSpan(startSpan),
  )
  node.span = mergeSpans(startSpan, endSpan)
  return finalize_node(node) as ContainerNodeSpec
}

interface _ArrowSpec {
  readonly arrow: ArrowKind
  readonly dashed: boolean
}

const ARROW_TABLE: Readonly<Record<string, _ArrowSpec>> = {
  '->': { arrow: 'end', dashed: false },
  '<-': { arrow: 'start', dashed: false },
  '<->': { arrow: 'both', dashed: false },
  '--': { arrow: 'none', dashed: false },
  '-->': { arrow: 'end', dashed: true },
  '<--': { arrow: 'start', dashed: true },
  '<-->': { arrow: 'both', dashed: true },
}

interface _WireHop {
  readonly from: readonly Spanned<string>[]
  readonly arrow: ArrowKind
  readonly dashed: boolean
  readonly to: readonly Spanned<string>[]
  label?: string
}

function read_endpoint_list_items(cursor: ParserCursor): Spanned<string>[] {
  const items: Spanned<string>[] = []
  cursor.skipNewlines()
  while (!cursor.at('rbracket') && !cursor.at('eof')) {
    const ep = parseEndpoint(cursor)
    if (!ep) {
      cursor.error(
        'LF1011',
        'expected endpoint in wire list',
        cursor.peek().span,
      )
      break
    }
    items.push(ep)
    cursor.skipNewlines()
    cursor.match('comma')
    cursor.skipNewlines()
  }
  return items
}

function read_endpoint_list(
  cursor: ParserCursor,
): readonly Spanned<string>[] | undefined {
  const open = cursor.advance()
  const items = read_endpoint_list_items(cursor)
  if (!cursor.match('rbracket')) {
    cursor.error(
      'LF1011',
      "expected ']' to close wire endpoint list",
      open.span,
    )
  }
  if (items.length === 0) {
    cursor.error('LF1011', 'wire endpoint list cannot be empty', open.span)
    return undefined
  }
  return items
}

function read_wire_operand(
  cursor: ParserCursor,
): readonly Spanned<string>[] | undefined {
  if (cursor.at('lbracket')) return read_endpoint_list(cursor)
  const ep = parseEndpoint(cursor)
  return ep ? [ep] : undefined
}

function read_one_wire_hop(
  cursor: ParserCursor,
  from: readonly Spanned<string>[],
): _WireHop | undefined {
  const arrowTok = cursor.advance()
  const next = read_wire_operand(cursor)
  if (!next) {
    cursor.error(
      'LF1011',
      `expected target endpoint after '${arrowTok.value}'`,
      cursor.peek().span,
    )
    return undefined
  }
  const spec = ARROW_TABLE[arrowTok.value] ?? {
    arrow: 'end',
    dashed: false,
  }
  const inlineLabel = maybe_read_label(cursor)?.value
  return {
    from,
    arrow: spec.arrow,
    dashed: spec.dashed,
    to: next,
    ...(inlineLabel !== undefined ? { label: inlineLabel } : {}),
  }
}

function read_wire_hops(cursor: ParserCursor): _WireHop[] {
  const hops: _WireHop[] = []
  let prev = read_wire_operand(cursor)
  while (prev && cursor.at('arrow')) {
    const hop = read_one_wire_hop(cursor, prev)
    if (!hop) break
    hops.push(hop)
    prev = hop.to
  }
  return hops
}

function apply_wire_attrs(
  cursor: ParserCursor,
  wire: _MutableWire,
  attrs: readonly ParsedAttr[],
  subSpans: Map<string, Span>,
  reportUnknown: boolean,
): void {
  for (const attr of attrs) {
    const handler = WIRE_HANDLERS[attr.key]
    if (handler) {
      handler(cursor, wire, attr, subSpans)
    } else if (reportUnknown) {
      reportUnknownAttr(cursor, attr, ALLOWED_WIRE_ATTRS, 'wire')
    }
  }
}

interface _ExpandedLink {
  readonly from: Spanned<string>
  readonly to: Spanned<string>
  readonly arrow: ArrowKind
  readonly dashed: boolean
  readonly label?: string
}

function expand_wire_hops(hops: readonly _WireHop[]): _ExpandedLink[] {
  const out: _ExpandedLink[] = []
  for (const hop of hops) {
    for (const from of hop.from) {
      for (const to of hop.to) {
        out.push({
          from,
          to,
          arrow: hop.arrow,
          dashed: hop.dashed,
          ...(hop.label !== undefined ? { label: hop.label } : {}),
        })
      }
    }
  }
  return out
}

function build_wire_from_link(
  cursor: ParserCursor,
  link: _ExpandedLink,
  attrs: readonly ParsedAttr[],
  index: number,
  total: number,
): WireSpec {
  const wire: _MutableWire = {
    from: link.from.value,
    to: link.to.value,
    arrow: link.arrow,
    ...(link.dashed ? { style: 'dashed' } : {}),
    ...(link.label !== undefined ? { label: link.label } : {}),
    span: mergeSpans(link.from.span, link.to.span),
  }
  const subSpans = new Map<string, Span>([
    ['from', link.from.span],
    ['to', link.to.span],
  ])
  apply_wire_attrs(cursor, wire, attrs, subSpans, index === 0)
  if (wire.id && total > 1) wire.id = `${wire.id}-${index + 1}`
  flush_sub_spans(wire, subSpans)
  return wire
}

function read_trailing_wire_attrs(
  cursor: ParserCursor,
  hops: _WireHop[],
): readonly ParsedAttr[] {
  const attrs = [...parseAttrs(cursor, WIRE_FLAG_KEYS)]
  const lastHop = hops[hops.length - 1]
  if (lastHop && lastHop.label === undefined && cursor.at('string')) {
    lastHop.label = cursor.advance().value
    attrs.push(...parseAttrs(cursor, WIRE_FLAG_KEYS))
  }
  return attrs
}

/**
 * Parses a wire statement supporting solid/dashed arrows (`->`, `<-`,
 * `<->`, `--`, `-->`, `<--`, `<-->`), chains with per-hop labels (`a -> b
 * "req" -> c "sql"`), and fan-out/fan-in lists (`a -> [b, c]`, `[a, b] ->
 * c`).
 */
export function parseWireChain(
  cursor: ParserCursor,
  emit: (wire: WireSpec) => void,
): void {
  const hops = read_wire_hops(cursor)
  const attrs = read_trailing_wire_attrs(cursor, hops)
  const links = expand_wire_hops(hops)
  for (let i = 0; i < links.length; i += 1) {
    emit(build_wire_from_link(cursor, links[i]!, attrs, i, links.length))
  }
}
