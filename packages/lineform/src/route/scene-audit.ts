/**
 * Exhaustive scene-wide collision auditor and closed-loop attachment solver
 * covering callout notes, engineering dimensions, sequence
 * combined-fragment frames, and external overflow labels.
 */

import type {
  PlannedDim,
  PlannedMark,
  PlannedNote,
  PlannedPart,
  PlannedSequenceFrame,
  PlannedWire,
  Point,
  Rect,
  ResolvedDim,
  ResolvedNote,
} from '#src/ir'

import {
  isCoordOnlyDim,
  partScreenRect,
  planDims,
  planNotes,
} from './attachments'
import type { AttachmentContext } from './attachments'
import {
  dimLabelRect,
  dimLineBandRect,
  inflateRect,
  plannedNoteRect,
  rectsOverlap,
  segmentIntersectsRect,
  segmentRidesRectBorder,
  sequenceFrameChromeRects,
  wirePillRect,
} from './geom'
import { collectSceneObstacles } from './obstacles'
import type { SceneObstacles } from './obstacles'

const WEIGHT_ANNOTATION_HIT = 50_000
const WEIGHT_SEQUENCE_HIT = 60_000
const MAX_ATTACHMENT_PASSES = 3

/**
 * Per-annotation (`note` or `dim`) collision audit entry.
 */
export interface AnnotationCollisionAudit {
  readonly kind: 'note' | 'dim'
  readonly index: number
  readonly key: string
  readonly hits: number
  readonly severity: number
}

/**
 * Per-sequence-wire collision audit entry (wire or pill vs frame header,
 * branch divider, participant box, or sibling sequence pill).
 */
export interface SequenceCollisionAudit {
  readonly wireIndex: number
  readonly wireId: string
  readonly frameHits: number
  readonly partHits: number
  readonly pillHits: number
  readonly severity: number
}

/**
 * Optional scene layers audited alongside orthogonal wires in
 * {@link auditSceneCollisions}.
 */
export interface SceneAuditExtras {
  readonly dims?: readonly PlannedDim[]
  readonly notes?: readonly PlannedNote[]
  readonly frames?: readonly PlannedSequenceFrame[]
  readonly marks?: readonly PlannedMark[]
  readonly origin?: Point
  readonly isSequence?: boolean
  readonly iso?: boolean
  readonly portLabels?: boolean
}

function count_rect_hits(
  box: Rect,
  rects: readonly Rect[],
  eps = -1,
): number {
  let hits = 0
  for (const r of rects) {
    if (rectsOverlap(box, r, eps)) hits += 1
  }
  return hits
}

function count_seg_hits(
  a: Point,
  b: Point,
  rects: readonly Rect[],
  eps = 0.5,
): number {
  let hits = 0
  for (const r of rects) {
    if (segmentIntersectsRect(a, b, r, eps)) hits += 1
  }
  return hits
}

function count_box_vs_segments(
  box: Rect,
  segments: readonly (readonly [Point, Point])[],
): number {
  const padded = inflateRect(box, 1)
  let hits = 0
  for (const [a, b] of segments) {
    if (segmentIntersectsRect(a, b, padded, 0.1)) hits += 1
  }
  return hits
}

function collect_other_note_rects(
  notes: readonly PlannedNote[],
  skipIdx: number,
): Rect[] {
  const out: Rect[] = []
  for (let i = 0; i < notes.length; i += 1) {
    const n = notes[i]
    if (i !== skipIdx && n) out.push(plannedNoteRect(n))
  }
  return out
}

function non_target_part_rects(
  parts: readonly PlannedPart[],
  targetId: string | undefined,
  origin: Point,
): Rect[] {
  const out: Rect[] = []
  for (const p of parts) {
    if (p.scopedId !== targetId) out.push(partScreenRect(p, origin))
  }
  return out
}

function audit_single_note(
  note: PlannedNote,
  index: number,
  notes: readonly PlannedNote[],
  parts: readonly PlannedPart[],
  obs: SceneObstacles,
  origin: Point,
): AnnotationCollisionAudit | undefined {
  const box = plannedNoteRect(note)
  const otherNotes = collect_other_note_rects(notes, index)
  const boxTargets: Rect[] = [
    ...obs.partRects,
    ...obs.chromeRects,
    ...obs.portLabels,
    ...obs.groupBorderBands,
    ...obs.wirePills,
    ...obs.frameChrome,
    ...obs.dimLineBands,
    ...obs.dimLabels,
    ...obs.externalLabels,
    ...otherNotes,
  ]
  const leaderTargets: Rect[] = [
    ...non_target_part_rects(parts, note.part, origin),
    ...obs.chromeRects,
    ...obs.wirePills,
    ...obs.frameChrome,
    ...obs.dimLabels,
    ...obs.externalLabels,
    ...otherNotes,
  ]
  const hits =
    count_rect_hits(box, boxTargets, -1) +
    count_box_vs_segments(box, obs.dimExtensions) +
    count_seg_hits(note.target, note.anchor, leaderTargets, 0.5)
  if (hits === 0) return undefined
  return {
    kind: 'note',
    index,
    key: note.key,
    hits,
    severity: hits * WEIGHT_ANNOTATION_HIT,
  }
}

