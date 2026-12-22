/**
 * Sequence diagram container layout (`sequence`): horizontal participants
 * with label-aware gap expansion, vertical lifelines, chronological message
 * rows (including right-side self-calls), and nested
 * `alt`/`else`/`loop`/`opt` combined fragment frames.
 */

import type {
  Rect,
  ResolvedContainerNode,
  ResolvedNode,
  ResolvedSequenceBranch,
  ResolvedSequenceFrame,
  ResolvedWire,
} from '#src/ir'
import { UNIT, estimateTextWidthPx, optional } from '#src/route'

import type {
  MeasureContext,
  MeasuredChild,
  MeasuredNode,
  SequenceFrameLayoutSpec,
  SequenceLifelineSpec,
  SequenceWireLayoutSpec,
} from './types'
import { wirePillWidthPx } from './wire-gap'

const DEFAULT_PARTICIPANT_GAP = 3
const FIRST_MSG_GAP = 1.5
const MSG_ROW_STEP = 2.1
const SELF_LOOP_H = 1.4
const SELF_ROW_STEP = 2.8
const SELF_LOOP_W = 1.8
const FRAME_HEADER_H = 1.6
const FRAME_HEADER_LABELED_H = 2.35
const FRAME_DIVIDER_H = 1.6
const FRAME_DIVIDER_LABELED_H = 2.35
const FRAME_INNER_BOTTOM_PAD = 1.05
const FRAME_NESTED_BOTTOM_PAD = 0.65
const FRAME_POST_LABELED_GAP = 1.65
const FRAME_POST_WIRE_GAP = 1.15
const FRAME_POST_FRAME_GAP = 0.85
const FRAME_PAD_X = 1.2
const LIFELINE_TAIL = 1

interface _ParticipantInfo {
  readonly index: number
  readonly node: ResolvedNode
  readonly measured: MeasuredNode
  readonly x: number
  readonly y: number
  readonly cx: number
  readonly bottomY: number
}

interface _FrameBranch {
  readonly label?: string
  readonly allWireIds: ReadonlySet<string>
  readonly nested: readonly _CombinedFrame[]
}

interface _CombinedFrame {
  readonly primary: ResolvedSequenceFrame
  readonly branches: readonly _FrameBranch[]
  readonly allWireIds: ReadonlySet<string>
  readonly depth: number
}

function build_participant_map(
  children: readonly ResolvedNode[],
): Map<string, number> {
  const map = new Map<string, number>()
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i]
    if (child) map.set(child.scopedId, i)
  }
  return map
}

function filter_sequence_wires(
  wires: readonly ResolvedWire[],
  partIndex: ReadonlyMap<string, number>,
): ResolvedWire[] {
  return wires.filter(
    (w) => partIndex.has(w.from.nodeId) && partIndex.has(w.to.nodeId),
  )
}

function pair_half_width(
  measured: readonly MeasuredNode[],
  fromIdx: number,
  toIdx: number,
): number {
  const left = measured[Math.min(fromIdx, toIdx)]?.w ?? 4
  const right = measured[Math.max(fromIdx, toIdx)]?.w ?? 4
  return (left + right) / 2
}

function wire_required_gap(
  wire: ResolvedWire,
  fromIdx: number,
  toIdx: number,
  measured: readonly MeasuredNode[],
): number {
  const pillU = wire.label ? (wirePillWidthPx(wire.label) + 32) / UNIT : 2.5
  if (fromIdx === toIdx) {
    return SELF_LOOP_W + (wire.label ? pillU * 0.75 : 1)
  }
  return Math.max(0, pillU - pair_half_width(measured, fromIdx, toIdx))
}

function bump_gap_at(
  gaps: number[],
  slot: number,
  req: number,
  baseGap: number,
): void {
  gaps[slot] = Math.max(gaps[slot] ?? baseGap, req)
}

function record_wire_gap_slot(
  u: number,
  v: number,
  req: number,
  baseGap: number,
  gaps: number[],
): number {
  if (u === v) {
    if (u >= gaps.length) return req
    bump_gap_at(gaps, u, req, baseGap)
    return 0
  }
  if (Math.abs(u - v) === 1) bump_gap_at(gaps, Math.min(u, v), req, baseGap)
  return 0
}

