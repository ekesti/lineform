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
  ResolvedSequenceFrame,
  ResolvedWire,
} from '#src/ir/index.ts'
import { UNIT, optional } from '#src/route/index.ts'

import type {
  MeasureContext,
  MeasuredChild,
  MeasuredNode,
  SequenceFrameLayoutSpec,
  SequenceLifelineSpec,
  SequenceWireLayoutSpec,
} from './types.ts'
import { wirePillWidthPx } from './wire-gap.ts'

const DEFAULT_PARTICIPANT_GAP = 3
const FIRST_MSG_GAP = 1.5
const MSG_ROW_STEP = 2.1
const SELF_LOOP_H = 1.4
const SELF_ROW_STEP = 2.8
const SELF_LOOP_W = 1.8
const FRAME_HEADER_H = 1.5
const FRAME_DIVIDER_H = 1.4
const FRAME_BOTTOM_PAD = 0.75
const FRAME_PAD_X = 1.2
const LIFELINE_TAIL = 1

interface ParticipantInfo {
  readonly index: number
  readonly node: ResolvedNode
  readonly measured: MeasuredNode
  readonly x: number
  readonly y: number
  readonly cx: number
  readonly bottomY: number
}

interface FrameBranch {
  readonly frame: ResolvedSequenceFrame
  readonly label?: string
  readonly allWireIds: ReadonlySet<string>
  readonly nested: readonly CombinedFrame[]
}

interface CombinedFrame {
  readonly primary: ResolvedSequenceFrame
  readonly branches: readonly FrameBranch[]
  readonly allWireIds: ReadonlySet<string>
  readonly depth: number
}

function buildParticipantMap(
  children: readonly ResolvedNode[],
): Map<string, number> {
  const map = new Map<string, number>()
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i]
    if (child) map.set(child.scopedId, i)
  }
  return map
}

function filterSequenceWires(
  wires: readonly ResolvedWire[],
  partIndex: ReadonlyMap<string, number>,
): ResolvedWire[] {
  return wires.filter(
    (w) => partIndex.has(w.from.nodeId) && partIndex.has(w.to.nodeId),
  )
}

function pairHalfWidth(
  measured: readonly MeasuredNode[],
  fromIdx: number,
  toIdx: number,
): number {
  const left = measured[Math.min(fromIdx, toIdx)]?.w ?? 4
  const right = measured[Math.max(fromIdx, toIdx)]?.w ?? 4
  return (left + right) / 2
}

function wireRequiredGap(
  wire: ResolvedWire,
  fromIdx: number,
  toIdx: number,
  measured: readonly MeasuredNode[],
): number {
  const pillU = wire.label ? (wirePillWidthPx(wire.label) + 32) / UNIT : 2.5
  if (fromIdx === toIdx) {
    return SELF_LOOP_W + (wire.label ? pillU * 0.75 : 1)
  }
  return Math.max(0, pillU - pairHalfWidth(measured, fromIdx, toIdx))
}

function bumpGapAt(
  gaps: number[],
  slot: number,
  req: number,
  baseGap: number,
): void {
  gaps[slot] = Math.max(gaps[slot] ?? baseGap, req)
}

function recordWireGapSlot(
  u: number,
  v: number,
  req: number,
  baseGap: number,
  gaps: number[],
): number {
  if (u === v) {
    if (u >= gaps.length) return req
    bumpGapAt(gaps, u, req, baseGap)
    return 0
  }
  if (Math.abs(u - v) === 1) bumpGapAt(gaps, Math.min(u, v), req, baseGap)
  return 0
}

function computeParticipantGaps(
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
    const req = wireRequiredGap(wire, u, v, measured)
    tailExtra = Math.max(
      tailExtra,
      recordWireGapSlot(u, v, req, baseGap, gaps),
    )
  }
  return { gaps, tailExtra }
}

