/**
 * Canonical formatter printing idiomatic, human- and AI-readable Lineform
 * DSL from any {@link LineformSpec}.
 */

import type {
  ArrowKind,
  LineformSpec,
  ContainerNodeSpec,
  DimSpec,
  LanePhaseSpec,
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
} from '#src/ir'

const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_-]*$/

function quote_string(text: string): string {
  const escaped = text
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('\n', '\\n')
    .replaceAll('\t', '\\t')
    .replaceAll('\r', '\\r')
  return `"${escaped}"`
}

function format_ident_or_string(text: string): string {
  return IDENT_RE.test(text) ? text : quote_string(text)
}

function format_point(pt: Point): string {
  return `[${pt[0]}, ${pt[1]}]`
}

function format_target(target: string | Point): string {
  return typeof target === 'string' ? target : format_point(target)
}

function push_if<T>(
  out: string[],
  value: T | undefined,
  render: (v: T) => string,
): void {
  if (value !== undefined) out.push(render(value))
}

function push_list<T>(
  out: string[],
  list: readonly T[] | undefined,
  render: (items: readonly T[]) => string,
): void {
  if (list && list.length > 0) out.push(render(list))
}

function push_flag(
  out: string[],
  flag: boolean | undefined,
  name: string,
): void {
  if (flag) out.push(name)
}

function format_port(port: PortSpec): string {
  if (typeof port === 'string') return format_ident_or_string(port)
  const parts = [`id: ${quote_string(port.id)}`]
  push_if(parts, port.side, (v) => `side: ${v}`)
  push_if(parts, port.label, (v) => `label: ${quote_string(v)}`)
  push_if(parts, port.along, (v) => `along: ${v}`)
  return `{ ${parts.join(', ')} }`
}

function format_anchor_attrs(
  anchor: RelativeAnchor | undefined,
  usePrefixedAlign: boolean,
  isContainer: boolean,
  out: string[],
): void {
  if (!anchor) return
  push_if(out, anchor.rightOf, (v) => `right_of=${v}`)
  push_if(out, anchor.leftOf, (v) => `left_of=${v}`)
  push_if(out, anchor.above, (v) => `above=${v}`)
  push_if(out, anchor.below, (v) => `below=${v}`)
  push_if(out, anchor.between, (v) => `between=[${v[0]}, ${v[1]}]`)
  push_if(
    out,
    anchor.align,
    (v) => `${usePrefixedAlign ? 'anchor_align' : 'align'}=${v}`,
  )
  push_if(
    out,
    anchor.gap,
    (v) => `${isContainer ? 'anchor_gap' : 'gap'}=${v}`,
  )
}

function collect_common_attrs(
  node: NodeCommonSpec,
  isContainer: boolean,
  out: string[],
): void {
  push_if(out, node.at, (v) => `at=${format_point(v)}`)
  push_if(out, node.size, (v) => `size=${format_point(v)}`)
  push_if(out, node.nudge, (v) => `nudge=${format_point(v)}`)
  push_if(out, node.row, (v) => `row=${v}`)
  push_if(out, node.col, (v) => `col=${v}`)
  push_if(out, node.colSpan, (v) => `col_span=${v}`)
  push_if(out, node.rowSpan, (v) => `row_span=${v}`)
  format_anchor_attrs(
    node.anchor,
    isContainer || node.align !== undefined,
    isContainer,
    out,
  )
  push_if(out, node.fill, (v) => `fill=${v}`)
  push_flag(out, node.accent, 'accent')
  push_if(out, node.color, (v) => `color=${format_ident_or_string(v)}`)
  push_if(out, node.border, (v) => `border=${v}`)
  push_if(out, node.badge, (v) => `badge=${quote_string(v)}`)
  if (!isContainer) push_if(out, node.align, (v) => `align=${v}`)
  push_if(out, node.portLabels, (v) => `port_labels=${v}`)
  push_list(
    out,
    node.ports,
    (ps) => `ports=[${ps.map(format_port).join(', ')}]`,
  )
  push_if(out, node.note, (v) => `note=${quote_string(v)}`)
  push_if(out, node.detail, (v) => `detail=${quote_string(v)}`)
  push_if(out, node.href, (v) => `href=${quote_string(v)}`)
  push_if(out, node.layer, (v) => `layer=${format_ident_or_string(v)}`)
}

