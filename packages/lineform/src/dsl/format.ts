/**
 * Canonical formatter printing idiomatic, human- and AI-readable Lineform
 * v0.2.0 DSL from any {@link LineformSpec}.
 */

import type {
  ArrowKind,
  AxisTickValue,
  ContainerNodeSpec,
  DimSpec,
  FieldEntry,
  GridSpec,
  LanePhaseSpec,
  LayerSpec,
  LineformSpec,
  MarkSpec,
  NodeCommonSpec,
  NodeSpec,
  NoteSpec,
  Point,
  PortSpec,
  RelativeAnchor,
  SequenceBranchSpec,
  SequenceFrameSpec,
  SequenceItemSpec,
  ShapeNodeSpec,
  StepSpec,
  StylePresetSpec,
  SymbolDef,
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

function push_bool_flag(
  out: string[],
  flag: boolean | undefined,
  name: string,
): void {
  if (flag === true) out.push(name)
  else if (flag === false) out.push(`${name}=false`)
}

function format_axis_tick(tick: AxisTickValue): string {
  return typeof tick === 'number' ? String(tick) : quote_string(tick)
}

function format_use(names: readonly string[]): string {
  if (names.length === 1) return `use=${format_ident_or_string(names[0]!)}`
  return `use=[${names.map(format_ident_or_string).join(', ')}]`
}

function format_inline_attrs(attrs: readonly string[]): string {
  return attrs.length > 0 ? ` ${attrs.join(' ')}` : ''
}

function format_port(port: PortSpec): string {
  if (typeof port === 'string') return format_ident_or_string(port)
  const parts = [`id=${quote_string(port.id)}`]
  push_if(parts, port.side, (v) => `side=${v}`)
  push_if(parts, port.label, (v) => `label=${quote_string(v)}`)
  push_if(parts, port.along, (v) => `along=${v}`)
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
  push_bool_flag(out, node.portLabels, 'port_labels')
  push_if(out, node.shadow, (v) => `shadow=${v}`)
  push_if(out, node.chrome, (v) => `chrome=${v}`)
  push_if(out, node.radius, (v) => `radius=${v}`)
  push_if(out, node.icon, (v) => `icon=${quote_string(v)}`)
  push_if(out, node.art, (v) => `art=${quote_string(v)}`)
  push_list(
    out,
    node.ports,
    (ps) => `ports=[${ps.map(format_port).join(', ')}]`,
  )
  push_if(out, node.sub, (v) => `sub=${quote_string(v)}`)
  push_if(out, node.detail, (v) => `detail=${quote_string(v)}`)
  push_if(out, node.href, (v) => `href=${quote_string(v)}`)
  push_if(out, node.layer, (v) => `layer=${format_ident_or_string(v)}`)
  push_list(out, node.use, format_use)
}

function shape_keyword(node: ShapeNodeSpec): string {
  if (node.shape === 'circle' && node.state === 'initial') return 'start'
  if (node.shape === 'circle' && node.state === 'terminal') return 'end'
  return node.shape
}

function collect_axis_attrs(node: ShapeNodeSpec, out: string[]): void {
  push_if(out, node.step, (v) => `step=${v}`)
  push_list(
    out,
    node.ticks,
    (ts) => `ticks=[${ts.map(format_axis_tick).join(', ')}]`,
  )
  push_list(
    out,
    node.labels,
    (ls) => `labels=[${ls.map(quote_string).join(', ')}]`,
  )
  push_list(
    out,
    node.stops,
    (ss) => `stops=[${ss.map(quote_string).join(', ')}]`,
  )
  push_if(out, node.unit, (v) => `unit=${quote_string(v)}`)
  push_if(out, node.dir, (v) => `dir=${v}`)
  push_if(out, node.arrow, (v) => `arrow=${v}`)
  push_if(out, node.length, (v) => `length=${v}`)
}

function collect_shape_attrs(node: ShapeNodeSpec): string[] {
  const out: string[] = []
  push_if(out, node.z, (v) => `z=${v}`)
  push_if(out, node.plane, (v) => `plane=${v}`)
  push_if(out, node.depth, (v) => `depth=${v}`)
  push_if(out, node.wall, (v) => `wall=${v}`)
  push_bool_flag(out, node.mono, 'mono')
  push_bool_flag(out, node.divider, 'divider')
  push_if(out, node.from, (v) => `from=${v}`)
  push_if(out, node.to, (v) => `to=${v}`)
  collect_axis_attrs(node, out)
  push_list(
    out,
    node.lanes,
    (ls) => `lanes=[${ls.map(format_ident_or_string).join(', ')}]`,
  )
  const isStateAlias =
    node.shape === 'circle' &&
    (node.state === 'initial' || node.state === 'terminal')
  if (!isStateAlias) push_if(out, node.state, (v) => `state=${v}`)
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

function format_node_header(
  keyword: string,
  node: NodeCommonSpec,
  attrs: readonly string[],
): string {
  const prefix = node.id !== undefined ? `${node.id}: ${keyword}` : keyword
  const label =
    node.label !== undefined ? ` ${quote_string(node.label)}` : ''
  return `${prefix}${label}${format_inline_attrs(attrs)}`
}

function format_field_attrs(field: FieldEntry): string {
  const attrs: string[] = []
  push_if(attrs, field.color, (v) => `color=${format_ident_or_string(v)}`)
  push_if(attrs, field.badge, (v) => `badge=${quote_string(v)}`)
  push_if(attrs, field.detail, (v) => `detail=${quote_string(v)}`)
  return format_inline_attrs(attrs)
}

function format_field_entry(
  field: FieldEntry,
  isPacket: boolean,
  indent: string,
): string {
  const name = format_ident_or_string(field.name)
  const suffix = format_field_attrs(field)
  if (isPacket && field.bits !== undefined) {
    return `${indent}${name}: ${field.bits}${suffix}`
  }
  if (field.type !== undefined) {
    return `${indent}${name}: ${quote_string(field.type)}${suffix}`
  }
  return `${indent}${name}${suffix}`
}

function format_block_annotations(
  node: {
    readonly dims?: readonly DimSpec[]
    readonly notes?: readonly NoteSpec[]
    readonly marks?: readonly MarkSpec[]
  },
  childIndent: string,
): string[] {
  return [
    ...(node.dims ?? []).map((dim) => `${childIndent}${format_dim(dim)}`),
    ...(node.notes ?? []).map(
      (note) => `${childIndent}${format_note(note)}`,
    ),
    ...(node.marks ?? []).map(
      (mark) => `${childIndent}${format_mark(mark)}`,
    ),
  ]
}

function collect_plate_body(
  node: ShapeNodeSpec,
  childIndent: string,
): string[] {
  return [
    ...(node.children ?? []).map((child) =>
      format_node(child, childIndent),
    ),
    ...(node.wires ?? []).map(
      (wire) => `${childIndent}${format_wire(wire)}`,
    ),
    ...format_block_annotations(node, childIndent),
  ]
}

function format_field_block_body(
  node: ShapeNodeSpec,
  childIndent: string,
): string[] | undefined {
  if (node.shape !== 'record' && node.shape !== 'packet') return undefined
  if (!node.fields || node.fields.length === 0) return undefined
  const isPacket = node.shape === 'packet'
  return node.fields.map((field) =>
    format_field_entry(field, isPacket, childIndent),
  )
}

function format_shape_node(node: ShapeNodeSpec, indent: string): string {
  const attrs = collect_shape_attrs(node)
  const header = format_node_header(shape_keyword(node), node, attrs)
  const childIndent = `${indent}  `
  const body =
    format_field_block_body(node, childIndent) ??
    collect_plate_body(node, childIndent)
  if (body.length === 0) return `${indent}${header}`
  return `${indent}${header} {\n${body.join('\n')}\n${indent}}`
}

function format_sequence_item(
  item: SequenceItemSpec,
  indent: string,
): string {
  if (item.itemType === 'wire') return `${indent}${format_wire(item.wire)}`
  if (item.itemType === 'note') return `${indent}${format_note(item.note)}`
  return format_sequence_frame(item.frame, indent)
}

function format_sequence_block(
  header: string,
  items: readonly SequenceItemSpec[],
  indent: string,
): string {
  const childIndent = `${indent}  `
  const body = items.map((item) => format_sequence_item(item, childIndent))
  if (body.length === 0) return `${header} {}`
  return `${header} {\n${body.join('\n')}\n${indent}}`
}

function format_alt_branches(
  branches: readonly SequenceBranchSpec[],
  indent: string,
): string {
  return branches
    .map((branch, idx) => {
      const kw = idx === 0 ? 'alt' : 'else'
      const label =
        branch.label !== undefined ? ` ${quote_string(branch.label)}` : ''
      return format_sequence_block(`${kw}${label}`, branch.items, indent)
    })
    .join(' ')
}

function has_alt_branches(
  frame: SequenceFrameSpec,
): frame is SequenceFrameSpec & {
  readonly branches: readonly SequenceBranchSpec[]
} {
  return frame.kind === 'alt' && Boolean(frame.branches?.length)
}

function format_sequence_frame(
  frame: SequenceFrameSpec,
  indent: string,
): string {
  if (has_alt_branches(frame)) {
    return `${indent}${format_alt_branches(frame.branches, indent)}`
  }
  const label =
    frame.label !== undefined ? ` ${quote_string(frame.label)}` : ''
  return `${indent}${format_sequence_block(`${frame.kind}${label}`, frame.items ?? [], indent)}`
}

function format_lane_phase(phase: LanePhaseSpec, indent: string): string {
  const attrs: string[] = [`from=${phase.from}`, `to=${phase.to}`]
  push_flag(attrs, phase.accent, 'accent')
  push_if(attrs, phase.color, (v) => `color=${format_ident_or_string(v)}`)
  push_if(attrs, phase.layer, (v) => `layer=${format_ident_or_string(v)}`)
  push_list(attrs, phase.use, format_use)
  const label =
    phase.label !== undefined ? ` ${quote_string(phase.label)}` : ''
  return `${indent}phase${label}${format_inline_attrs(attrs)}`
}

function collect_container_members(
  node: ContainerNodeSpec,
  childIndent: string,
): string[] {
  return [
    ...(node.phases ?? []).map((phase) =>
      format_lane_phase(phase, childIndent),
    ),
    ...node.children.map((child) => format_node(child, childIndent)),
    ...(node.items ?? []).map((item) =>
      format_sequence_item(item, childIndent),
    ),
    ...(node.wires ?? []).map(
      (wire) => `${childIndent}${format_wire(wire)}`,
    ),
  ]
}

function format_container_node(
  node: ContainerNodeSpec,
  indent: string,
): string {
  const attrs = collect_container_attrs(node)
  const header = format_node_header(node.layout, node, attrs)
  const childIndent = `${indent}  `
  const bodyLines = [
    ...collect_container_members(node, childIndent),
    ...format_block_annotations(node, childIndent),
  ]
  if (bodyLines.length === 0) return `${indent}${header} {}`
  return `${indent}${header} {\n${bodyLines.join('\n')}\n${indent}}`
}

function format_node(node: NodeSpec, indent: string): string {
  if (node.nodeType === 'shape') return format_shape_node(node, indent)
  return format_container_node(node, indent)
}

const SOLID_ARROWS: Readonly<Record<ArrowKind, string>> = {
  end: '->',
  start: '<-',
  both: '<->',
  none: '--',
}

const DASHED_ARROWS: Readonly<Record<Exclude<ArrowKind, 'none'>, string>> =
  {
    end: '-->',
    start: '<--',
    both: '<-->',
  }

function resolve_wire_arrow(wire: WireSpec): {
  readonly arrow: string
  readonly omitDashedStyle: boolean
} {
  const kind = wire.arrow ?? 'end'
  if (wire.style === 'dashed' && kind !== 'none') {
    return { arrow: DASHED_ARROWS[kind], omitDashedStyle: true }
  }
  return { arrow: SOLID_ARROWS[kind], omitDashedStyle: false }
}

function collect_wire_attrs(
  wire: WireSpec,
  omitDashedStyle: boolean,
): string[] {
  const out: string[] = []
  push_if(out, wire.id, (v) => `id=${format_ident_or_string(v)}`)
  if (!omitDashedStyle) push_if(out, wire.style, (v) => `style=${v}`)
  push_if(out, wire.curve, (v) => `curve=${v}`)
  push_if(out, wire.mid, (v) => `mid=${v}`)
  push_if(out, wire.start, (v) => `start=${v}`)
  push_if(out, wire.end, (v) => `end=${v}`)
  push_list(
    out,
    wire.via,
    (pts) => `via=[${pts.map(format_point).join(', ')}]`,
  )
  push_if(out, wire.at, (v) => `at=${format_point(v)}`)
  push_if(out, wire.layer, (v) => `layer=${format_ident_or_string(v)}`)
  push_flag(out, wire.accent, 'accent')
  push_if(out, wire.color, (v) => `color=${format_ident_or_string(v)}`)
  push_list(out, wire.use, format_use)
  return out
}

function format_wire(wire: WireSpec): string {
  const { arrow, omitDashedStyle } = resolve_wire_arrow(wire)
  const label =
    wire.label !== undefined ? ` ${quote_string(wire.label)}` : ''
  const attrs = format_inline_attrs(
    collect_wire_attrs(wire, omitDashedStyle),
  )
  return `${wire.from} ${arrow} ${wire.to}${label}${attrs}`
}

function format_dim(dim: DimSpec): string {
  const label = dim.label !== undefined ? ` ${quote_string(dim.label)}` : ''
  const attrs: string[] = []
  push_if(attrs, dim.offset, (v) => `offset=${v}`)
  push_flag(attrs, dim.accent, 'accent')
  push_if(attrs, dim.color, (v) => `color=${format_ident_or_string(v)}`)
  push_if(attrs, dim.layer, (v) => `layer=${format_ident_or_string(v)}`)
  push_list(attrs, dim.use, format_use)
  return `dim ${format_target(dim.from)} .. ${format_target(dim.to)}${label}${format_inline_attrs(attrs)}`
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
  return `note ${format_target(note.to)} ${quote_string(note.text)}${format_inline_attrs(attrs)}`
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
  push_list(attrs, mark.use, format_use)
  return `mark ${mark.kind} ${format_target(mark.at)}${format_inline_attrs(attrs)}`
}

function format_step(step: StepSpec): string {
  const idPart = step.id !== undefined ? ` ${step.id}` : ''
  const attrs: string[] = []
  push_list(attrs, step.focus, (fs) => `focus=[${fs.join(', ')}]`)
  push_list(attrs, step.wires, (ws) => `wires=[${ws.join(', ')}]`)
  push_list(attrs, step.layers, (ls) => `layers=[${ls.join(', ')}]`)
  push_if(attrs, step.caption, (v) => `caption=${quote_string(v)}`)
  return `@step${idPart} ${quote_string(step.title)}${format_inline_attrs(attrs)}`
}

function format_layer(layer: LayerSpec): string {
  const label =
    layer.label !== undefined ? ` ${quote_string(layer.label)}` : ''
  const attrs: string[] = []
  push_if(attrs, layer.visible, (v) => `visible=${v}`)
  return `@layer ${format_ident_or_string(layer.id)}${label}${format_inline_attrs(attrs)}`
}

function collect_style_attrs(style: StylePresetSpec): string[] {
  const out: string[] = []
  push_if(out, style.color, (v) => `color=${format_ident_or_string(v)}`)
  push_flag(out, style.accent, 'accent')
  push_if(out, style.fill, (v) => `fill=${v}`)
  push_if(out, style.border, (v) => `border=${v}`)
  push_if(out, style.badge, (v) => `badge=${quote_string(v)}`)
  push_if(out, style.style, (v) => `style=${v}`)
  push_if(out, style.curve, (v) => `curve=${v}`)
  push_if(out, style.arrow, (v) => `arrow=${v}`)
  push_if(out, style.align, (v) => `align=${v}`)
  push_if(out, style.justify, (v) => `justify=${v}`)
  push_if(out, style.gap, (v) => `gap=${v}`)
  push_if(out, style.colGap, (v) => `col_gap=${v}`)
  push_if(out, style.rowGap, (v) => `row_gap=${v}`)
  push_if(out, style.padding, (v) => `padding=${v}`)
  push_if(out, style.layer, (v) => `layer=${format_ident_or_string(v)}`)
  push_bool_flag(out, style.portLabels, 'port_labels')
  push_if(out, style.depth, (v) => `depth=${v}`)
  push_if(out, style.wall, (v) => `wall=${v}`)
  push_if(out, style.shadow, (v) => `shadow=${v}`)
  push_if(out, style.chrome, (v) => `chrome=${v}`)
  push_bool_flag(out, style.mono, 'mono')
  push_if(out, style.radius, (v) => `radius=${v}`)
  push_bool_flag(out, style.divider, 'divider')
  push_if(out, style.mid, (v) => `mid=${v}`)
  push_if(out, style.start, (v) => `start=${v}`)
  push_if(out, style.end, (v) => `end=${v}`)
  return out
}

function format_symbol(symbol: SymbolDef): string {
  const name = format_ident_or_string(symbol.name)
  const attrs = [`path=${quote_string(symbol.path)}`]
  push_if(attrs, symbol.viewBox, (v) => `view_box=${quote_string(v)}`)
  return `@symbol ${name}${format_inline_attrs(attrs)}`
}

function format_grid_directive(grid: GridSpec): string {
  return grid.dashed ? `@grid ${grid.mode} dashed` : `@grid ${grid.mode}`
}

function format_style(style: StylePresetSpec): string {
  const name = format_ident_or_string(style.name)
  const attrs = collect_style_attrs(style)
  if (attrs.length === 0) return `@style ${name} {}`
  const body = attrs.map((attr) => `  ${attr}`).join('\n')
  return `@style ${name} {\n${body}\n}`
}

function collect_directives(spec: LineformSpec): string[] {
  const lines: string[] = []
  push_if(lines, spec.title, (v) => `@title ${quote_string(v)}`)
  push_if(lines, spec.caption, (v) => `@caption ${quote_string(v)}`)
  push_if(lines, spec.variant, (v) => `@variant ${v}`)
  push_if(lines, spec.theme, (v) => `@theme ${format_ident_or_string(v)}`)
  push_if(lines, spec.accent, (v) => `@accent ${format_ident_or_string(v)}`)
  push_if(lines, spec.projection, (v) => `@projection ${v}`)
  push_if(lines, spec.grid, format_grid_directive)
  push_if(lines, spec.canvas, (v) => `@canvas ${format_point(v)}`)
  push_if(lines, spec.origin, (v) => `@origin ${format_point(v)}`)
  push_if(lines, spec.seed, (v) => `@seed ${v}`)
  push_if(lines, spec.portLabels, (v) => `@port_labels ${v}`)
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
 * Formats any {@link LineformSpec} into clean, idiomatic Lineform v0.2.0 DSL
 * source code that round-trips cleanly through {@link parseLineform}.
 */
export function formatLineform(spec: LineformSpec): string {
  const sections: string[] = []
  push_section(sections, collect_directives(spec), (line) => line)
  push_section(
    sections,
    spec.symbols ? Object.values(spec.symbols) : undefined,
    format_symbol,
  )
  push_section(sections, spec.styles, format_style)
  push_section(sections, spec.layers, format_layer)
  push_section(sections, spec.nodes, (node) => format_node(node, ''))
  push_section(sections, spec.wires, format_wire)
  push_section(sections, spec.dims, format_dim)
  push_section(sections, spec.notes, format_note)
  push_section(sections, spec.marks, format_mark)
  push_section(sections, spec.steps, format_step)
  return sections.join('\n\n')
}