function compute_participant_gaps(
  measured: readonly MeasuredNode[],
  wires: readonly ResolvedWire[],
  partIndex: ReadonlyMap<string, number>,
  baseGap: number,
): { gaps: number[]; tailExtra: number } {
  const count = measured.length
  const gaps = Array.from({ length: Math.max(0, count - 1) }, () => baseGap)
  let tailExtra = 0
  for (const wire of wires) {
    const u = partIndex.get(wire.from.nodeId)
    const v = partIndex.get(wire.to.nodeId)
    if (u === undefined || v === undefined) continue
    const req = wire_required_gap(wire, u, v, measured)
    tailExtra = Math.max(
      tailExtra,
      record_wire_gap_slot(u, v, req, baseGap, gaps),
    )
  }
  return { gaps, tailExtra }
}

function place_participants(
  measured: readonly MeasuredNode[],
  gaps: readonly number[],
): { participants: _ParticipantInfo[]; headerH: number; totalW: number } {
  let headerH = 0
  for (const m of measured) headerH = Math.max(headerH, m.h)
  const participants: _ParticipantInfo[] = []
  let cursorX = 0
  for (let i = 0; i < measured.length; i += 1) {
    const m = measured[i]
    if (!m) continue
    const y = (headerH - m.h) / 2
    participants.push({
      index: i,
      node: m.node,
      measured: m,
      x: cursorX,
      y,
      cx: cursorX + m.w / 2,
      bottomY: y + m.h,
    })
    cursorX += m.w + (gaps[i] ?? 0)
  }
  return { participants, headerH, totalW: cursorX }
}

function collect_branch_wire_ids(
  branch: ResolvedSequenceBranch,
  out: Set<string>,
): void {
  for (const id of branch.wireIds) out.add(id)
  for (const child of branch.frames) collect_frame_wire_ids(child, out)
}

function collect_frame_wire_ids(
  frame: ResolvedSequenceFrame,
  out: Set<string>,
): void {
  for (const id of frame.wireIds) out.add(id)
  for (const child of frame.frames) collect_frame_wire_ids(child, out)
  for (const br of frame.branches ?? []) collect_branch_wire_ids(br, out)
}

function build_branch_from_resolved(
  branch: ResolvedSequenceBranch,
  depth: number,
): _FrameBranch {
  const allWireIds = new Set<string>()
  collect_branch_wire_ids(branch, allWireIds)
  return {
    ...optional('label', branch.label),
    allWireIds,
    nested: group_frames(branch.frames, depth + 1),
  }
}

function build_single_frame_branch(
  frame: ResolvedSequenceFrame,
  depth: number,
): _FrameBranch {
  const allWireIds = new Set<string>()
  collect_frame_wire_ids(frame, allWireIds)
  return {
    ...optional('label', frame.label),
    allWireIds,
    nested: group_frames(frame.frames, depth + 1),
  }
}

function merge_wire_sets(branches: readonly _FrameBranch[]): Set<string> {
  const out = new Set<string>()
  for (const br of branches) {
    for (const id of br.allWireIds) out.add(id)
  }
  return out
}

function build_combined_frame(
  frame: ResolvedSequenceFrame,
  depth: number,
): _CombinedFrame {
  const branches = frame.branches?.length
    ? frame.branches.map((br) => build_branch_from_resolved(br, depth))
    : [build_single_frame_branch(frame, depth)]
  return {
    primary: frame,
    branches,
    allWireIds: merge_wire_sets(branches),
    depth,
  }
}

function group_frames(
  frames: readonly ResolvedSequenceFrame[] | undefined,
  depth: number,
): _CombinedFrame[] {
  return (frames ?? []).map((frame) => build_combined_frame(frame, depth))
}

function index_wire_order(
  wires: readonly ResolvedWire[],
): Map<string, number> {
  const map = new Map<string, number>()
  for (let i = 0; i < wires.length; i += 1) {
    const w = wires[i]
    if (w) map.set(w.id, i)
  }
  return map
}

function wire_range_for_set(
  ids: ReadonlySet<string>,
  order: ReadonlyMap<string, number>,
): { first: number; last: number } | undefined {
  let first = Infinity
  let last = -1
  for (const id of ids) {
    const idx = order.get(id)
    if (idx === undefined) continue
    first = Math.min(first, idx)
    last = Math.max(last, idx)
  }
  return last >= first ? { first, last } : undefined
}

interface _FrameLayoutBounds {
  readonly frame: _CombinedFrame
  readonly firstWire: number
  readonly lastWire: number
  readonly dividerWireIndices: readonly number[]
  readonly dividerLabels: readonly string[]
  topY: number
  botY: number
  dividerYs: number[]
}

