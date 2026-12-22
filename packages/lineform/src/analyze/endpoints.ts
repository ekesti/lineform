/**
 * Endpoint parsing and semantic resolution:
 *
 * - `.` is strictly hierarchy / named port / record field lookup
 * - `#` is strictly cardinal side (`n|e|s|w`) + optional `:along` fraction
 * - Supports `record.field#e` / `record.field#w` field-row side attachment
 * - Emits `LF2004` with `node#side` fix suggestion for legacy `node.e` syntax
 */

import type {
  Diagnostic,
  EndpointRef,
  Point,
  ResolvedNode,
  ResolvedPortSpec,
  ResolvedShapeNode,
  Side,
  Span,
} from '#src/ir'

import { emitInvalidAxisPoint, isAxisNode, isAxisPointValid } from './axis'
import { findClosest } from './levenshtein'

const CARDINAL_SIDES: ReadonlySet<Side> = new Set(['n', 'e', 's', 'w'])

export interface ParsedRawEndpoint {
  readonly base: string
  readonly side?: string
  readonly along?: number
  readonly alongText?: string
  readonly hasGeom?: boolean
}

export interface LookupContext {
  readonly nodeIndex: ReadonlyMap<string, ResolvedNode>
  readonly shortIdIndex: ReadonlyMap<string, readonly string[]>
  readonly userNodeIds: readonly string[]
  readonly diagnostics: Diagnostic[]
}

function parse_along_tail(text: string): {
  readonly head: string
  readonly along?: number
  readonly alongText?: string
} {
  const colonIdx = text.lastIndexOf(':')
  if (colonIdx === -1) return { head: text }
  const tail = text.slice(colonIdx + 1)
  const parsed = Number(tail)
  if (!Number.isFinite(parsed) || tail.length === 0) return { head: text }
  return {
    head: text.slice(0, colonIdx),
    along: parsed,
    alongText: `:${tail}`,
  }
}

/**
 * Splits a raw endpoint string such as `'edge.api#s:0.25'` or
 * `'users.id#e'` into its hierarchy/member `base`, optional `#side`, and
 * optional numeric `:along` offset.
 */
export function parseEndpointRaw(raw: string): ParsedRawEndpoint {
  const hashIdx = raw.indexOf('#')
  if (hashIdx !== -1) {
    const base = raw.slice(0, hashIdx)
    const { head, along, alongText } = parse_along_tail(
      raw.slice(hashIdx + 1),
    )
    return {
      base,
      side: head,
      hasGeom: true,
      ...(along !== undefined ? { along, alongText } : {}),
    }
  }
  const { head, along, alongText } = parse_along_tail(raw)
  return along !== undefined
    ? { base: head, along, alongText }
    : { base: raw }
}

function format_geom_suffix(parsed: ParsedRawEndpoint): string {
  const along = parsed.alongText ?? ''
  return parsed.hasGeom ? `#${parsed.side ?? ''}${along}` : along
}

type _NodeLookupResult =
  | { readonly kind: 'found'; readonly node: ResolvedNode }
  | { readonly kind: 'ambiguous'; readonly candidates: readonly string[] }
  | { readonly kind: 'missing' }

function lookup_short_id(
  ctx: LookupContext,
  ref: string,
): _NodeLookupResult {
  const matches = ctx.shortIdIndex.get(ref)
  if (!matches || matches.length === 0) return { kind: 'missing' }
  if (matches.length === 1) {
    const only = ctx.nodeIndex.get(matches[0]!)
    if (only) return { kind: 'found', node: only }
  }
  return { kind: 'ambiguous', candidates: matches }
}

/**
 * Resolves a node identifier checking current scope first, then exact
 * scoped ID, then unique short ID.
 */
export function lookupNode(
  ctx: LookupContext,
  ref: string,
  scopeId?: string,
): _NodeLookupResult {
  if (scopeId) {
    const scoped = ctx.nodeIndex.get(`${scopeId}.${ref}`)
    if (scoped) return { kind: 'found', node: scoped }
  }
  const exact = ctx.nodeIndex.get(ref)
  if (exact) return { kind: 'found', node: exact }
  return lookup_short_id(ctx, ref)
}

function build_fix(
  span: Span | undefined,
  fromText: string,
  replacement: string,
) {
  if (!span) return undefined
  return {
    message: `replace '${fromText}' with '${replacement}'`,
    span,
    replacement,
  }
}