function collect_other_dim_rects(
  dims: readonly PlannedDim[],
  skipIdx: number,
): Rect[] {
  const out: Rect[] = []
  for (let i = 0; i < dims.length; i += 1) {
    const d = dims[i]
    if (i === skipIdx || !d) continue
    out.push(dimLineBandRect(d))
    const lbl = dimLabelRect(d)
    if (lbl) out.push(lbl)
  }
  return out
}

function count_dim_ext_hits(
  dim: PlannedDim,
  targets: readonly Rect[],
): number {
  let hits = 0
  for (const [a, b] of dim.extensions) {
    hits += count_seg_hits(a, b, targets, 1)
  }
  return hits
}

function audit_single_dim(
  dim: PlannedDim,
  index: number,
  dims: readonly PlannedDim[],
  obs: SceneObstacles,
): AnnotationCollisionAudit | undefined {
  const otherDims = collect_other_dim_rects(dims, index)
  const label = dimLabelRect(dim)
  const labelTargets: Rect[] = [
    ...obs.partRects,
    ...obs.chromeRects,
    ...obs.portLabels,
    ...obs.wirePills,
    ...obs.noteRects,
    ...obs.externalLabels,
    ...otherDims,
  ]
  const lineTargets: Rect[] = [...obs.partRects, ...obs.noteRects]
  const hits =
    (label ? count_rect_hits(label, labelTargets, -1) : 0) +
    count_seg_hits(dim.line[0], dim.line[1], lineTargets, 0.5) +
    count_dim_ext_hits(dim, obs.noteRects)
  if (hits === 0) return undefined
  return {
    kind: 'dim',
    index,
    key: dim.key,
    hits,
    severity: hits * WEIGHT_ANNOTATION_HIT,
  }
}

function audit_all_notes(
  notes: readonly PlannedNote[],
  parts: readonly PlannedPart[],
  obs: SceneObstacles,
  origin: Point,
  out: AnnotationCollisionAudit[],
): void {
  for (let i = 0; i < notes.length; i += 1) {
    const item = notes[i]
    if (!item) continue
    const audit = audit_single_note(item, i, notes, parts, obs, origin)
    if (audit) out.push(audit)
  }
}

function audit_all_dims(
  dims: readonly PlannedDim[],
  obs: SceneObstacles,
  out: AnnotationCollisionAudit[],
): void {
  for (let i = 0; i < dims.length; i += 1) {
    const item = dims[i]
    if (!item) continue
    const audit = audit_single_dim(item, i, dims, obs)
    if (audit) out.push(audit)
  }
}

function build_audit_obstacles(
  parts: readonly PlannedPart[],
  groups: readonly PlannedPart[],
  wires: readonly PlannedWire[],
  dims: readonly PlannedDim[],
  notes: readonly PlannedNote[],
  extras: SceneAuditExtras,
  origin: Point,
): SceneObstacles {
  return collectSceneObstacles({
    parts,
    groups,
    wires,
    dims,
    notes,
    ...(extras.frames ? { frames: extras.frames } : {}),
    ...(extras.marks ? { marks: extras.marks } : {}),
    ...(extras.portLabels !== undefined
      ? { portLabels: extras.portLabels }
      : {}),
    origin,
  })
}

function has_annotations(extras: SceneAuditExtras): boolean {
  return Boolean(extras.dims?.length ?? extras.notes?.length)
}

/**
 * Audits all callout notes and engineering dimensions against the unified
 * scene obstacle map.
 */
export function auditAnnotations(
  parts: readonly PlannedPart[],
  groups: readonly PlannedPart[],
  wires: readonly PlannedWire[],
  extras: SceneAuditExtras,
): AnnotationCollisionAudit[] {
  if (!has_annotations(extras)) return []
  const dims = extras.dims ?? []
  const notes = extras.notes ?? []
  const origin: Point = extras.origin ?? [0, 0]
  const obs = build_audit_obstacles(
    parts,
    groups,
    wires,
    dims,
    notes,
    extras,
    origin,
  )
  const out: AnnotationCollisionAudit[] = []
  audit_all_notes(notes, parts, obs, origin, out)
  audit_all_dims(dims, obs, out)
  return out
}