function collect_shape_attrs(node: ShapeNodeSpec): string[] {
  const out: string[] = []
  push_if(out, node.z, (v) => `z=${v}`)
  push_if(out, node.from, (v) => `from=${v}`)
  push_if(out, node.to, (v) => `to=${v}`)
  push_if(out, node.state, (v) => `state=${v}`)
  push_list(
    out,
    node.fields,
    (fs) => `fields=[${fs.map(quote_string).join(', ')}]`,
  )
  collect_common_attrs(node, false, out)
  return out
}

function collect_container_attrs(node: ContainerNodeSpec): string[] {
  const out: string[] = []
  push_if(out, node.gap, (v) => `gap=${v}`)
  push_if(out, node.colGap, (v) => `col_gap=${v}`)
  push_if(out, node.rowGap, (v) => `row_gap=${v}`)
  push_if(out, node.padding, (v) => `padding=${v}`)
  push_if(out, node.align, (v) => `align=${v}`)
  push_if(out, node.justify, (v) => `justify=${v}`)
  push_if(out, node.cols, (v) => `cols=${v}`)
  push_flag(out, node.wrap, 'wrap')
  push_if(out, node.dir, (v) => `dir=${v}`)
  push_if(out, node.dz, (v) => `dz=${v}`)
  push_list(
    out,
    node.ticks,
    (ts) => `ticks=[${ts.map(quote_string).join(', ')}]`,
  )
  collect_common_attrs(node, true, out)
  return out
}

function format_bracket_attrs(attrs: readonly string[]): string {
  return attrs.length > 0 ? ` [${attrs.join(', ')}]` : ''
}

function format_node_header(
  keyword: string,
  node: NodeCommonSpec,
  attrs: readonly string[],
): string {
  const parts = [keyword]
  push_if(parts, node.id, (v) => v)
  push_if(parts, node.label, quote_string)
  return `${parts.join(' ')}${format_bracket_attrs(attrs)}`
}

function needs_label_disambiguation(
  node: ShapeNodeSpec,
  topLevel: boolean,
  attrs: readonly string[],
): boolean {
  if (!topLevel || node.shape !== 'label') return false
  return node.id === undefined && attrs.length === 0
}

function format_shape_node(
  node: ShapeNodeSpec,
  indent: string,
  topLevel: boolean,
): string {
  const attrs = collect_shape_attrs(node)
  const base = format_node_header(node.shape, node, attrs)
  const header = needs_label_disambiguation(node, topLevel, attrs)
    ? `${base} []`
    : base

  if (!node.children || node.children.length === 0) {
    return `${indent}${header}`
  }
  const inner = node.children.map((child) =>
    format_node(child, `${indent}  `, false),
  )
  return `${indent}${header} {\n${inner.join('\n')}\n${indent}}`
}

function format_sequence_frame(
  frame: SequenceFrameSpec,
  indent: string,
): string {
  const label =
    frame.label !== undefined ? ` ${quote_string(frame.label)}` : ''
  const header = `${frame.kind}${label}`
  const childIndent = `${indent}  `
  const body = [
    ...(frame.wires ?? []).map(
      (wire) => `${childIndent}${format_wire(wire)}`,
    ),
    ...(frame.frames ?? []).map((child) =>
      format_sequence_frame(child, childIndent),
    ),
  ]
  if (body.length === 0) return `${indent}${header} {}`
  return `${indent}${header} {\n${body.join('\n')}\n${indent}}`
}