function placeParticipants(
  measured: readonly MeasuredNode[],
  gaps: readonly number[],
): { participants: ParticipantInfo[]; headerH: number; totalW: number } {
  let headerH = 0
  for (const m of measured) headerH = Math.max(headerH, m.h)
  const participants: ParticipantInfo[] = []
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

function collectFrameWireIds(
  frame: ResolvedSequenceFrame,
  out: Set<string>,
): void {
  for (const id of frame.wireIds) out.add(id)
  for (const child of frame.frames) collectFrameWireIds(child, out)
}

function buildFrameBranch(
  frame: ResolvedSequenceFrame,
  depth: number,
): FrameBranch {
  const allWireIds = new Set<string>()
  collectFrameWireIds(frame, allWireIds)
  return {
    frame,
    ...optional('label', frame.label),
    allWireIds,
    nested: groupFrames(frame.frames, depth + 1),
  }
}

function mergeWireSets(branches: readonly FrameBranch[]): Set<string> {
  const out = new Set<string>()
  for (const br of branches) {
    for (const id of br.allWireIds) out.add(id)
  }
  return out
}

function appendGroupedFrame(
  result: CombinedFrame[],
  frame: ResolvedSequenceFrame,
  depth: number,
): void {
  const branch = buildFrameBranch(frame, depth)
  const prev = result.at(-1)
  if (frame.kind === 'else' && prev?.primary.kind === 'alt') {
    const branches = [...prev.branches, branch]
    result[result.length - 1] = {
      ...prev,
      branches,
      allWireIds: mergeWireSets(branches),
    }
    return
  }
  result.push({
    primary: frame,
    branches: [branch],
    allWireIds: branch.allWireIds,
    depth,
  })
}

function groupFrames(
  frames: readonly ResolvedSequenceFrame[] | undefined,
  depth: number,
): CombinedFrame[] {
  const result: CombinedFrame[] = []
  for (const frame of frames ?? []) {
    appendGroupedFrame(result, frame, depth)
  }
  return result
}

function indexWireOrder(
  wires: readonly ResolvedWire[],
): Map<string, number> {
  const map = new Map<string, number>()
  for (let i = 0; i < wires.length; i += 1) {
    const w = wires[i]
    if (w) map.set(w.id, i)
  }
  return map
}

function wireRangeForSet(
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

interface FrameLayoutBounds {
  readonly frame: CombinedFrame
  readonly firstWire: number
  readonly lastWire: number
  readonly dividerWireIndices: readonly number[]
  readonly dividerLabels: readonly string[]
  topY: number
  botY: number
  dividerYs: number[]
}

function collectBranchDividers(
  branches: readonly FrameBranch[],
  order: ReadonlyMap<string, number>,
): { indices: number[]; labels: string[] } {
  const indices: number[] = []
  const labels: string[] = []
  for (let i = 1; i < branches.length; i += 1) {
    const br = branches[i]
    if (!br) continue
    const range = wireRangeForSet(br.allWireIds, order)
    if (range) {
      indices.push(range.first)
      labels.push(br.label ?? '')
    }
  }
  return { indices, labels }
}

function flattenFrames(
  combined: readonly CombinedFrame[],
  order: ReadonlyMap<string, number>,
  out: FrameLayoutBounds[],
): void {
  for (const item of combined) {
    const range = wireRangeForSet(item.allWireIds, order)
    if (range) {
      const divs = collectBranchDividers(item.branches, order)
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
      flattenFrames(br.nested, order, out)
    }
  }
}

function openFramesAt(
  wireIdx: number,
  frames: readonly FrameLayoutBounds[],
  cursorY: number,
): number {
  let y = cursorY
  for (const fb of frames) {
    if (fb.firstWire === wireIdx) {
      fb.topY = y
      y += FRAME_HEADER_H
    }
  }
  return y
}

function applyDividersAt(
  wireIdx: number,
  frames: readonly FrameLayoutBounds[],
  cursorY: number,
): number {
  let y = cursorY
  for (const fb of frames) {
    for (const divIdx of fb.dividerWireIndices) {
      if (divIdx === wireIdx) {
        fb.dividerYs.push(y)
        y += FRAME_DIVIDER_H
      }
    }
  }
  return y
}

function closeFramesAt(
  wireIdx: number,
  frames: readonly FrameLayoutBounds[],
  cursorY: number,
): number {
  let y = cursorY
  for (let i = frames.length - 1; i >= 0; i -= 1) {
    const fb = frames[i]
    if (fb?.lastWire === wireIdx) {
      y += FRAME_BOTTOM_PAD
      fb.botY = y
    }
  }
  return y
}

function buildRowSpec(
  wire: ResolvedWire,
  participants: readonly ParticipantInfo[],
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

function stepMessageRow(
  wire: ResolvedWire,
  index: number,
  participants: readonly ParticipantInfo[],
  partIndex: ReadonlyMap<string, number>,
  frames: readonly FrameLayoutBounds[],
  cursorY: number,
  rows: SequenceWireLayoutSpec[],
): number {
  const y = applyDividersAt(
    index,
    frames,
    openFramesAt(index, frames, cursorY),
  )
  const row = buildRowSpec(wire, participants, partIndex, y)
  if (row) rows.push(row)
  const nextY = y + (row?.isSelf ? SELF_ROW_STEP : MSG_ROW_STEP)
  return closeFramesAt(index, frames, nextY)
}

function assignMessageRows(
  wires: readonly ResolvedWire[],
  participants: readonly ParticipantInfo[],
  partIndex: ReadonlyMap<string, number>,
  frames: readonly FrameLayoutBounds[],
  startY: number,
): { rows: SequenceWireLayoutSpec[]; endY: number } {
  const rows: SequenceWireLayoutSpec[] = []
  let cursorY = startY
  for (let i = 0; i < wires.length; i += 1) {
    const wire = wires[i]
    if (wire) {
      cursorY = stepMessageRow(
        wire,
        i,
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

function extendSpanX(
  span: { minX: number; maxX: number },
  x: number,
  extraMax = 0,
): void {
  span.minX = Math.min(span.minX, x)
  span.maxX = Math.max(span.maxX, x + extraMax)
}

function lookupParticipant(
  nodeId: string,
  participants: readonly ParticipantInfo[],
  partIndex: ReadonlyMap<string, number>,
): ParticipantInfo | undefined {
  const idx = partIndex.get(nodeId)
  return idx === undefined ? undefined : participants[idx]
}

function updateSpanWithWire(
  w: ResolvedWire,
  participants: readonly ParticipantInfo[],
  partIndex: ReadonlyMap<string, number>,
  span: { minX: number; maxX: number },
): void {
  const u = lookupParticipant(w.from.nodeId, participants, partIndex)
  const v = lookupParticipant(w.to.nodeId, participants, partIndex)
  if (u) extendSpanX(span, u.cx, u === v ? SELF_LOOP_W : 0)
  if (v) extendSpanX(span, v.cx)
}

function frameHorizontalSpan(
  fb: FrameLayoutBounds,
  wires: readonly ResolvedWire[],
  participants: readonly ParticipantInfo[],
  partIndex: ReadonlyMap<string, number>,
): { minX: number; maxX: number } {
  const span = { minX: Infinity, maxX: -Infinity }
  for (const w of wires) {
    if (fb.frame.allWireIds.has(w.id)) {
      updateSpanWithWire(w, participants, partIndex, span)
    }
  }
  const pad = FRAME_PAD_X + Math.max(0, 2 - fb.frame.depth) * 0.3
  const left = Number.isFinite(span.minX) ? Math.max(0, span.minX - pad) : 0
  const right = Number.isFinite(span.maxX) ? span.maxX + pad : 8
  return { minX: left, maxX: right }
}

function buildPlannedFrames(
  frames: readonly FrameLayoutBounds[],
  wires: readonly ResolvedWire[],
  participants: readonly ParticipantInfo[],
  partIndex: ReadonlyMap<string, number>,
  node: ResolvedContainerNode,
): SequenceFrameLayoutSpec[] {
  return frames.map((fb) => {
    const { minX, maxX } = frameHorizontalSpan(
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

function buildLifelines(
  participants: readonly ParticipantInfo[],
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

function computeTotalWidth(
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
  const partIndex = buildParticipantMap(node.children)
  const seqWires = filterSequenceWires(ctx.wires, partIndex)
  const baseGap = node.gap ?? DEFAULT_PARTICIPANT_GAP
  const { gaps, tailExtra } = computeParticipantGaps(
    measured,
    seqWires,
    partIndex,
    baseGap,
  )
  const { participants, headerH, totalW } = placeParticipants(
    measured,
    gaps,
  )
  const order = indexWireOrder(seqWires)
  const combined = groupFrames(node.frames, 0)
  const frameBounds: FrameLayoutBounds[] = []
  flattenFrames(combined, order, frameBounds)
  const { rows, endY } = assignMessageRows(
    seqWires,
    participants,
    partIndex,
    frameBounds,
    headerH + FIRST_MSG_GAP,
  )
  const lifelineEndY = Math.max(headerH + 3, endY + LIFELINE_TAIL)
  const lifelines = buildLifelines(participants, lifelineEndY)
  const frames = buildPlannedFrames(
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
  const w = computeTotalWidth(totalW, tailExtra, frames)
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