function collect_branch_dividers(
  branches: readonly _FrameBranch[],
  order: ReadonlyMap<string, number>,
): { indices: number[]; labels: string[] } {
  const indices: number[] = []
  const labels: string[] = []
  for (let i = 1; i < branches.length; i += 1) {
    const br = branches[i]
    if (!br) continue
    const range = wire_range_for_set(br.allWireIds, order)
    if (range) {
      indices.push(range.first)
      labels.push(br.label ?? '')
    }
  }
  return { indices, labels }
}

function flatten_frames(
  combined: readonly _CombinedFrame[],
  order: ReadonlyMap<string, number>,
  out: _FrameLayoutBounds[],
): void {
  for (const item of combined) {
    const range = wire_range_for_set(item.allWireIds, order)
    if (range) {
      const divs = collect_branch_dividers(item.branches, order)
      out.push({
        frame: item,
        firstWire: range.first,
        lastWire: range.last,
        dividerWireIndices: divs.indices,
        dividerLabels: divs.labels,
        topY: 0,
        botY: 0,
        dividerYs: [],
      })
    }
    for (const br of item.branches) {
      flatten_frames(br.nested, order, out)
    }
  }
}

function is_labeled_horizontal_wire(wire: ResolvedWire): boolean {
  return Boolean(wire.label && wire.from.nodeId !== wire.to.nodeId)
}

function open_frames_at(
  wireIdx: number,
  labeledHoriz: boolean,
  frames: readonly _FrameLayoutBounds[],
  cursorY: number,
): number {
  const step = labeledHoriz ? FRAME_HEADER_LABELED_H : FRAME_HEADER_H
  let y = cursorY
  for (const fb of frames) {
    if (fb.firstWire === wireIdx) {
      fb.topY = y
      y += step
    }
  }
  return y
}

function apply_dividers_at(
  wireIdx: number,
  labeledHoriz: boolean,
  frames: readonly _FrameLayoutBounds[],
  cursorY: number,
): number {
  const step = labeledHoriz ? FRAME_DIVIDER_LABELED_H : FRAME_DIVIDER_H
  let y = cursorY
  for (const fb of frames) {
    for (const divIdx of fb.dividerWireIndices) {
      if (divIdx === wireIdx) {
        fb.dividerYs.push(y)
        y += step
      }
    }
  }
  return y
}

function wire_starts_frame_or_divider(
  wireIdx: number,
  frames: readonly _FrameLayoutBounds[],
): boolean {
  for (const fb of frames) {
    if (
      fb.firstWire === wireIdx ||
      fb.dividerWireIndices.includes(wireIdx)
    ) {
      return true
    }
  }
  return false
}

function post_close_gap(
  nextIdx: number,
  wires: readonly ResolvedWire[],
  frames: readonly _FrameLayoutBounds[],
): number {
  const nextWire = wires[nextIdx]
  if (!nextWire) return 0
  if (wire_starts_frame_or_divider(nextIdx, frames)) {
    return FRAME_POST_FRAME_GAP
  }
  return is_labeled_horizontal_wire(nextWire)
    ? FRAME_POST_LABELED_GAP
    : FRAME_POST_WIRE_GAP
}

function collect_closing_frames(
  wireIdx: number,
  frames: readonly _FrameLayoutBounds[],
): _FrameLayoutBounds[] {
  const out: _FrameLayoutBounds[] = []
  for (let i = frames.length - 1; i >= 0; i -= 1) {
    const fb = frames[i]
    if (fb?.lastWire === wireIdx) out.push(fb)
  }
  return out
}

function apply_frame_closes(
  wireIdx: number,
  wireBottomY: number,
  frames: readonly _FrameLayoutBounds[],
): number | undefined {
  const closing = collect_closing_frames(wireIdx, frames)
  if (closing.length === 0) return undefined
  let y = wireBottomY
  for (let i = 0; i < closing.length; i += 1) {
    y += i === 0 ? FRAME_INNER_BOTTOM_PAD : FRAME_NESTED_BOTTOM_PAD
    closing[i]!.botY = y
  }
  return y
}

function close_frames_at(
  wireIdx: number,
  wireBottomY: number,
  wires: readonly ResolvedWire[],
  frames: readonly _FrameLayoutBounds[],
): number | undefined {
  const closedBotY = apply_frame_closes(wireIdx, wireBottomY, frames)
  if (closedBotY === undefined) return undefined
  return closedBotY + post_close_gap(wireIdx + 1, wires, frames)
}

