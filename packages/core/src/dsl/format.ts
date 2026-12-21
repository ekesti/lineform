/**
 * Canonical formatter printing idiomatic, human- and AI-readable Blueprint
 * DSL from any {@link BlueprintSpec}.
 */

import type {
  ArrowKind,
  BlueprintSpec,
  ContainerNodeSpec,
  DimSpec,
  LayerSpec,
  MarkSpec,
  NodeCommonSpec,
  NodeSpec,
  NoteSpec,
  Point,
  PortSpec,
  RelativeAnchor,
  SequenceFrameSpec,
  ShapeNodeSpec,
  StepSpec,
  WireSpec,
} from '#src/ir/index.ts'

const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_-]*$/

function quoteString(text: string): string {
  const escaped = text
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('\n', '\\n')
    .replaceAll('\t', '\\t')
    .replaceAll('\r', '\\r')
  return `"${escaped}"`
}

function formatIdentOrString(text: string): string {
  return IDENT_RE.test(text) ? text : quoteString(text)
}

function formatPoint(pt: Point): string {
  return `[${pt[0]}, ${pt[1]}]`
}

function formatTarget(target: string | Point): string {
  return typeof target === 'string' ? target : formatPoint(target)
}

function pushIf<T>(
  out: string[],
  value: T | undefined,
  render: (v: T) => string,
): void {
  if (value !== undefined) out.push(render(value))
}

function pushList<T>(
  out: string[],
  list: readonly T[] | undefined,
  render: (items: readonly T[]) => string,
): void {
  if (list && list.length > 0) out.push(render(list))
}

function pushFlag(
  out: string[],
  flag: boolean | undefined,
  name: string,
): void {
  if (flag) out.push(name)
}

function formatPort(port: PortSpec): string {
  if (typeof port === 'string') return formatIdentOrString(port)
  const parts = [`id: ${quoteString(port.id)}`]
  pushIf(parts, port.side, (v) => `side: ${v}`)
  pushIf(parts, port.label, (v) => `label: ${quoteString(v)}`)
  pushIf(parts, port.along, (v) => `along: ${v}`)
  return `{ ${parts.join(', ')} }`
}

function formatAnchorAttrs(
  anchor: RelativeAnchor | undefined,
  usePrefixedAlign: boolean,
  isContainer: boolean,
  out: string[],
): void {
  if (!anchor) return
  pushIf(out, anchor.rightOf, (v) => `right_of=${v}`)
  pushIf(out, anchor.leftOf, (v) => `left_of=${v}`)
  pushIf(out, anchor.above, (v) => `above=${v}`)
  pushIf(out, anchor.below, (v) => `below=${v}`)
  pushIf(out, anchor.between, (v) => `between=[${v[0]}, ${v[1]}]`)
  pushIf(
    out,
    anchor.align,
    (v) => `${usePrefixedAlign ? 'anchor_align' : 'align'}=${v}`,
  )
  pushIf(
    out,
    anchor.gap,
    (v) => `${isContainer ? 'anchor_gap' : 'gap'}=${v}`,
  )
}