function format_lane_phase(phase: LanePhaseSpec, indent: string): string {
  const attrs: string[] = [`from=${phase.from}`, `to=${phase.to}`]
  push_flag(attrs, phase.accent, 'accent')
  push_if(attrs, phase.color, (v) => `color=${format_ident_or_string(v)}`)
  push_if(attrs, phase.layer, (v) => `layer=${format_ident_or_string(v)}`)
  const label =
    phase.label !== undefined ? ` ${quote_string(phase.label)}` : ''
  return `${indent}phase${label}${format_bracket_attrs(attrs)}`
}

function format_container_node(
  node: ContainerNodeSpec,
  indent: string,
): string {
  const attrs = collect_container_attrs(node)
  const header = format_node_header(node.layout, node, attrs)
  const childIndent = `${indent}  `
  const bodyLines = [
    ...(node.phases ?? []).map((phase) =>
      format_lane_phase(phase, childIndent),
    ),
    ...node.children.map((child) => format_node(child, childIndent, false)),
    ...(node.wires ?? []).map(
      (wire) => `${childIndent}${format_wire(wire)}`,
    ),
    ...(node.frames ?? []).map((frame) =>
      format_sequence_frame(frame, childIndent),
    ),
  ]
  if (bodyLines.length === 0) return `${indent}${header} {}`
  return `${indent}${header} {\n${bodyLines.join('\n')}\n${indent}}`
}

function format_node(
  node: NodeSpec,
  indent: string,
  topLevel: boolean,
): string {
  if (node.nodeType === 'shape') {
    return format_shape_node(node, indent, topLevel)
  }
  return format_container_node(node, indent)
}

const KIND_TO_ARROW: Readonly<Record<ArrowKind, string>> = {
  end: '->',
  start: '<-',
  both: '<->',
  none: '--',
}

function collect_wire_attrs(wire: WireSpec): string[] {
  const out: string[] = []
  push_if(out, wire.id, (v) => `id=${format_ident_or_string(v)}`)
  push_if(out, wire.style, (v) => `style=${v}`)
  push_if(out, wire.curve, (v) => `curve=${v}`)
  push_list(
    out,
    wire.via,
    (pts) => `via=[${pts.map(format_point).join(', ')}]`,
  )
  push_if(out, wire.at, (v) => `at=${format_point(v)}`)
  push_if(out, wire.layer, (v) => `layer=${format_ident_or_string(v)}`)
  push_flag(out, wire.accent, 'accent')
  push_if(out, wire.color, (v) => `color=${format_ident_or_string(v)}`)
  return out
}

function format_wire(wire: WireSpec): string {
  const arrow = KIND_TO_ARROW[wire.arrow ?? 'end']
  const label =
    wire.label !== undefined ? ` ${quote_string(wire.label)}` : ''
  const attrs = format_bracket_attrs(collect_wire_attrs(wire))
  return `${wire.from} ${arrow} ${wire.to}${label}${attrs}`
}

function format_dim(dim: DimSpec): string {
  const label = dim.label !== undefined ? ` ${quote_string(dim.label)}` : ''
  const attrs: string[] = []
  push_if(attrs, dim.offset, (v) => `offset=${v}`)
  push_flag(attrs, dim.accent, 'accent')
  push_if(attrs, dim.color, (v) => `color=${format_ident_or_string(v)}`)
  push_if(attrs, dim.layer, (v) => `layer=${format_ident_or_string(v)}`)
  return `dim ${format_target(dim.from)} .. ${format_target(dim.to)}${label}${format_bracket_attrs(attrs)}`
}

function format_note_num(n: number | string): string {
  return typeof n === 'number' ? String(n) : quote_string(n)
}

function format_note(note: NoteSpec): string {
  const attrs: string[] = []
  push_if(attrs, note.side, (v) => `side=${v}`)
  push_if(attrs, note.dist, (v) => `dist=${v}`)
  push_if(attrs, note.at, (v) => `at=${format_point(v)}`)
  push_if(attrs, note.n, (v) => `n=${format_note_num(v)}`)
  push_if(attrs, note.layer, (v) => `layer=${format_ident_or_string(v)}`)
  return `note ${format_target(note.to)} ${quote_string(note.text)}${format_bracket_attrs(attrs)}`
}

