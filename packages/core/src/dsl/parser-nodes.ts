/**
 * Node (container & shape), wire chain, and attribute builders for the
 * Blueprint DSL recursive-descent parser.
 */

import { setSubSpan } from '#src/analyze/spans.ts'
import { mergeSpans } from '#src/ir/index.ts'
import type {
  Align,
  ArrowKind,
  AutoDir,
  ContainerNodeSpec,
  Fill,
  GroupBorder,
  Justify,
  LayoutKind,
  NodeSpec,
  Point,
  PortSpec,
  ShapeKind,
  ShapeNodeSpec,
  Span,
  WireSpec,
  WireStyle,
} from '#src/ir/index.ts'

import {
  asBoolean,
  asEnum,
  asIdPair,
  asNumber,
  asPoint,
  asPointList,
  asPortList,
  asString,
  asStringList,
  reportUnknownAttr,
} from './parser-attrs.ts'
import { parseAttrs, parseEndpoint } from './parser-cursor.ts'
import type { ParsedAttr, ParserCursor, Spanned } from './parser-cursor.ts'
import {
  ALIGNS,
  ARROW_KINDS,
  AUTO_DIRS,
  FILLS,
  GROUP_BORDERS,
  JUSTIFIES,
  NODE_FLAG_KEYS,
  WIRE_STYLES,
} from './tokens.ts'

interface MutableAnchor {
  rightOf?: string
  leftOf?: string
  above?: string
  below?: string
  between?: readonly [string, string]
  align?: Align
  gap?: number
}

interface MutableNodeCommon {
  id?: string
  label?: string
  note?: string
  detail?: string
  href?: string
  layer?: string
  at?: Point
  size?: Point
  nudge?: Point
  anchor?: MutableAnchor
  colSpan?: number
  rowSpan?: number
  fill?: Fill
  accent?: boolean
  ports?: readonly PortSpec[]
  span?: Span
  subSpans: Map<string, Span>
}

interface MutableShape extends MutableNodeCommon {
  nodeType: 'shape'
  shape: ShapeKind
  z?: number
  from?: number
  to?: number
  children?: NodeSpec[]
}

interface MutableContainer extends MutableNodeCommon {
  nodeType: 'container'
  layout: LayoutKind
  children: NodeSpec[]
  gap?: number
  padding?: number
  align?: Align
  justify?: Justify
  cols?: number
  wrap?: boolean
  dir?: AutoDir
  dz?: number
  ticks?: readonly string[]
  border?: GroupBorder
  badge?: string
  wires?: WireSpec[]
}

interface MutableWire {
  id?: string
  from: string
  to: string
  style?: WireStyle
  arrow?: ArrowKind
  label?: string
  via?: readonly Point[]
  at?: Point
  layer?: string
  accent?: boolean
  span?: Span
}

type CommonHandler = (
  cursor: ParserCursor,
  node: MutableNodeCommon,
  attr: ParsedAttr,
) => void

type ShapeHandler = (
  cursor: ParserCursor,
  node: MutableShape,
  attr: ParsedAttr,
) => void

type ContainerHandler = (
  cursor: ParserCursor,
  node: MutableContainer,
  attr: ParsedAttr,
) => void

type WireHandler = (
  cursor: ParserCursor,
  wire: MutableWire,
  attr: ParsedAttr,
  subSpans: Map<string, Span>,
) => void

function ensureAnchor(node: MutableNodeCommon): MutableAnchor {
  node.anchor ??= {}
  return node.anchor
}

function setAnchorRef(
  cursor: ParserCursor,
  node: MutableNodeCommon,
  attr: ParsedAttr,
  field: 'rightOf' | 'leftOf' | 'above' | 'below',
): void {
  const ref = asString(cursor, attr.value, attr.rawKey)
  if (!ref) return
  ensureAnchor(node)[field] = ref
  node.subSpans.set(`anchor.${field}`, attr.value.span)
}