function emit_ambiguous(
  ctx: LookupContext,
  raw: string,
  ref: string,
  candidates: readonly string[],
  suffix: string,
  span?: Span,
): void {
  const preferred = candidates[0]!
  ctx.diagnostics.push({
    code: 'LF2002',
    severity: 'error',
    message: `ambiguous node reference '${ref}' (matches ${candidates.join(', ')})`,
    span,
    hint: `qualify with a scoped id such as '${preferred}'`,
    fix: build_fix(span, raw, `${preferred}${suffix}`),
  })
}

function emit_unknown_node(
  ctx: LookupContext,
  code: 'LF2003' | 'LF2007',
  raw: string,
  ref: string,
  suffix: string,
  span?: Span,
): void {
  const suggestion = findClosest(ref, ctx.userNodeIds)
  const label =
    code === 'LF2007' ? 'relative-anchor target' : 'node reference'
  const hint = suggestion ? `did you mean '${suggestion}'?` : undefined
  const fix = suggestion
    ? build_fix(span, raw, `${suggestion}${suffix}`)
    : undefined
  ctx.diagnostics.push({
    code,
    severity: 'error',
    message: `unknown ${label} '${ref}'`,
    span,
    hint,
    fix,
  })
}

function emit_legacy_side_dot(
  ctx: LookupContext,
  raw: string,
  nodePart: string,
  node: ResolvedNode,
  side: string,
  alongText: string,
  span?: Span,
): void {
  const replacement = `${nodePart}#${side}${alongText}`
  ctx.diagnostics.push({
    code: 'LF2004',
    severity: 'error',
    message: `unknown port '${side}' on node '${node.scopedId}' (use '#' for cardinal sides)`,
    span,
    hint: `use '#' for cardinal sides: '${replacement}'`,
    fix: build_fix(span, raw, replacement),
  })
}

function emit_unknown_port(
  ctx: LookupContext,
  raw: string,
  nodePart: string,
  node: ResolvedNode,
  portName: string,
  suffix: string,
  span?: Span,
): void {
  const candidates = node.ports.map((p) => p.id)
  const suggestion = findClosest(portName, candidates)
  const hint = suggestion
    ? `did you mean '${suggestion}'?`
    : "use '#n', '#e', '#s', or '#w' for cardinal sides"
  const fix = suggestion
    ? build_fix(span, raw, `${nodePart}.${suggestion}${suffix}`)
    : undefined
  ctx.diagnostics.push({
    code: 'LF2004',
    severity: 'error',
    message: `unknown port '${portName}' on node '${node.scopedId}'`,
    span,
    hint,
    fix,
  })
}

function emit_invalid_cardinal_side(
  ctx: LookupContext,
  raw: string,
  parsed: ParsedRawEndpoint,
  nodeId: string,
  span?: Span,
): void {
  const sideRaw = parsed.side ?? ''
  const suggestion = findClosest(sideRaw, CARDINAL_SIDES)
  const hint = suggestion
    ? `did you mean '${suggestion}'? (valid cardinal sides: n, e, s, w)`
    : 'valid cardinal sides are n, e, s, w'
  const fix = suggestion
    ? build_fix(
        span,
        raw,
        `${parsed.base}#${suggestion}${parsed.alongText ?? ''}`,
      )
    : undefined
  ctx.diagnostics.push({
    code: 'LF2004',
    severity: 'error',
    message: `invalid cardinal side '${sideRaw}' on node '${nodeId}'`,
    span,
    hint,
    fix,
  })
}

function build_port_endpoint(
  raw: string,
  nodeId: string,
  port: ResolvedPortSpec,
  along?: number,
): EndpointRef {
  const resolvedAlong = along ?? port.along
  return {
    raw,
    nodeId,
    portId: port.id,
    ...(port.side !== undefined ? { side: port.side } : {}),
    ...(resolvedAlong !== undefined ? { along: resolvedAlong } : {}),
  }
}

function with_side_and_along(
  ep: EndpointRef,
  side: Side,
  along: number | undefined,
): EndpointRef {
  return along !== undefined ? { ...ep, side, along } : { ...ep, side }
}

