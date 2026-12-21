/**
 * Endpoint parsing and semantic resolution (scoped IDs, unique short IDs,
 * named ports, cardinal sides, and `:along` offsets) with Levenshtein fix
 * suggestions.
 */

import type {
  Diagnostic,
  EndpointRef,
  Point,
  ResolvedNode,
  ResolvedPortSpec,
  Side,
  Span,
} from '#src/ir'

import { findClosest } from './levenshtein'

const CARDINAL_SIDES: ReadonlySet<Side> = new Set(['n', 'e', 's', 'w'])

export interface ParsedRawEndpoint {
  readonly base: string
  readonly along?: number
  readonly alongText?: string
}

export interface LookupContext {
  readonly nodeIndex: ReadonlyMap<string, ResolvedNode>
  readonly shortIdIndex: ReadonlyMap<string, readonly string[]>
  readonly userNodeIds: readonly string[]
  readonly diagnostics: Diagnostic[]
}

/**
 * Splits a raw endpoint string such as `'edge.api.s:0.25'` into its base
 * path and optional numeric `:along` offset.
 */
export function parseEndpointRaw(raw: string): ParsedRawEndpoint {
  const colonIdx = raw.lastIndexOf(':')
  if (colonIdx === -1) return { base: raw }
  const tail = raw.slice(colonIdx + 1)
  const parsed = Number(tail)
  if (!Number.isFinite(parsed) || tail.length === 0) return { base: raw }
  return {
    base: raw.slice(0, colonIdx),
    along: parsed,
    alongText: `:${tail}`,
  }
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
    code: 'BP2002',
    severity: 'error',
    message: `ambiguous node reference '${ref}' (matches ${candidates.join(', ')})`,
    span,
    hint: `qualify with a scoped id such as '${preferred}'`,
    fix: build_fix(span, raw, `${preferred}${suffix}`),
  })
}

function emit_unknown_node(
  ctx: LookupContext,
  code: 'BP2003' | 'BP2007',
  raw: string,
  ref: string,
  suffix: string,
  span?: Span,
): void {
  const suggestion = findClosest(ref, ctx.userNodeIds)
  const label =
    code === 'BP2007' ? 'relative-anchor target' : 'node reference'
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

function emit_unknown_port(
  ctx: LookupContext,
  raw: string,
  nodePart: string,
  node: ResolvedNode,
  portName: string,
  alongText: string,
  span?: Span,
): void {
  const candidates = [...node.ports.map((p) => p.id), 'n', 'e', 's', 'w']
  const suggestion = findClosest(portName, candidates)
  const hint = suggestion
    ? `did you mean '${suggestion}'?`
    : 'valid sides are n, e, s, w'
  const fix = suggestion
    ? build_fix(span, raw, `${nodePart}.${suggestion}${alongText}`)
    : undefined
  ctx.diagnostics.push({
    code: 'BP2004',
    severity: 'error',
    message: `unknown port '${portName}' on node '${node.scopedId}'`,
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

function resolve_member_on_node(
  ctx: LookupContext,
  raw: string,
  nodePart: string,
  node: ResolvedNode,
  member: string,
  along: number | undefined,
  alongText: string,
  span?: Span,
): EndpointRef {
  const port = node.ports.find((p) => p.id === member)
  if (port) return build_port_endpoint(raw, node.scopedId, port, along)
  if (CARDINAL_SIDES.has(member as Side)) {
    return {
      raw,
      nodeId: node.scopedId,
      side: member as Side,
      ...(along !== undefined ? { along } : {}),
    }
  }
  emit_unknown_port(ctx, raw, nodePart, node, member, alongText, span)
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
  code: 'BP2003' | 'BP2007',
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

function try_resolve_split_endpoint(
  ctx: LookupContext,
  raw: string,
  base: string,
  along: number | undefined,
  alongText: string,
  scopeId?: string,
  span?: Span,
): EndpointRef | undefined {
  const dotIdx = base.lastIndexOf('.')
  if (dotIdx === -1) return undefined
  const nodePart = base.slice(0, dotIdx)
  const member = base.slice(dotIdx + 1)
  const parentLookup = lookupNode(ctx, nodePart, scopeId)
  if (parentLookup.kind === 'found') {
    return resolve_member_on_node(
      ctx,
      raw,
      nodePart,
      parentLookup.node,
      member,
      along,
      alongText,
      span,
    )
  }
  if (parentLookup.kind === 'ambiguous') {
    emit_ambiguous(
      ctx,
      raw,
      nodePart,
      parentLookup.candidates,
      `.${member}${alongText}`,
      span,
    )
    return { raw, nodeId: parentLookup.candidates[0]! }
  }
  return undefined
}

function resolve_direct_hit(
  ctx: LookupContext,
  raw: string,
  base: string,
  along: number | undefined,
  alongText: string,
  scopeId?: string,
  span?: Span,
): EndpointRef | undefined {
  const direct = lookupNode(ctx, base, scopeId)
  if (direct.kind === 'found') {
    return {
      raw,
      nodeId: direct.node.scopedId,
      ...(along !== undefined ? { along } : {}),
    }
  }
  if (direct.kind === 'ambiguous') {
    emit_ambiguous(ctx, raw, base, direct.candidates, alongText, span)
    return { raw, nodeId: direct.candidates[0]! }
  }
  return undefined
}

/**
 * Resolves a wire/dim/note/mark endpoint string into a canonical
 * {@link EndpointRef}, emitting `BP2002`, `BP2003`, or `BP2004` on error.
 */
export function resolveEndpoint(
  ctx: LookupContext,
  raw: string,
  scopeId?: string,
  span?: Span,
): EndpointRef {
  const { base, along, alongText = '' } = parseEndpointRaw(raw)
  const direct = resolve_direct_hit(
    ctx,
    raw,
    base,
    along,
    alongText,
    scopeId,
    span,
  )
  if (direct) return direct
  const split = try_resolve_split_endpoint(
    ctx,
    raw,
    base,
    along,
    alongText,
    scopeId,
    span,
  )
  if (split) return split
  emit_unknown_node(ctx, 'BP2003', raw, base, alongText, span)
  return { raw, nodeId: base }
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
