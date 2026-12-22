/**
 * Validation and canonical ID resolution for partial-lane `region` shapes
 * (`lanes=[a, b]`) inside a `lanes` timeline container (`LF2012`).
 */

import type {
  Diagnostic,
  ResolvedNode,
  ResolvedShapeNode,
  Span,
} from '#src/ir'

import { findClosest } from './levenshtein'
import { getSubSpan } from './spans'

interface _LaneIndex {
  readonly byRef: ReadonlyMap<string, string>
  readonly candidates: readonly string[]
}

function register_lane_child(
  child: ResolvedNode,
  byRef: Map<string, string>,
  candidates: string[],
): void {
  if (child.nodeType !== 'container' || child.layout !== 'lane') return
  byRef.set(child.scopedId, child.scopedId)
  if (child.shortId !== undefined) {
    byRef.set(child.shortId, child.scopedId)
    candidates.push(child.shortId)
  }
}

function build_lane_index(children: readonly ResolvedNode[]): _LaneIndex {
  const byRef = new Map<string, string>()
  const candidates: string[] = []
  for (const child of children) {
    register_lane_child(child, byRef, candidates)
  }
  return { byRef, candidates }
}

function build_lane_fix(
  raw: string,
  suggestion: string | undefined,
  span: Span | undefined,
) {
  if (!suggestion || !span) return undefined
  return {
    message: `replace '${raw}' with '${suggestion}'`,
    span,
    replacement: suggestion,
  }
}

function emit_unknown_lane(
  raw: string,
  index: _LaneIndex,
  diagnostics: Diagnostic[],
  diagSpan?: Span,
  fixSpan?: Span,
): void {
  const suggestion = findClosest(raw, index.candidates)
  const hint = suggestion
    ? `did you mean '${suggestion}'?`
    : index.candidates.length > 0
      ? `available lanes: ${index.candidates.join(', ')}`
      : 'declare named `lane` children inside this `lanes` container'
  diagnostics.push({
    code: 'LF2012',
    severity: 'error',
    message: `unknown lane '${raw}' in region`,
    span: diagSpan,
    hint,
    fix: build_lane_fix(raw, suggestion, fixSpan),
  })
}

function lane_item_spans(
  specObj: object | undefined,
  itemIndex: number,
  fallback: Span | undefined,
): { readonly diagSpan?: Span; readonly fixSpan?: Span } {
  if (!specObj) return { diagSpan: fallback }
  const itemSpan = getSubSpan(specObj, `lanes:${itemIndex}`)
  return {
    diagSpan: itemSpan ?? getSubSpan(specObj, 'lanes', fallback),
    fixSpan: itemSpan,
  }
}

function resolve_region_lanes(
  region: ResolvedShapeNode,
  specObj: object | undefined,
  index: _LaneIndex,
  diagnostics: Diagnostic[],
): readonly string[] | undefined {
  const resolved: string[] = []
  const refs = region.lanes ?? []
  for (let i = 0; i < refs.length; i += 1) {
    const ref = refs[i]!
    const target = index.byRef.get(ref)
    if (target) {
      resolved.push(target)
    } else {
      const { diagSpan, fixSpan } = lane_item_spans(specObj, i, region.span)
      emit_unknown_lane(ref, index, diagnostics, diagSpan, fixSpan)
    }
  }
  return resolved.length > 0 ? resolved : undefined
}

function is_partial_lane_region(
  child: ResolvedNode,
): child is ResolvedShapeNode {
  return (
    child.nodeType === 'shape' &&
    child.shape === 'region' &&
    Boolean(child.lanes?.length)
  )
}

function update_region_lanes(
  region: ResolvedShapeNode,
  lanes: readonly string[] | undefined,
): ResolvedShapeNode {
  if (lanes) return { ...region, lanes }
  const { lanes: _drop, ...rest } = region
  return rest
}

function patch_region_child(
  child: ResolvedNode,
  index: _LaneIndex,
  nodeIndex: Map<string, ResolvedNode>,
  specObjects: ReadonlyMap<string, object>,
  diagnostics: Diagnostic[],
): ResolvedNode {
  if (!is_partial_lane_region(child)) return child
  const lanes = resolve_region_lanes(
    child,
    specObjects.get(child.scopedId),
    index,
    diagnostics,
  )
  const updated = update_region_lanes(child, lanes)
  nodeIndex.set(updated.scopedId, updated)
  return updated
}

/**
 * Resolves and validates `lanes=[...]` references on direct `region`
 * children of a `lanes` container against sibling `lane` IDs.
 */
export function resolveLanesRegionRefs(
  children: readonly ResolvedNode[],
  nodeIndex: Map<string, ResolvedNode>,
  specObjects: ReadonlyMap<string, object>,
  diagnostics: Diagnostic[],
): readonly ResolvedNode[] {
  const index = build_lane_index(children)
  return children.map((child) =>
    patch_region_child(child, index, nodeIndex, specObjects, diagnostics),
  )
}

/**
 * Reports `LF2012` when a `region` specifies `lanes=[...]` outside a direct
 * `lanes` parent container.
 */
export function validateOutOfLanesRegion(
  node: ResolvedShapeNode,
  parentLayout: string | undefined,
  diagnostics: Diagnostic[],
): void {
  if (!node.lanes?.length || parentLayout === 'lanes') return
  diagnostics.push({
    code: 'LF2012',
    severity: 'error',
    message: `'lanes' attribute on region '${node.scopedId}' is only valid directly inside a 'lanes' container`,
    span: node.span,
    hint: "move this region directly inside a 'lanes' container or remove 'lanes=[...]'",
  })
}
