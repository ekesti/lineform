/**
 * Relative-anchor target resolution (`BP2007`) and 3-color DFS cycle
 * detection (`BP2006`).
 */

import type { RelativeAnchor, ResolvedNode, Span } from '#src/ir/index.ts'

import { resolveNodeRef } from './endpoints.ts'
import type { LookupContext } from './endpoints.ts'
import { getSubSpan } from './spans.ts'

export interface AnchorRecord {
  readonly node: ResolvedNode
  readonly specObj: object
  readonly scopeId?: string
  readonly anchor: RelativeAnchor
}

interface AnchorDeps {
  readonly resolved: RelativeAnchor
  readonly targets: readonly string[]
}

function resolveAnchorTarget(
  ctx: LookupContext,
  rec: AnchorRecord,
  raw: string,
  span: Span | undefined,
  targets: string[],
): string {
  const id = resolveNodeRef(ctx, raw, rec.scopeId, 'BP2007', span)
  if (id) targets.push(id)
  return id ?? raw
}

function resolveOptionalDir(
  ctx: LookupContext,
  rec: AnchorRecord,
  field: 'rightOf' | 'leftOf' | 'above' | 'below',
  targets: string[],
): string | undefined {
  const raw = rec.anchor[field]
  if (raw === undefined) return undefined
  const span = getSubSpan(rec.specObj, `anchor.${field}`, rec.node.span)
  return resolveAnchorTarget(ctx, rec, raw, span, targets)
}

function resolveBetweenRef(
  ctx: LookupContext,
  rec: AnchorRecord,
  targets: string[],
): readonly [string, string] | undefined {
  const pair = rec.anchor.between
  if (!pair) return undefined
  const span = getSubSpan(rec.specObj, 'anchor.between', rec.node.span)
  const a = resolveAnchorTarget(ctx, rec, pair[0], span, targets)
  const b = resolveAnchorTarget(ctx, rec, pair[1], span, targets)
  return [a, b]
}

function compactAnchor(raw: Record<string, unknown>): RelativeAnchor {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (v !== undefined) out[k] = v
  }
  return out as RelativeAnchor
}

function resolveAnchorRecord(
  ctx: LookupContext,
  rec: AnchorRecord,
): AnchorDeps {
  const targets: string[] = []
  const resolved = compactAnchor({
    rightOf: resolveOptionalDir(ctx, rec, 'rightOf', targets),
    leftOf: resolveOptionalDir(ctx, rec, 'leftOf', targets),
    above: resolveOptionalDir(ctx, rec, 'above', targets),
    below: resolveOptionalDir(ctx, rec, 'below', targets),
    between: resolveBetweenRef(ctx, rec, targets),
    align: rec.anchor.align,
    gap: rec.anchor.gap,
  })
  return { resolved, targets }
}

interface CycleState {
  readonly graph: ReadonlyMap<string, readonly string[]>
  readonly spans: ReadonlyMap<string, Span | undefined>
  readonly color: Map<string, number>
  readonly stack: string[]
  readonly reported: Set<string>
}

function formatCyclePath(
  stack: readonly string[],
  startId: string,
): string {
  const idx = stack.indexOf(startId)
  const cycle =
    idx === -1 ? [...stack, startId] : [...stack.slice(idx), startId]
  return cycle.join(' -> ')
}

function reportCycleEdge(
  ctx: LookupContext,
  state: CycleState,
  nodeId: string,
  dep: string,
): void {
  const key = [nodeId, dep].sort().join('|')
  if (state.reported.has(key)) return
  state.reported.add(key)
  ctx.diagnostics.push({
    code: 'BP2006',
    severity: 'error',
    message: `relative-anchor dependency cycle detected: ${formatCyclePath(state.stack, dep)}`,
    span: state.spans.get(nodeId),
    hint: 'remove or invert one relative anchor to break the cycle',
  })
}

function visitDepEdge(
  ctx: LookupContext,
  state: CycleState,
  nodeId: string,
  dep: string,
): void {
  const depColor = state.color.get(dep) ?? 0
  if (depColor === 1) {
    reportCycleEdge(ctx, state, nodeId, dep)
    return
  }
  if (depColor === 0 && state.graph.has(dep)) {
    dfsVisit(ctx, state, dep)
  }
}

function dfsVisit(
  ctx: LookupContext,
  state: CycleState,
  nodeId: string,
): void {
  state.color.set(nodeId, 1)
  state.stack.push(nodeId)
  for (const dep of state.graph.get(nodeId) ?? []) {
    visitDepEdge(ctx, state, nodeId, dep)
  }
  state.stack.pop()
  state.color.set(nodeId, 2)
}

/**
 * Resolves all relative anchors to canonical scoped IDs, validates target
 * existence (`BP2007`), and detects anchor dependency cycles (`BP2006`).
 */
export function validateAnchors(
  ctx: LookupContext,
  records: readonly AnchorRecord[],
): ReadonlyMap<string, RelativeAnchor> {
  const resolvedAnchors = new Map<string, RelativeAnchor>()
  const graph = new Map<string, readonly string[]>()
  const spans = new Map<string, Span | undefined>()

  for (const rec of records) {
    const { resolved, targets } = resolveAnchorRecord(ctx, rec)
    resolvedAnchors.set(rec.node.scopedId, resolved)
    graph.set(rec.node.scopedId, targets)
    spans.set(rec.node.scopedId, rec.node.span)
  }

  const state: CycleState = {
    graph,
    spans,
    color: new Map(),
    stack: [],
    reported: new Set(),
  }
  for (const id of graph.keys()) {
    if ((state.color.get(id) ?? 0) === 0) dfsVisit(ctx, state, id)
  }

  return resolvedAnchors
}