function build_row_spec(
  wire: ResolvedWire,
  participants: readonly _ParticipantInfo[],
  partIndex: ReadonlyMap<string, number>,
  y: number,
): SequenceWireLayoutSpec | undefined {
  const fromP = participants[partIndex.get(wire.from.nodeId) ?? -1]
  const toP = participants[partIndex.get(wire.to.nodeId) ?? -1]
  if (!fromP || !toP) return undefined
  return {
    wireId: wire.id,
    fromX: fromP.cx,
    toX: toP.cx,
    y,
    isSelf: wire.from.nodeId === wire.to.nodeId,
  }
}

function advance_after_row(
  index: number,
  y: number,
  isSelf: boolean,
  wires: readonly ResolvedWire[],
  frames: readonly _FrameLayoutBounds[],
): number {
  const wireBottomY = y + (isSelf ? SELF_LOOP_H : 0)
  const afterClose = close_frames_at(index, wireBottomY, wires, frames)
  return afterClose ?? y + (isSelf ? SELF_ROW_STEP : MSG_ROW_STEP)
}

function step_message_row(
  wire: ResolvedWire,
  index: number,
  wires: readonly ResolvedWire[],
  participants: readonly _ParticipantInfo[],
  partIndex: ReadonlyMap<string, number>,
  frames: readonly _FrameLayoutBounds[],
  cursorY: number,
  rows: SequenceWireLayoutSpec[],
): number {
  const labeledHoriz = is_labeled_horizontal_wire(wire)
  const y = apply_dividers_at(
    index,
    labeledHoriz,
    frames,
    open_frames_at(index, labeledHoriz, frames, cursorY),
  )
  const row = build_row_spec(wire, participants, partIndex, y)
  if (row) rows.push(row)
  return advance_after_row(index, y, Boolean(row?.isSelf), wires, frames)
}

function assign_message_rows(
  wires: readonly ResolvedWire[],
  participants: readonly _ParticipantInfo[],
  partIndex: ReadonlyMap<string, number>,
  frames: readonly _FrameLayoutBounds[],
  startY: number,
): { rows: SequenceWireLayoutSpec[]; endY: number } {
  const rows: SequenceWireLayoutSpec[] = []
  let cursorY = startY
  for (let i = 0; i < wires.length; i += 1) {
    const wire = wires[i]
    if (wire) {
      cursorY = step_message_row(
        wire,
        i,
        wires,
        participants,
        partIndex,
        frames,
        cursorY,
        rows,
      )
    }
  }
  return { rows, endY: cursorY }
}

function extend_span_x(
  span: { minX: number; maxX: number },
  x: number,
  extraMax = 0,
): void {
  span.minX = Math.min(span.minX, x)
  span.maxX = Math.max(span.maxX, x + extraMax)
}

function lookup_participant(
  nodeId: string,
  participants: readonly _ParticipantInfo[],
  partIndex: ReadonlyMap<string, number>,
): _ParticipantInfo | undefined {
  const idx = partIndex.get(nodeId)
  return idx === undefined ? undefined : participants[idx]
}

function update_span_with_wire(
  w: ResolvedWire,
  participants: readonly _ParticipantInfo[],
  partIndex: ReadonlyMap<string, number>,
  span: { minX: number; maxX: number },
): void {
  const u = lookup_participant(w.from.nodeId, participants, partIndex)
  const v = lookup_participant(w.to.nodeId, participants, partIndex)
  if (u) extend_span_x(span, u.cx, u === v ? SELF_LOOP_W : 0)
  if (v) extend_span_x(span, v.cx)
}

function frame_min_label_width_u(fb: _FrameLayoutBounds): number {
  const tabW = Math.max(
    32,
    estimateTextWidthPx(fb.frame.primary.kind, 9.5, true) + 16,
  )
  const headerW = fb.frame.primary.label
    ? tabW +
      estimateTextWidthPx(`[${fb.frame.primary.label}]`, 10, true) +
      20
    : tabW + 12
  let maxPx = headerW
  for (const divLbl of fb.dividerLabels) {
    if (divLbl) {
      maxPx = Math.max(
        maxPx,
        estimateTextWidthPx(`[${divLbl}]`, 10, true) + 24,
      )
    }
  }
  return maxPx / UNIT
}