function collectCommonAttrs(
  node: NodeCommonSpec,
  isContainer: boolean,
  out: string[],
): void {
  pushIf(out, node.at, (v) => `at=${formatPoint(v)}`)
  pushIf(out, node.size, (v) => `size=${formatPoint(v)}`)
  pushIf(out, node.nudge, (v) => `nudge=${formatPoint(v)}`)
  pushIf(out, node.colSpan, (v) => `col_span=${v}`)
  pushIf(out, node.rowSpan, (v) => `row_span=${v}`)
  formatAnchorAttrs(
    node.anchor,
    isContainer || node.align !== undefined,
    isContainer,
    out,
  )
  pushIf(out, node.fill, (v) => `fill=${v}`)
  pushFlag(out, node.accent, 'accent')
  pushIf(out, node.color, (v) => `color=${formatIdentOrString(v)}`)
  pushIf(out, node.border, (v) => `border=${v}`)
  pushIf(out, node.badge, (v) => `badge=${quoteString(v)}`)
  if (!isContainer) pushIf(out, node.align, (v) => `align=${v}`)
  pushIf(out, node.portLabels, (v) => `port_labels=${v}`)
  pushList(
    out,
    node.ports,
    (ps) => `ports=[${ps.map(formatPort).join(', ')}]`,
  )
  pushIf(out, node.note, (v) => `note=${quoteString(v)}`)
  pushIf(out, node.detail, (v) => `detail=${quoteString(v)}`)
  pushIf(out, node.href, (v) => `href=${quoteString(v)}`)
  pushIf(out, node.layer, (v) => `layer=${formatIdentOrString(v)}`)
}

function collectShapeAttrs(node: ShapeNodeSpec): string[] {
  const out: string[] = []
  pushIf(out, node.z, (v) => `z=${v}`)
  pushIf(out, node.from, (v) => `from=${v}`)
  pushIf(out, node.to, (v) => `to=${v}`)
  pushIf(out, node.state, (v) => `state=${v}`)
  pushList(
    out,
    node.fields,
    (fs) => `fields=[${fs.map(quoteString).join(', ')}]`,
  )
  collectCommonAttrs(node, false, out)
  return out
}

function collectContainerAttrs(node: ContainerNodeSpec): string[] {
  const out: string[] = []
  pushIf(out, node.gap, (v) => `gap=${v}`)
  pushIf(out, node.padding, (v) => `padding=${v}`)
  pushIf(out, node.align, (v) => `align=${v}`)
  pushIf(out, node.justify, (v) => `justify=${v}`)
  pushIf(out, node.cols, (v) => `cols=${v}`)
  pushFlag(out, node.wrap, 'wrap')
  pushIf(out, node.dir, (v) => `dir=${v}`)
  pushIf(out, node.dz, (v) => `dz=${v}`)
  pushList(
    out,
    node.ticks,
    (ts) => `ticks=[${ts.map(quoteString).join(', ')}]`,
  )
  collectCommonAttrs(node, true, out)
  return out
}

function formatBracketAttrs(attrs: readonly string[]): string {
  return attrs.length > 0 ? ` [${attrs.join(', ')}]` : ''
}

function formatNodeHeader(
  keyword: string,
  node: NodeCommonSpec,
  attrs: readonly string[],
): string {
  const parts = [keyword]
  pushIf(parts, node.id, (v) => v)
  pushIf(parts, node.label, quoteString)
  return `${parts.join(' ')}${formatBracketAttrs(attrs)}`
}

function needsLabelDisambiguation(
  node: ShapeNodeSpec,
  topLevel: boolean,
  attrs: readonly string[],
): boolean {
  if (!topLevel || node.shape !== 'label') return false
  return node.id === undefined && attrs.length === 0
}

function formatShapeNode(
  node: ShapeNodeSpec,
  indent: string,
  topLevel: boolean,
): string {
  const attrs = collectShapeAttrs(node)
  const base = formatNodeHeader(node.shape, node, attrs)
  const header = needsLabelDisambiguation(node, topLevel, attrs)
    ? `${base} []`
    : base

  if (!node.children || node.children.length === 0) {
    return `${indent}${header}`
  }
  const inner = node.children.map((child) =>
    formatNode(child, `${indent}  `, false),
  )
  return `${indent}${header} {\n${inner.join('\n')}\n${indent}}`
}

function formatSequenceFrame(
  frame: SequenceFrameSpec,
  indent: string,
): string {
  const label =
    frame.label !== undefined ? ` ${quoteString(frame.label)}` : ''
  const header = `${frame.kind}${label}`
  const childIndent = `${indent}  `
  const body = [
    ...(frame.wires ?? []).map(
      (wire) => `${childIndent}${formatWire(wire)}`,
    ),
    ...(frame.frames ?? []).map((child) =>
      formatSequenceFrame(child, childIndent),
    ),
  ]
  if (body.length === 0) return `${indent}${header} {}`
  return `${indent}${header} {\n${body.join('\n')}\n${indent}}`
}