function push_seq_pill_if_labeled(
  wire: PlannedWire | undefined,
  out: Rect[],
): void {
  if (wire?.label && wire.labelAt) {
    out.push(wirePillRect(wire.labelAt, wire.label))
  }
}

function collect_other_seq_pills(
  wires: readonly PlannedWire[],
  skipIdx: number,
): Rect[] {
  const out: Rect[] = []
  for (let i = 0; i < wires.length; i += 1) {
    if (i !== skipIdx) push_seq_pill_if_labeled(wires[i], out)
  }
  return out
}

function count_wire_segments_vs_rects(
  points: readonly Point[],
  rects: readonly Rect[],
): number {
  let hits = 0
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (a && b) hits += count_seg_hits(a, b, rects, 0.5)
  }
  return hits
}

function seq_wire_pill(wire: PlannedWire): Rect | undefined {
  if (!wire.label || !wire.labelAt) return undefined
  return wirePillRect(wire.labelAt, wire.label)
}

function count_pill_hits(
  pill: Rect | undefined,
  rects: readonly Rect[],
): number {
  return pill ? count_rect_hits(pill, rects, -1) : 0
}

const SEQ_FRAME_BORDER_CLEARANCE = 8

function count_seg_rides_frames(
  a: Point,
  b: Point,
  frames: readonly PlannedSequenceFrame[],
): number {
  let hits = 0
  for (const f of frames) {
    if (segmentRidesRectBorder(a, b, f.rect, SEQ_FRAME_BORDER_CLEARANCE)) {
      hits += 1
    }
  }
  return hits
}

function count_wire_rides_frames(
  points: readonly Point[],
  frames: readonly PlannedSequenceFrame[],
): number {
  let hits = 0
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    if (a && b) hits += count_seg_rides_frames(a, b, frames)
  }
  return hits
}

function frame_horiz_border_bands(frame: PlannedSequenceFrame): Rect[] {
  const { x, y, w, h } = frame.rect
  return [
    { x, y: y - 4, w, h: 8 },
    { x, y: y + h - 4, w, h: 8 },
  ]
}

function audit_single_seq_wire(
  wire: PlannedWire,
  index: number,
  wires: readonly PlannedWire[],
  frames: readonly PlannedSequenceFrame[],
  frameChrome: readonly Rect[],
  frameBorderBands: readonly Rect[],
  partRects: readonly Rect[],
): SequenceCollisionAudit | undefined {
  const pill = seq_wire_pill(wire)
  const frameHits =
    count_wire_segments_vs_rects(wire.points, frameChrome) +
    count_wire_rides_frames(wire.points, frames) +
    count_pill_hits(pill, frameChrome) +
    count_pill_hits(pill, frameBorderBands)
  const partHits =
    count_wire_segments_vs_rects(wire.points, partRects) +
    count_pill_hits(pill, partRects)
  const pillHits = count_pill_hits(
    pill,
    collect_other_seq_pills(wires, index),
  )
  const total = frameHits + partHits + pillHits
  if (total === 0) return undefined
  return {
    wireIndex: index,
    wireId: wire.id,
    frameHits,
    partHits,
    pillHits,
    severity: total * WEIGHT_SEQUENCE_HIT,
  }
}

function push_seq_audit(
  wire: PlannedWire | undefined,
  index: number,
  wires: readonly PlannedWire[],
  frames: readonly PlannedSequenceFrame[],
  frameChrome: readonly Rect[],
  frameBorderBands: readonly Rect[],
  partRects: readonly Rect[],
  out: SequenceCollisionAudit[],
): void {
  if (!wire) return
  const audit = audit_single_seq_wire(
    wire,
    index,
    wires,
    frames,
    frameChrome,
    frameBorderBands,
    partRects,
  )
  if (audit) out.push(audit)
}

/**
 * Audits sequence diagram wires and message pills against combined fragment
 * frame chrome (`alt`/`else`/`loop`/`opt` tabs, conditions, and dividers),
 * outer frame borders (`< 8px` collinearity and pill border overlap),
 * participant boxes, and sibling message pills.
 */
export function auditSequenceCollisions(
  wires: readonly PlannedWire[],
  parts: readonly PlannedPart[],
  frames: readonly PlannedSequenceFrame[] | undefined,
): SequenceCollisionAudit[] {
  if (!frames?.length) return []
  const frameChrome = frames.flatMap(sequenceFrameChromeRects)
  const frameBorderBands = frames.flatMap(frame_horiz_border_bands)
  const partRects = parts.map((p) => p.rect)
  const out: SequenceCollisionAudit[] = []
  for (let i = 0; i < wires.length; i += 1) {
    push_seq_audit(
      wires[i],
      i,
      wires,
      frames,
      frameChrome,
      frameBorderBands,
      partRects,
      out,
    )
  }
  return out
}