function format_mark(mark: MarkSpec): string {
  const attrs: string[] = []
  push_if(attrs, mark.r, (v) => `r=${v}`)
  push_if(attrs, mark.to, (v) => `to=${format_target(v)}`)
  push_if(attrs, mark.ticks, (v) => `ticks=${v}`)
  push_list(
    attrs,
    mark.labels,
    (ls) => `labels=[${ls.map(quote_string).join(', ')}]`,
  )
  push_flag(attrs, mark.accent, 'accent')
  push_if(attrs, mark.color, (v) => `color=${format_ident_or_string(v)}`)
  push_if(attrs, mark.layer, (v) => `layer=${format_ident_or_string(v)}`)
  return `mark ${mark.kind} ${format_target(mark.at)}${format_bracket_attrs(attrs)}`
}

function format_step(step: StepSpec): string {
  const idPart = step.id !== undefined ? ` ${step.id}` : ''
  const attrs: string[] = []
  push_list(attrs, step.focus, (fs) => `focus=[${fs.join(', ')}]`)
  push_list(attrs, step.wires, (ws) => `wires=[${ws.join(', ')}]`)
  push_list(attrs, step.layers, (ls) => `layers=[${ls.join(', ')}]`)
  const caption =
    step.caption !== undefined ? ` ${quote_string(step.caption)}` : ''
  return `step${idPart} ${quote_string(step.title)}${format_bracket_attrs(attrs)}${caption}`
}

function format_layer(layer: LayerSpec): string {
  const label =
    layer.label !== undefined ? ` ${quote_string(layer.label)}` : ''
  const attrs: string[] = []
  push_if(attrs, layer.visible, (v) => `visible=${v}`)
  return `layer ${format_ident_or_string(layer.id)}${label}${format_bracket_attrs(attrs)}`
}

function collect_directives(spec: LineformSpec): string[] {
  const lines: string[] = []
  push_if(lines, spec.title, (v) => `title ${quote_string(v)}`)
  push_if(lines, spec.label, (v) => `label ${quote_string(v)}`)
  push_if(lines, spec.variant, (v) => `variant ${v}`)
  push_if(lines, spec.theme, (v) => `theme ${format_ident_or_string(v)}`)
  push_if(lines, spec.accent, (v) => `accent ${format_ident_or_string(v)}`)
  push_if(lines, spec.projection, (v) => `projection ${v}`)
  push_if(lines, spec.grid, (v) => `grid ${format_point(v)}`)
  push_if(lines, spec.origin, (v) => `origin ${format_point(v)}`)
  push_if(lines, spec.seed, (v) => `seed ${v}`)
  push_if(lines, spec.portLabels, (v) => `port_labels ${v}`)
  return lines
}

function push_section<T>(
  sections: string[],
  items: readonly T[] | undefined,
  render: (item: T) => string,
): void {
  if (items && items.length > 0) sections.push(items.map(render).join('\n'))
}

/**
 * Formats any {@link LineformSpec} into clean, idiomatic Lineform DSL source
 * code that round-trips cleanly through {@link parseLineform}.
 */
export function formatLineform(spec: LineformSpec): string {
  const sections: string[] = []
  push_section(sections, collect_directives(spec), (line) => line)
  push_section(sections, spec.layers, format_layer)
  push_section(sections, spec.nodes, (node) => format_node(node, '', true))
  push_section(sections, spec.wires, format_wire)
  push_section(sections, spec.dims, format_dim)
  push_section(sections, spec.notes, format_note)
  push_section(sections, spec.marks, format_mark)
  push_section(sections, spec.steps, format_step)
  return sections.join('\n\n')
}
