/**
 * Relative-anchor target resolution (`LF2007`) and 3-color DFS cycle
 * detection (`LF2006`).
 */

import type { RelativeAnchor, ResolvedNode, Span } from '#src/ir'

import { resolveAnchorRef } from './endpoints'
import type { LookupContext } from './endpoints'
import { getSubSpan } from './spans'

export interface AnchorRecord {
  readonly node: ResolvedNode
  readonly specObj: object
  readonly scopeId?: string
  readonly anchor: RelativeAnchor
}

interface _AnchorDeps {
  readonly resolved: RelativeAnchor
  readonly targets: readonly string[]
}

function resolve_anchor_target(
  ctx: LookupContext,
  rec: AnchorRecord,
  raw: string,
  span: Span | undefined,
  targets: string[],
): string {
  const { value, depId } = resolveAnchorRef(ctx, raw, rec.scopeId, span)
  if (depId) targets.push(depId)
  return value
}

function resolve_optional_dir(
  ctx: LookupContext,
  rec: AnchorRecord,
  field: 'rightOf' | 'leftOf' | 'above' | 'below',
  targets: string[],
): string | undefined {
  const raw = rec.anchor[field]
  if (raw === undefined) return undefined
  const span = getSubSpan(rec.specObj, `anchor.${field}`, rec.node.span)
  return resolve_anchor_target(ctx, rec, raw, span, targets)
}

function resolve_between_ref(
  ctx: LookupContext,
  rec: AnchorRecord,
  targets: string[],
): readonly [string, string] | undefined {
  const pair = rec.anchor.between
  if (!pair) return undefined
  const span = getSubSpan(rec.specObj, 'anchor.between', rec.node.span)
  const a = resolve_anchor_target(ctx, rec, pair[0], span, targets)
  const b = resolve_anchor_target(ctx, rec, pair[1], span, targets)
  return [a, b]
}

function compact_anchor(raw: Record<string, unknown>): RelativeAnchor {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (v !== undefined) out[k] = v
  }
  return out as RelativeAnchor
}

function resolve_anchor_record(
  ctx: LookupContext,
  rec: AnchorRecord,
): _AnchorDeps {
  const targets: string[] = []
  const resolved = compact_anchor({
    rightOf: resolve_optional_dir(ctx, rec, 'rightOf', targets),
    leftOf: resolve_optional_dir(ctx, rec, 'leftOf', targets),
    above: resolve_optional_dir(ctx, rec, 'above', targets),
    below: resolve_optional_dir(ctx, rec, 'below', targets),
    between: resolve_between_ref(ctx, rec, targets),
    align: rec.anchor.align,
    gap: rec.anchor.gap,
  })
  return { resolved, targets }
}

interface _CycleState {
  readonly graph: ReadonlyMap<string, readonly string[]>
  readonly spans: ReadonlyMap<string, Span | undefined>
  readonly color: Map<string, number>
  readonly stack: string[]
  readonly reported: Set<string>
}

function format_cycle_path(
  stack: readonly string[],
  startId: string,
): string {
  const idx = stack.indexOf(startId)
  const cycle =
    idx === -1 ? [...stack, startId] : [...stack.slice(idx), startId]
  return cycle.join(' -> ')
}

function report_cycle_edge(
  ctx: LookupContext,
  state: _CycleState,
  nodeId: string,
  dep: string,
): void {
  const key = [nodeId, dep].sort().join('|')
  if (state.reported.has(key)) return
  state.reported.add(key)
  ctx.diagnostics.push({
    code: 'LF2006',
    severity: 'error',
    message: `relative-anchor dependency cycle detected: ${format_cycle_path(state.stack, dep)}`,
    span: state.spans.get(nodeId),
    hint: 'remove or invert one relative anchor to break the cycle',
  })
}

function visit_dep_edge(
  ctx: LookupContext,
  state: _CycleState,
  nodeId: string,
  dep: string,
): void {
  const depColor = state.color.get(dep) ?? 0
  if (depColor === 1) {
    report_cycle_edge(ctx, state, nodeId, dep)
    return
  }
  if (depColor === 0 && state.graph.has(dep)) {
    dfs_visit(ctx, state, dep)
  }
}

function dfs_visit(
  ctx: LookupContext,
  state: _CycleState,
  nodeId: string,
): void {
  state.color.set(nodeId, 1)
  state.stack.push(nodeId)
  for (const dep of state.graph.get(nodeId) ?? []) {
    visit_dep_edge(ctx, state, nodeId, dep)
  }
  state.stack.pop()
  state.color.set(nodeId, 2)
}

/**
 * Resolves all relative anchors to canonical scoped IDs, validates target
 * existence (`LF2007`), and detects anchor dependency cycles (`LF2006`).
 */
export function validateAnchors(
  ctx: LookupContext,
  records: readonly AnchorRecord[],
): ReadonlyMap<string, RelativeAnchor> {
  const resolvedAnchors = new Map<string, RelativeAnchor>()
  const graph = new Map<string, readonly string[]>()
  const spans = new Map<string, Span | undefined>()

  for (const rec of records) {
    const { resolved, targets } = resolve_anchor_record(ctx, rec)
    resolvedAnchors.set(rec.node.scopedId, resolved)
    graph.set(rec.node.scopedId, targets)
    spans.set(rec.node.scopedId, rec.node.span)
  }

  const state: _CycleState = {
    graph,
    spans,
    color: new Map(),
    stack: [],
    reported: new Set(),
  }
  for (const id of graph.keys()) {
    if ((state.color.get(id) ?? 0) === 0) dfs_visit(ctx, state, id)
  }

  return resolvedAnchors
}