function apply_cardinal_side(
  parsed: ParsedRawEndpoint,
  ep: EndpointRef,
): EndpointRef | undefined {
  const { side } = parsed
  if (!side || !CARDINAL_SIDES.has(side as Side)) return undefined
  return with_side_and_along(ep, side as Side, parsed.along ?? ep.along)
}

function match_axis_point(
  parsed: ParsedRawEndpoint,
  node: ResolvedShapeNode,
  ep: EndpointRef,
): EndpointRef | undefined {
  if (parsed.along !== undefined || !parsed.side) return undefined
  return isAxisPointValid(node, parsed.side)
    ? { ...ep, portId: parsed.side }
    : undefined
}

function apply_axis_attachment(
  ctx: LookupContext,
  raw: string,
  parsed: ParsedRawEndpoint,
  node: ResolvedNode,
  ep: EndpointRef,
  span?: Span,
): EndpointRef | undefined {
  if (!isAxisNode(node)) return undefined
  const hit =
    match_axis_point(parsed, node, ep) ?? apply_cardinal_side(parsed, ep)
  if (hit) return hit
  emitInvalidAxisPoint(
    ctx.diagnostics,
    raw,
    parsed.base,
    parsed.side ?? '',
    node,
    span,
  )
  return ep
}

function apply_geom_attachment(
  ctx: LookupContext,
  raw: string,
  parsed: ParsedRawEndpoint,
  ep: EndpointRef,
  span?: Span,
  node?: ResolvedNode,
): EndpointRef {
  if (!parsed.hasGeom) return ep
  const axisEp = node
    ? apply_axis_attachment(ctx, raw, parsed, node, ep, span)
    : undefined
  if (axisEp) return axisEp
  const cardinal = apply_cardinal_side(parsed, ep)
  if (cardinal) return cardinal
  emit_invalid_cardinal_side(ctx, raw, parsed, ep.nodeId, span)
  return ep
}

function resolve_legacy_side_member(
  ctx: LookupContext,
  raw: string,
  nodePart: string,
  node: ResolvedNode,
  member: string,
  parsed: ParsedRawEndpoint,
  span?: Span,
): EndpointRef {
  emit_legacy_side_dot(
    ctx,
    raw,
    nodePart,
    node,
    member,
    parsed.alongText ?? '',
    span,
  )
  return with_side_and_along(
    { raw, nodeId: node.scopedId },
    member as Side,
    parsed.along,
  )
}

function resolve_member_on_node(
  ctx: LookupContext,
  raw: string,
  nodePart: string,
  node: ResolvedNode,
  member: string,
  parsed: ParsedRawEndpoint,
  span?: Span,
): EndpointRef {
  const port = node.ports.find((p) => p.id === member)
  if (port) {
    const baseEp = build_port_endpoint(
      raw,
      node.scopedId,
      port,
      parsed.hasGeom ? undefined : parsed.along,
    )
    return apply_geom_attachment(ctx, raw, parsed, baseEp, span)
  }
  if (!parsed.hasGeom && CARDINAL_SIDES.has(member as Side)) {
    return resolve_legacy_side_member(
      ctx,
      raw,
      nodePart,
      node,
      member,
      parsed,
      span,
    )
  }
  emit_unknown_port(
    ctx,
    raw,
    nodePart,
    node,
    member,
    format_geom_suffix(parsed),
    span,
  )
  return { raw, nodeId: node.scopedId, portId: member }
}

/**
 * Resolves a plain node reference (such as in `step.focus` or anchors) to
 * its canonical `scopedId`.
 */
export function resolveNodeRef(
  ctx: LookupContext,
  ref: string,
  scopeId: string | undefined,
  code: 'LF2003' | 'LF2007',
  span?: Span,
): string | undefined {
  const result = lookupNode(ctx, ref, scopeId)
  if (result.kind === 'found') return result.node.scopedId
  if (result.kind === 'ambiguous') {
    emit_ambiguous(ctx, ref, ref, result.candidates, '', span)
    return result.candidates[0]
  }
  emit_unknown_node(ctx, code, ref, ref, '', span)
  return undefined
}

/**
 * Resolves a relative-anchor reference that may include a
 * `#<tick|stop|side>` attachment (e.g. `utc#00`, `scale#dsl`, or
 * `group.box#e`), returning the canonical scoped reference string and
 * dependency node ID for cycle checks.
 */
