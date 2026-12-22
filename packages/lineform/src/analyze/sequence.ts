/**
 * Sequence container semantic analysis: participant scoping, ordered
 * `SequenceItemSpec` traversal, and structured multi-branch `alt ... else
 * ...` / `loop` / `opt` frame resolution without relying on byte-offset
 * sorting.
 */

import type {
  ContainerNodeSpec,
  Diagnostic,
  NoteSpec,
  ResolvedNode,
  ResolvedSequenceBranch,
  ResolvedSequenceFrame,
  SequenceBranchSpec,
  SequenceFrameSpec,
  SequenceItemSpec,
  WireSpec,
} from '#src/ir'

import type { LookupContext } from './endpoints'

export interface ScopedWireEntry {
  readonly wire: WireSpec
  readonly scopeId?: string
  readonly sequenceCtx?: LookupContext
  readonly frameWireIds?: string[]
  readonly isSequence?: boolean
}

export interface ScopedNoteEntry {
  readonly note: NoteSpec
  readonly scopeId?: string
  readonly sequenceCtx?: LookupContext
  readonly frameNoteIds?: string[]
}

function index_participant(
  node: ResolvedNode,
  nodeIndex: Map<string, ResolvedNode>,
  shortIdIndex: Map<string, string[]>,
  userNodeIds: string[],
): void {
  nodeIndex.set(node.scopedId, node)
  if (node.shortId === undefined) return
  userNodeIds.push(node.scopedId)
  const list = shortIdIndex.get(node.shortId) ?? []
  list.push(node.scopedId)
  shortIdIndex.set(node.shortId, list)
  if (list.length === 1 && node.shortId !== node.scopedId) {
    userNodeIds.push(node.shortId)
  }
}

function collect_participants(
  children: readonly ResolvedNode[],
  nodeIndex: Map<string, ResolvedNode>,
  shortIdIndex: Map<string, string[]>,
  userNodeIds: string[],
): void {
  for (const child of children) {
    if (child.nodeType === 'shape') {
      index_participant(child, nodeIndex, shortIdIndex, userNodeIds)
    } else {
      collect_participants(
        child.children,
        nodeIndex,
        shortIdIndex,
        userNodeIds,
      )
    }
  }
}

function build_sequence_lookup(
  children: readonly ResolvedNode[],
  diagnostics: Diagnostic[],
): LookupContext {
  const nodeIndex = new Map<string, ResolvedNode>()
  const shortIdIndex = new Map<string, string[]>()
  const userNodeIds: string[] = []
  collect_participants(children, nodeIndex, shortIdIndex, userNodeIds)
  return { nodeIndex, shortIdIndex, userNodeIds, diagnostics }
}

interface _SeqCollector {
  readonly scopeId?: string
  readonly sequenceCtx: LookupContext
  readonly outWires: ScopedWireEntry[]
  readonly outNotes: ScopedNoteEntry[]
  nextFrame: number
}

interface _ItemBucket {
  readonly wireIds: string[]
  readonly noteIds: string[]
  readonly frames: ResolvedSequenceFrame[]
}

function collect_sequence_item(
  item: SequenceItemSpec,
  bucket: _ItemBucket,
  collector: _SeqCollector,
): void {
  if (item.itemType === 'wire') {
    collector.outWires.push({
      wire: item.wire,
      scopeId: collector.scopeId,
      sequenceCtx: collector.sequenceCtx,
      frameWireIds: bucket.wireIds,
      isSequence: true,
    })
    return
  }
  if (item.itemType === 'note') {
    collector.outNotes.push({
      note: item.note,
      scopeId: collector.scopeId,
      sequenceCtx: collector.sequenceCtx,
      frameNoteIds: bucket.noteIds,
    })
    return
  }
  bucket.frames.push(build_resolved_frame(item.frame, collector))
}

function collect_items_into_bucket(
  items: readonly SequenceItemSpec[] | undefined,
  collector: _SeqCollector,
): _ItemBucket {
  const bucket: _ItemBucket = { wireIds: [], noteIds: [], frames: [] }
  for (const item of items ?? []) {
    collect_sequence_item(item, bucket, collector)
  }
  return bucket
}

function build_resolved_branch(
  branch: SequenceBranchSpec,
  collector: _SeqCollector,
): ResolvedSequenceBranch {
  const bucket = collect_items_into_bucket(branch.items, collector)
  return {
    ...(branch.label !== undefined ? { label: branch.label } : {}),
    wireIds: bucket.wireIds,
    ...(bucket.noteIds.length > 0 ? { noteIds: bucket.noteIds } : {}),
    frames: bucket.frames,
    ...(branch.span !== undefined ? { span: branch.span } : {}),
  }
}

function build_branched_frame(
  id: string,
  frame: SequenceFrameSpec,
  branches: readonly SequenceBranchSpec[],
  collector: _SeqCollector,
): ResolvedSequenceFrame {
  const resolvedBranches = branches.map((br) =>
    build_resolved_branch(br, collector),
  )
  const label = frame.label ?? resolvedBranches[0]?.label
  return {
    id,
    kind: frame.kind,
    ...(label !== undefined ? { label } : {}),
    wireIds: [],
    frames: [],
    branches: resolvedBranches,
    ...(frame.span !== undefined ? { span: frame.span } : {}),
  }
}

function build_single_body_frame(
  id: string,
  frame: SequenceFrameSpec,
  collector: _SeqCollector,
): ResolvedSequenceFrame {
  const bucket = collect_items_into_bucket(frame.items, collector)
  return {
    id,
    kind: frame.kind,
    ...(frame.label !== undefined ? { label: frame.label } : {}),
    wireIds: bucket.wireIds,
    ...(bucket.noteIds.length > 0 ? { noteIds: bucket.noteIds } : {}),
    frames: bucket.frames,
    ...(frame.span !== undefined ? { span: frame.span } : {}),
  }
}

function build_resolved_frame(
  frame: SequenceFrameSpec,
  collector: _SeqCollector,
): ResolvedSequenceFrame {
  collector.nextFrame += 1
  const id = `frame-${collector.nextFrame}`
  if (frame.branches?.length) {
    return build_branched_frame(id, frame, frame.branches, collector)
  }
  return build_single_body_frame(id, frame, collector)
}

function collect_plain_sequence_wires(
  wires: readonly WireSpec[] | undefined,
  collector: _SeqCollector,
): void {
  for (const wire of wires ?? []) {
    collector.outWires.push({
      wire,
      scopeId: collector.scopeId,
      sequenceCtx: collector.sequenceCtx,
      isSequence: true,
    })
  }
}

/**
 * Resolves a `sequence` container's participant lookup table, ordered
 * chronological message wires & notes, and nested multi-branch combined
 * fragments (`alt`/`else`, `loop`, `opt`).
 */
export function collectSequenceContents(
  spec: ContainerNodeSpec,
  children: readonly ResolvedNode[],
  scopeId: string | undefined,
  diagnostics: Diagnostic[],
  outWires: ScopedWireEntry[],
  outNotes: ScopedNoteEntry[],
): readonly ResolvedSequenceFrame[] | undefined {
  const sequenceCtx = build_sequence_lookup(children, diagnostics)
  const collector: _SeqCollector = {
    scopeId,
    sequenceCtx,
    outWires,
    outNotes,
    nextFrame: 0,
  }
  collect_plain_sequence_wires(spec.wires, collector)
  const rootBucket = collect_items_into_bucket(spec.items, collector)
  return rootBucket.frames.length > 0 ? rootBucket.frames : undefined
}