const COMMON_HANDLERS: Readonly<Record<string, CommonHandler>> = {
  id: (c, n, a) => {
    const v = asString(c, a.value, a.rawKey)
    if (v) {
      n.id = v
      n.subSpans.set('id', a.value.span)
    }
  },
  label: (c, n, a) => {
    n.label = asString(c, a.value, a.rawKey) ?? n.label
  },
  note: (c, n, a) => {
    n.note = asString(c, a.value, a.rawKey) ?? n.note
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
  at: (c, n, a) => {
    n.at = asPoint(c, a.value, a.rawKey) ?? n.at
  },
  size: (c, n, a) => {
    n.size = asPoint(c, a.value, a.rawKey) ?? n.size
  },
  nudge: (c, n, a) => {
    n.nudge = asPoint(c, a.value, a.rawKey) ?? n.nudge
  },
  colSpan: (c, n, a) => {
    n.colSpan = asNumber(c, a.value, a.rawKey) ?? n.colSpan
  },
  rowSpan: (c, n, a) => {
    n.rowSpan = asNumber(c, a.value, a.rawKey) ?? n.rowSpan
  },
  fill: (c, n, a) => {
    n.fill = asEnum(c, a.value, FILLS, 'fill') ?? n.fill
  },
  accent: (c, n, a) => {
    n.accent = asBoolean(c, a.value, a.rawKey) ?? n.accent
  },
  ports: (c, n, a) => {
    n.ports = asPortList(c, a.value) ?? n.ports
  },
  rightOf: (c, n, a) => {
    setAnchorRef(c, n, a, 'rightOf')
  },
  leftOf: (c, n, a) => {
    setAnchorRef(c, n, a, 'leftOf')
  },
  above: (c, n, a) => {
    setAnchorRef(c, n, a, 'above')
  },
  below: (c, n, a) => {
    setAnchorRef(c, n, a, 'below')
  },
  between: (c, n, a) => {
    const pair = asIdPair(c, a.value)
    if (pair) {
      ensureAnchor(n).between = pair
      n.subSpans.set('anchor.between', a.value.span)
    }
  },
  anchorAlign: (c, n, a) => {
    const v = asEnum(c, a.value, ALIGNS, 'align')
    if (v) ensureAnchor(n).align = v
  },
  anchorGap: (c, n, a) => {
    const v = asNumber(c, a.value, a.rawKey)
    if (v !== undefined) ensureAnchor(n).gap = v
  },
}

const SHAPE_HANDLERS: Readonly<Record<string, ShapeHandler>> = {
  z: (c, n, a) => {
    n.z = asNumber(c, a.value, a.rawKey) ?? n.z
  },
  from: (c, n, a) => {
    n.from = asNumber(c, a.value, a.rawKey) ?? n.from
  },
  to: (c, n, a) => {
    n.to = asNumber(c, a.value, a.rawKey) ?? n.to
  },
  align: (c, n, a) => {
    const v = asEnum(c, a.value, ALIGNS, 'align')
    if (v) ensureAnchor(n).align = v
  },
  gap: (c, n, a) => {
    const v = asNumber(c, a.value, a.rawKey)
    if (v !== undefined) ensureAnchor(n).gap = v
  },
}

const CONTAINER_HANDLERS: Readonly<Record<string, ContainerHandler>> = {
  gap: (c, n, a) => {
    n.gap = asNumber(c, a.value, a.rawKey) ?? n.gap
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
  border: (c, n, a) => {
    n.border = asEnum(c, a.value, GROUP_BORDERS, 'border') ?? n.border
  },
  badge: (c, n, a) => {
    n.badge = asString(c, a.value, a.rawKey) ?? n.badge
  },
}

const WIRE_HANDLERS: Readonly<Record<string, WireHandler>> = {
  id: (c, w, a) => {
    w.id = asString(c, a.value, a.rawKey) ?? w.id
  },
  style: (c, w, a) => {
    w.style = asEnum(c, a.value, WIRE_STYLES, 'wire style') ?? w.style
  },
  arrow: (c, w, a) => {
    w.arrow = asEnum(c, a.value, ARROW_KINDS, 'arrow kind') ?? w.arrow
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
}

const ALLOWED_SHAPE_ATTRS = new Set([
  ...Object.keys(COMMON_HANDLERS),
  ...Object.keys(SHAPE_HANDLERS),
])

const ALLOWED_CONTAINER_ATTRS = new Set([
  ...Object.keys(COMMON_HANDLERS),
  ...Object.keys(CONTAINER_HANDLERS),
])

const ALLOWED_WIRE_ATTRS = new Set(Object.keys(WIRE_HANDLERS))

const WIRE_FLAG_KEYS: ReadonlySet<string> = new Set(['accent'])

function flushSubSpans(
  target: object,
  subSpans: ReadonlyMap<string, Span>,
): void {
  for (const [k, span] of subSpans) {
    setSubSpan(target, k, span)
  }
}

function finalizeNode<T extends MutableNodeCommon>(
  node: T,
): Omit<T, 'subSpans'> {
  const { subSpans, ...rest } = node
  flushSubSpans(rest, subSpans)
  return rest
}

function maybeReadPositionalId(
  cursor: ParserCursor,
  existingId: Spanned<string> | undefined,
): Spanned<string> | undefined {
  if (existingId) return existingId
  if (!cursor.at('ident')) return undefined
  const tok = cursor.peek()
  if (cursor.peek(1).kind === 'equals') return undefined
  if (NODE_FLAG_KEYS.has(tok.value)) return undefined
  cursor.advance()
  return { value: tok.value, span: tok.span }
}

function maybeReadLabel(cursor: ParserCursor): string | undefined {
  if (!cursor.at('string')) return undefined
  return cursor.advance().value
}

function applyShapeAttrs(
  cursor: ParserCursor,
  node: MutableShape,
  attrs: readonly ParsedAttr[],
): void {
  for (const attr of attrs) {
    const handler = SHAPE_HANDLERS[attr.key] ?? COMMON_HANDLERS[attr.key]
    if (handler) {
      handler(cursor, node, attr)
    } else {
      reportUnknownAttr(
        cursor,
        attr,
        ALLOWED_SHAPE_ATTRS,
        `shape '${node.shape}'`,
      )
    }
  }
}

function applyContainerAttrs(
  cursor: ParserCursor,
  node: MutableContainer,
  attrs: readonly ParsedAttr[],
): void {
  for (const attr of attrs) {
    const handler =
      CONTAINER_HANDLERS[attr.key] ?? COMMON_HANDLERS[attr.key]
    if (handler) {
      handler(cursor, node, attr)
    } else {
      reportUnknownAttr(
        cursor,
        attr,
        ALLOWED_CONTAINER_ATTRS,
        `container '${node.layout}'`,
      )
    }
  }
}

export type BlockBodyParser = (
  cursor: ParserCursor,
  nodes: NodeSpec[],
  wires: WireSpec[],
  platePrefix?: string,
) => Span

/**
 * Parses a shape declaration (`box`, `plate`, `store`, `bus`, `chip`,
 * `circle`, `bar`, `label`), including optional `{ children }` on `plate`.
 */
export function parseShapeNode(
  cursor: ParserCursor,
  shape: ShapeKind,
  startSpan: Span,
  prefixId: Spanned<string> | undefined,
  parseBlock: BlockBodyParser,
  enclosingWires: WireSpec[],
): ShapeNodeSpec {
  const id = maybeReadPositionalId(cursor, prefixId)
  const label = maybeReadLabel(cursor)
  const attrs = parseAttrs(cursor, NODE_FLAG_KEYS)

  const node: MutableShape = {
    nodeType: 'shape',
    shape,
    ...(id ? { id: id.value } : {}),
    ...(label !== undefined ? { label } : {}),
    subSpans: new Map(),
  }
  if (id) node.subSpans.set('id', id.span)
  applyShapeAttrs(cursor, node, attrs)

  let endSpan = cursor.prevSpan(startSpan)
  if (cursor.at('lbrace')) {
    const children: NodeSpec[] = []
    endSpan = parseBlock(cursor, children, enclosingWires, node.id)
    node.children = children
  }

  node.span = mergeSpans(startSpan, endSpan)
  return finalizeNode(node) as ShapeNodeSpec
}

function attachContainerBody(
  cursor: ParserCursor,
  node: MutableContainer,
  parseBlock: BlockBodyParser,
  fallbackEnd: Span,
): Span {
  if (!cursor.at('lbrace')) return fallbackEnd
  const wires: WireSpec[] = []
  const endSpan = parseBlock(cursor, node.children, wires)
  if (wires.length > 0) node.wires = wires
  return endSpan
}

/**
 * Parses a container declaration (`row`, `col`, `grid`, `group`, `lanes`,
 * `lane`, `stack`, `auto`, `manual`) with its `{ ... }` body.
 */
export function parseContainerNode(
  cursor: ParserCursor,
  layout: LayoutKind,
  startSpan: Span,
  prefixId: Spanned<string> | undefined,
  parseBlock: BlockBodyParser,
): ContainerNodeSpec {
  const id = maybeReadPositionalId(cursor, prefixId)
  const label = maybeReadLabel(cursor)
  const attrs = parseAttrs(cursor, NODE_FLAG_KEYS)

  const node: MutableContainer = {
    nodeType: 'container',
    layout,
    children: [],
    subSpans: new Map(),
  }
  if (id) {
    node.id = id.value
    node.subSpans.set('id', id.span)
  }
  if (label !== undefined) node.label = label
  applyContainerAttrs(cursor, node, attrs)

  const endSpan = attachContainerBody(
    cursor,
    node,
    parseBlock,
    cursor.prevSpan(startSpan),
  )
  node.span = mergeSpans(startSpan, endSpan)
  return finalizeNode(node) as ContainerNodeSpec
}

const ARROW_TO_KIND: Readonly<Record<string, ArrowKind>> = {
  '->': 'end',
  '<-': 'start',
  '<->': 'both',
  '--': 'none',
}

interface WireChainLink {
  readonly from: Spanned<string>
  readonly arrow: ArrowKind
  readonly to: Spanned<string>
}

function readWireChain(cursor: ParserCursor): WireChainLink[] {
  const links: WireChainLink[] = []
  let prev = parseEndpoint(cursor)
  while (prev && cursor.at('arrow')) {
    const arrowTok = cursor.advance()
    const next = parseEndpoint(cursor)
    if (!next) {
      cursor.error(
        'BP1011',
        `expected target endpoint after '${arrowTok.value}'`,
        cursor.peek().span,
      )
      break
    }
    links.push({
      from: prev,
      arrow: ARROW_TO_KIND[arrowTok.value] ?? 'end',
      to: next,
    })
    prev = next
  }
  return links
}

function qualifyPlateRef(ref: string, prefix: string | undefined): string {
  if (!prefix) return ref
  return ref.includes('.') ? ref : `${prefix}.${ref}`
}

function applyWireAttrs(
  cursor: ParserCursor,
  wire: MutableWire,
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

function buildWireFromLink(
  cursor: ParserCursor,
  link: WireChainLink,
  inlineLabel: string | undefined,
  attrs: readonly ParsedAttr[],
  chainIdx: number,
  chainLen: number,
  platePrefix: string | undefined,
): WireSpec {
  const wire: MutableWire = {
    from: qualifyPlateRef(link.from.value, platePrefix),
    to: qualifyPlateRef(link.to.value, platePrefix),
    arrow: link.arrow,
    span: mergeSpans(link.from.span, link.to.span),
  }
  if (inlineLabel !== undefined) wire.label = inlineLabel
  const subSpans = new Map<string, Span>([
    ['from', link.from.span],
    ['to', link.to.span],
  ])
  applyWireAttrs(cursor, wire, attrs, subSpans, chainIdx === 0)
  if (wire.id && chainLen > 1) wire.id = `${wire.id}-${chainIdx + 1}`
  flushSubSpans(wire, subSpans)
  return wire
}

/**
 * Parses a wire statement including chained arrows (`a -> b -> c [attrs]`).
 */
export function parseWireChain(
  cursor: ParserCursor,
  outWires: WireSpec[],
  platePrefix?: string,
): void {
  const links = readWireChain(cursor)
  const inlineLabel = maybeReadLabel(cursor)
  const attrs = parseAttrs(cursor, WIRE_FLAG_KEYS)
  for (let i = 0; i < links.length; i += 1) {
    outWires.push(
      buildWireFromLink(
        cursor,
        links[i]!,
        inlineLabel,
        attrs,
        i,
        links.length,
        platePrefix,
      ),
    )
  }
}