export function resolveAnchorRef(
  ctx: LookupContext,
  raw: string,
  scopeId: string | undefined,
  span?: Span,
): { readonly value: string; readonly depId?: string } {
  const parsed = parseEndpointRaw(raw)
  if (!parsed.hasGeom) {
    const id = resolveNodeRef(ctx, raw, scopeId, 'LF2007', span)
    return id ? { value: id, depId: id } : { value: raw }
  }
  const suffix = format_geom_suffix(parsed)
  const result = lookupNode(ctx, parsed.base, scopeId)
  if (result.kind === 'found') {
    apply_geom_attachment(
      ctx,
      raw,
      parsed,
      { raw, nodeId: result.node.scopedId },
      span,
      result.node,
    )
    return {
      value: `${result.node.scopedId}${suffix}`,
      depId: result.node.scopedId,
    }
  }
  if (result.kind === 'ambiguous') {
    emit_ambiguous(ctx, raw, parsed.base, result.candidates, suffix, span)
    const first = result.candidates[0]!
    return { value: `${first}${suffix}`, depId: first }
  }
  emit_unknown_node(ctx, 'LF2007', raw, parsed.base, suffix, span)
  return { value: raw }
}

function try_resolve_split_endpoint(
  ctx: LookupContext,
  raw: string,
  parsed: ParsedRawEndpoint,
  scopeId?: string,
  span?: Span,
): EndpointRef | undefined {
  const dotIdx = parsed.base.lastIndexOf('.')
  if (dotIdx === -1) return undefined
  const nodePart = parsed.base.slice(0, dotIdx)
  const member = parsed.base.slice(dotIdx + 1)
  const parentLookup = lookupNode(ctx, nodePart, scopeId)
  if (parentLookup.kind === 'found') {
    return resolve_member_on_node(
      ctx,
      raw,
      nodePart,
      parentLookup.node,
      member,
      parsed,
      span,
    )
  }
  if (parentLookup.kind === 'ambiguous') {
    emit_ambiguous(
      ctx,
      raw,
      nodePart,
      parentLookup.candidates,
      `.${member}${format_geom_suffix(parsed)}`,
      span,
    )
    return { raw, nodeId: parentLookup.candidates[0]! }
  }
  return undefined
}

function resolve_direct_hit(
  ctx: LookupContext,
  raw: string,
  parsed: ParsedRawEndpoint,
  scopeId?: string,
  span?: Span,
): EndpointRef | undefined {
  const direct = lookupNode(ctx, parsed.base, scopeId)
  if (direct.kind === 'found') {
    const baseEp: EndpointRef = {
      raw,
      nodeId: direct.node.scopedId,
      ...(!parsed.hasGeom && parsed.along !== undefined
        ? { along: parsed.along }
        : {}),
    }
    return apply_geom_attachment(
      ctx,
      raw,
      parsed,
      baseEp,
      span,
      direct.node,
    )
  }
  if (direct.kind === 'ambiguous') {
    emit_ambiguous(
      ctx,
      raw,
      parsed.base,
      direct.candidates,
      format_geom_suffix(parsed),
      span,
    )
    return { raw, nodeId: direct.candidates[0]! }
  }
  return undefined
}

/**
 * Resolves a wire/dim/note/mark endpoint string into a canonical
 * {@link EndpointRef}, emitting `LF2002`, `LF2003`, or `LF2004` on error.
 */
export function resolveEndpoint(
  ctx: LookupContext,
  raw: string,
  scopeId?: string,
  span?: Span,
): EndpointRef {
  const parsed = parseEndpointRaw(raw)
  const direct = resolve_direct_hit(ctx, raw, parsed, scopeId, span)
  if (direct) return direct
  const split = try_resolve_split_endpoint(ctx, raw, parsed, scopeId, span)
  if (split) return split
  emit_unknown_node(
    ctx,
    'LF2003',
    raw,
    parsed.base,
    format_geom_suffix(parsed),
    span,
  )
  return { raw, nodeId: parsed.base }
}

/**
 * Resolves either a grid {@link Point} or a string endpoint reference.
 */
export function resolveTarget(
  ctx: LookupContext,
  target: string | Point,
  scopeId?: string,
  span?: Span,
): EndpointRef | Point {
  return typeof target === 'string'
    ? resolveEndpoint(ctx, target, scopeId, span)
    : target
}
