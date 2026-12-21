/**
 * Sequence container semantic analysis: participant scoping, nested
 * `alt`/`else`/`loop`/`opt` frame resolution, and chronological message
 * ordering.
 */

import type {
  ContainerNodeSpec,
  Diagnostic,
  ResolvedNode,
  ResolvedSequenceFrame,
  SequenceFrameSpec,
  WireSpec,
} from '#src/ir/index.ts'

import type { LookupContext } from './endpoints.ts'

export interface ScopedWireEntry {
  readonly wire: WireSpec
  readonly scopeId?: string
  readonly sequenceCtx?: LookupContext
  readonly frameWireIds?: string[]
  readonly isSequence?: boolean
}

function indexParticipant(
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

function collectParticipants(
  children: readonly ResolvedNode[],
  nodeIndex: Map<string, ResolvedNode>,
  shortIdIndex: Map<string, string[]>,
  userNodeIds: string[],
): void {
  for (const child of children) {
    if (child.nodeType === 'shape') {
      indexParticipant(child, nodeIndex, shortIdIndex, userNodeIds)
    } else {
      collectParticipants(
        child.children,
        nodeIndex,
        shortIdIndex,
        userNodeIds,
      )
    }
  }
}

function buildSequenceLookup(
  children: readonly ResolvedNode[],
  diagnostics: Diagnostic[],
): LookupContext {
  const nodeIndex = new Map<string, ResolvedNode>()
  const shortIdIndex = new Map<string, string[]>()
  const userNodeIds: string[] = []
  collectParticipants(children, nodeIndex, shortIdIndex, userNodeIds)
  return { nodeIndex, shortIdIndex, userNodeIds, diagnostics }
}

interface FrameCounter {
  next: number
}

function collectFrameWires(
  wires: readonly WireSpec[] | undefined,
  scopeId: string | undefined,
  sequenceCtx: LookupContext,
  wireIds: string[],
  collected: ScopedWireEntry[],
): void {
  for (const wire of wires ?? []) {
    collected.push({
      wire,
      scopeId,
      sequenceCtx,
      frameWireIds: wireIds,
      isSequence: true,
    })
  }
}

function buildResolvedFrame(
  frame: SequenceFrameSpec,
  scopeId: string | undefined,
  sequenceCtx: LookupContext,
  counter: FrameCounter,
  collected: ScopedWireEntry[],
): ResolvedSequenceFrame {
  counter.next += 1
  const id = `frame-${counter.next}`
  const wireIds: string[] = []
  collectFrameWires(frame.wires, scopeId, sequenceCtx, wireIds, collected)
  const nested = (frame.frames ?? []).map((child) =>
    buildResolvedFrame(child, scopeId, sequenceCtx, counter, collected),
  )
  const base: ResolvedSequenceFrame = {
    id,
    kind: frame.kind,
    wireIds,
    frames: nested,
  }
  return {
    ...base,
    ...(frame.label !== undefined ? { label: frame.label } : {}),
    ...(frame.span !== undefined ? { span: frame.span } : {}),
  }
}

function sortBySourceSpan(entries: ScopedWireEntry[]): ScopedWireEntry[] {
  const allSpanned = entries.every((entry) => entry.wire.span !== undefined)
  if (!allSpanned) return entries
  return [...entries].sort(
    (a, b) => a.wire.span!.start.offset - b.wire.span!.start.offset,
  )
}

function collectTopSequenceWires(
  wires: readonly WireSpec[] | undefined,
  scopeId: string | undefined,
  sequenceCtx: LookupContext,
): ScopedWireEntry[] {
  return (wires ?? []).map((wire) => ({
    wire,
    scopeId,
    sequenceCtx,
    isSequence: true,
  }))
}

/**
 * Resolves a `sequence` container's participant lookup table, nested
 * combined fragments (`alt`/`else`/`loop`/`opt`), and chronologically
 * ordered message wires.
 */
export function collectSequenceContents(
  spec: ContainerNodeSpec,
  children: readonly ResolvedNode[],
  scopeId: string | undefined,
  diagnostics: Diagnostic[],
  outWires: ScopedWireEntry[],
): readonly ResolvedSequenceFrame[] | undefined {
  const sequenceCtx = buildSequenceLookup(children, diagnostics)
  const localWires = collectTopSequenceWires(
    spec.wires,
    scopeId,
    sequenceCtx,
  )
  const counter: FrameCounter = { next: 0 }
  const frames = (spec.frames ?? []).map((frame) =>
    buildResolvedFrame(frame, scopeId, sequenceCtx, counter, localWires),
  )
  outWires.push(...sortBySourceSpan(localWires))
  return frames.length > 0 ? frames : undefined
}