function formatContainerNode(
  node: ContainerNodeSpec,
  indent: string,
): string {
  const attrs = collectContainerAttrs(node)
  const header = formatNodeHeader(node.layout, node, attrs)
  const childIndent = `${indent}  `
  const bodyLines = [
    ...node.children.map((child) => formatNode(child, childIndent, false)),
    ...(node.wires ?? []).map(
      (wire) => `${childIndent}${formatWire(wire)}`,
    ),
    ...(node.frames ?? []).map((frame) =>
      formatSequenceFrame(frame, childIndent),
    ),
  ]
  if (bodyLines.length === 0) return `${indent}${header} {}`
  return `${indent}${header} {\n${bodyLines.join('\n')}\n${indent}}`
}

function formatNode(
  node: NodeSpec,
  indent: string,
  topLevel: boolean,
): string {
  if (node.nodeType === 'shape') {
    return formatShapeNode(node, indent, topLevel)
  }
  return formatContainerNode(node, indent)
}

const KIND_TO_ARROW: Readonly<Record<ArrowKind, string>> = {
  end: '->',
  start: '<-',
  both: '<->',
  none: '--',
}

function collectWireAttrs(wire: WireSpec): string[] {
  const out: string[] = []
  pushIf(out, wire.id, (v) => `id=${formatIdentOrString(v)}`)
  pushIf(out, wire.style, (v) => `style=${v}`)
  pushIf(out, wire.curve, (v) => `curve=${v}`)
  pushList(
    out,
    wire.via,
    (pts) => `via=[${pts.map(formatPoint).join(', ')}]`,
  )
  pushIf(out, wire.at, (v) => `at=${formatPoint(v)}`)
  pushIf(out, wire.layer, (v) => `layer=${formatIdentOrString(v)}`)
  pushFlag(out, wire.accent, 'accent')
  pushIf(out, wire.color, (v) => `color=${formatIdentOrString(v)}`)
  return out
}

function formatWire(wire: WireSpec): string {
  const arrow = KIND_TO_ARROW[wire.arrow ?? 'end']
  const label =
    wire.label !== undefined ? ` ${quoteString(wire.label)}` : ''
  const attrs = formatBracketAttrs(collectWireAttrs(wire))
  return `${wire.from} ${arrow} ${wire.to}${label}${attrs}`
}

function formatDim(dim: DimSpec): string {
  const label = dim.label !== undefined ? ` ${quoteString(dim.label)}` : ''
  const attrs: string[] = []
  pushIf(attrs, dim.offset, (v) => `offset=${v}`)
  pushFlag(attrs, dim.accent, 'accent')
  pushIf(attrs, dim.color, (v) => `color=${formatIdentOrString(v)}`)
  pushIf(attrs, dim.layer, (v) => `layer=${formatIdentOrString(v)}`)
  return `dim ${formatTarget(dim.from)} .. ${formatTarget(dim.to)}${label}${formatBracketAttrs(attrs)}`
}

function formatNoteNum(n: number | string): string {
  return typeof n === 'number' ? String(n) : quoteString(n)
}

function formatNote(note: NoteSpec): string {
  const attrs: string[] = []
  pushIf(attrs, note.side, (v) => `side=${v}`)
  pushIf(attrs, note.dist, (v) => `dist=${v}`)
  pushIf(attrs, note.at, (v) => `at=${formatPoint(v)}`)
  pushIf(attrs, note.n, (v) => `n=${formatNoteNum(v)}`)
  pushIf(attrs, note.layer, (v) => `layer=${formatIdentOrString(v)}`)
  return `note ${formatTarget(note.to)} ${quoteString(note.text)}${formatBracketAttrs(attrs)}`
}