function frame_horizontal_span(
  fb: _FrameLayoutBounds,
  wires: readonly ResolvedWire[],
  participants: readonly _ParticipantInfo[],
  partIndex: ReadonlyMap<string, number>,
): { minX: number; maxX: number } {
  const span = { minX: Infinity, maxX: -Infinity }
  for (const w of wires) {
    if (fb.frame.allWireIds.has(w.id)) {
      update_span_with_wire(w, participants, partIndex, span)
    }
  }
  const pad = FRAME_PAD_X + Math.max(0, 2 - fb.frame.depth) * 0.3
  const left = Number.isFinite(span.minX) ? Math.max(0, span.minX - pad) : 0
  const baseRight = Number.isFinite(span.maxX) ? span.maxX + pad : 8
  const minRight = left + Math.max(4, frame_min_label_width_u(fb))
  return { minX: left, maxX: Math.max(baseRight, minRight) }
}

function build_planned_frames(
  frames: readonly _FrameLayoutBounds[],
  wires: readonly ResolvedWire[],
  participants: readonly _ParticipantInfo[],
  partIndex: ReadonlyMap<string, number>,
  node: ResolvedContainerNode,
): SequenceFrameLayoutSpec[] {
  return frames.map((fb) => {
    const { minX, maxX } = frame_horizontal_span(
      fb,
      wires,
      participants,
      partIndex,
    )
    const rect: Rect = {
      x: minX,
      y: fb.topY,
      w: Math.max(4, maxX - minX),
      h: Math.max(2, fb.botY - fb.topY),
    }
    const base: SequenceFrameLayoutSpec = {
      key: `${node.scopedId}.${fb.frame.primary.id}`,
      kind: fb.frame.primary.kind,
      rect,
    }
    return {
      ...base,
      ...optional('label', fb.frame.primary.label),
      ...(fb.dividerYs.length > 0
        ? { dividerYs: fb.dividerYs, dividerLabels: fb.dividerLabels }
        : {}),
      ...optional('color', node.color),
      ...optional('layer', node.layer),
    }
  })
}

function build_lifelines(
  participants: readonly _ParticipantInfo[],
  endY: number,
): SequenceLifelineSpec[] {
  return participants.map((p) => ({
    partId: p.node.scopedId,
    x: p.cx,
    y1: p.bottomY,
    y2: endY,
    ...optional('color', p.node.color),
    ...optional('layer', p.node.layer),
  }))
}

function compute_total_width(
  baseW: number,
  tailExtra: number,
  frames: readonly SequenceFrameLayoutSpec[],
): number {
  let maxW = baseW + tailExtra
  for (const frame of frames) {
    maxW = Math.max(maxW, frame.rect.x + frame.rect.w)
  }
  return maxW
}

/**
 * Measures a `sequence` container: lays out participants horizontally with
 * label-aware spacing, assigns chronological message Y rows, computes
 * lifelines, and builds combined `alt`/`else`/`loop`/`opt` fragment
 * frames.
 */
export function measureSequence(
  node: ResolvedContainerNode,
  ctx: MeasureContext,
): MeasuredNode {
  const measured = node.children.map((child) => ctx.measure(child, false))
  if (measured.length === 0) {
    return { node, w: 0, h: 0, children: [] }
  }
  const partIndex = build_participant_map(node.children)
  const seqWires = filter_sequence_wires(ctx.wires, partIndex)
  const baseGap = node.gap ?? DEFAULT_PARTICIPANT_GAP
  const { gaps, tailExtra } = compute_participant_gaps(
    measured,
    seqWires,
    partIndex,
    baseGap,
  )
  const { participants, headerH, totalW } = place_participants(
    measured,
    gaps,
  )
  const order = index_wire_order(seqWires)
  const combined = group_frames(node.frames, 0)
  const frameBounds: _FrameLayoutBounds[] = []
  flatten_frames(combined, order, frameBounds)
  const { rows, endY } = assign_message_rows(
    seqWires,
    participants,
    partIndex,
    frameBounds,
    headerH + FIRST_MSG_GAP,
  )
  const lifelineEndY = Math.max(headerH + 3, endY + LIFELINE_TAIL)
  const lifelines = build_lifelines(participants, lifelineEndY)
  const frames = build_planned_frames(
    frameBounds,
    seqWires,
    participants,
    partIndex,
    node,
  )
  const children: MeasuredChild[] = participants.map((p) => ({
    node: p.node,
    x: p.x,
    y: p.y,
    measured: p.measured,
  }))
  const w = compute_total_width(totalW, tailExtra, frames)
  const h = node.size ? Math.max(node.size[1], lifelineEndY) : lifelineEndY
  return {
    node,
    w: node.size ? Math.max(node.size[0], w) : w,
    h,
    children,
    meta: { sequence: { lifelines, frames, wireRows: rows } },
  }
}

export { SELF_LOOP_H, SELF_LOOP_W }