/**
 * Inputs for {@link solveSceneAttachments}.
 */
export interface SolveAttachmentsInput {
  readonly resolvedDims: readonly ResolvedDim[]
  readonly resolvedNotes: readonly ResolvedNote[]
  readonly parts: readonly PlannedPart[]
  readonly groups: readonly PlannedPart[]
  readonly wires: readonly PlannedWire[]
  readonly frames?: readonly PlannedSequenceFrame[]
  readonly marks: readonly PlannedMark[]
  readonly partMap: ReadonlyMap<string, PlannedPart>
  readonly origin: Point
  readonly portLabels?: boolean
}

function build_attach_ctx(
  input: SolveAttachmentsInput,
  dims: readonly PlannedDim[],
  notes: readonly PlannedNote[],
): AttachmentContext {
  const scene = collectSceneObstacles({
    parts: input.parts,
    groups: input.groups,
    wires: input.wires,
    dims,
    notes,
    ...(input.frames ? { frames: input.frames } : {}),
    marks: input.marks,
    ...(input.portLabels !== undefined
      ? { portLabels: input.portLabels }
      : {}),
    origin: input.origin,
  })
  return {
    partMap: input.partMap,
    obstacles: scene.partRects,
    groups: scene.groupRects,
    scene,
    origin: input.origin,
  }
}

function plan_fixed_dims(input: SolveAttachmentsInput): PlannedDim[] {
  const fixed = input.resolvedDims.filter(isCoordOnlyDim)
  if (fixed.length === 0) return []
  return planDims(fixed, build_attach_ctx(input, [], []))
}

function annotation_severity(
  items: readonly AnnotationCollisionAudit[],
): number {
  let total = 0
  for (const item of items) total += item.severity
  return total
}

function run_attachment_pass(
  input: SolveAttachmentsInput,
  seedDims: readonly PlannedDim[],
): { readonly notes: PlannedNote[]; readonly dims: PlannedDim[] } {
  const noteCtx = build_attach_ctx(input, seedDims, [])
  const notes = planNotes(input.resolvedNotes, noteCtx)
  const dimCtx = build_attach_ctx(input, [], notes)
  const dims = planDims(input.resolvedDims, dimCtx)
  return { notes, dims }
}

function evaluate_attachment_severity(
  input: SolveAttachmentsInput,
  pair: { readonly dims: PlannedDim[]; readonly notes: PlannedNote[] },
): number {
  return annotation_severity(
    auditAnnotations(input.parts, input.groups, input.wires, {
      dims: pair.dims,
      notes: pair.notes,
      ...(input.frames ? { frames: input.frames } : {}),
      marks: input.marks,
      origin: input.origin,
    }),
  )
}

function refine_attachments(
  input: SolveAttachmentsInput,
  initial: { readonly dims: PlannedDim[]; readonly notes: PlannedNote[] },
): { readonly dims: PlannedDim[]; readonly notes: PlannedNote[] } {
  let best = initial
  let bestSev = evaluate_attachment_severity(input, best)
  for (
    let pass = 1;
    pass < MAX_ATTACHMENT_PASSES && bestSev > 0;
    pass += 1
  ) {
    const candidate = run_attachment_pass(input, best.dims)
    const sev = evaluate_attachment_severity(input, candidate)
    if (sev >= bestSev) break
    best = candidate
    bestSev = sev
  }
  return best
}

/**
 * Runs the unified closed-loop multi-pass attachment solver:
 *
 * 1. Places callout notes sequentially against parts, chrome, group borders,
 *    wires, pills, frames, external labels, and fixed dimensions.
 * 2. Places engineering dimensions sequentially clearing parts, groups,
 *    chrome, wire pills, external labels, and placed callout notes.
 * 3. Audits the combined result and, if any note/dim collision remains (e.g. a
 *    fixed-coordinate dim or dim extension crossing a note), re-solves
 *    monotonically up to 3 passes.
 */
export function solveSceneAttachments(input: SolveAttachmentsInput): {
  readonly dims: PlannedDim[]
  readonly notes: PlannedNote[]
} {
  if (input.resolvedDims.length === 0 && input.resolvedNotes.length === 0) {
    return { dims: [], notes: [] }
  }
  const seed = run_attachment_pass(input, plan_fixed_dims(input))
  return refine_attachments(input, seed)
}