function formatMark(mark: MarkSpec): string {
  const attrs: string[] = []
  pushIf(attrs, mark.r, (v) => `r=${v}`)
  pushIf(attrs, mark.to, (v) => `to=${formatTarget(v)}`)
  pushIf(attrs, mark.ticks, (v) => `ticks=${v}`)
  pushList(
    attrs,
    mark.labels,
    (ls) => `labels=[${ls.map(quoteString).join(', ')}]`,
  )
  pushFlag(attrs, mark.accent, 'accent')
  pushIf(attrs, mark.color, (v) => `color=${formatIdentOrString(v)}`)
  pushIf(attrs, mark.layer, (v) => `layer=${formatIdentOrString(v)}`)
  return `mark ${mark.kind} ${formatTarget(mark.at)}${formatBracketAttrs(attrs)}`
}

function formatStep(step: StepSpec): string {
  const idPart = step.id !== undefined ? ` ${step.id}` : ''
  const attrs: string[] = []
  pushList(attrs, step.focus, (fs) => `focus=[${fs.join(', ')}]`)
  pushList(attrs, step.wires, (ws) => `wires=[${ws.join(', ')}]`)
  pushList(attrs, step.layers, (ls) => `layers=[${ls.join(', ')}]`)
  const caption =
    step.caption !== undefined ? ` ${quoteString(step.caption)}` : ''
  return `step${idPart} ${quoteString(step.title)}${formatBracketAttrs(attrs)}${caption}`
}

function formatLayer(layer: LayerSpec): string {
  const label =
    layer.label !== undefined ? ` ${quoteString(layer.label)}` : ''
  const attrs: string[] = []
  pushIf(attrs, layer.visible, (v) => `visible=${v}`)
  return `layer ${formatIdentOrString(layer.id)}${label}${formatBracketAttrs(attrs)}`
}

function collectDirectives(spec: BlueprintSpec): string[] {
  const lines: string[] = []
  pushIf(lines, spec.title, (v) => `title ${quoteString(v)}`)
  pushIf(lines, spec.label, (v) => `label ${quoteString(v)}`)
  pushIf(lines, spec.variant, (v) => `variant ${v}`)
  pushIf(lines, spec.theme, (v) => `theme ${formatIdentOrString(v)}`)
  pushIf(lines, spec.accent, (v) => `accent ${formatIdentOrString(v)}`)
  pushIf(lines, spec.projection, (v) => `projection ${v}`)
  pushIf(lines, spec.grid, (v) => `grid ${formatPoint(v)}`)
  pushIf(lines, spec.origin, (v) => `origin ${formatPoint(v)}`)
  pushIf(lines, spec.seed, (v) => `seed ${v}`)
  pushIf(lines, spec.portLabels, (v) => `port_labels ${v}`)
  return lines
}

function pushSection<T>(
  sections: string[],
  items: readonly T[] | undefined,
  render: (item: T) => string,
): void {
  if (items && items.length > 0) sections.push(items.map(render).join('\n'))
}

/**
 * Formats any {@link BlueprintSpec} into clean, idiomatic Blueprint DSL
 * source code that round-trips cleanly through {@link parseBlueprint}.
 */
export function formatBlueprint(spec: BlueprintSpec): string {
  const sections: string[] = []
  pushSection(sections, collectDirectives(spec), (line) => line)
  pushSection(sections, spec.layers, formatLayer)
  pushSection(sections, spec.nodes, (node) => formatNode(node, '', true))
  pushSection(sections, spec.wires, formatWire)
  pushSection(sections, spec.dims, formatDim)
  pushSection(sections, spec.notes, formatNote)
  pushSection(sections, spec.marks, formatMark)
  pushSection(sections, spec.steps, formatStep)
  return sections.join('\n\n')
}
