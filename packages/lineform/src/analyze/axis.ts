/**
 * Semantic helpers for calibrated 1D `axis` shapes: stop slugification,
 * `#<tick|stop|index>` attachment validation, and `LF2004` diagnostics.
 */

import type {
  AxisTickValue,
  Diagnostic,
  ResolvedNode,
  ResolvedShapeNode,
  Span,
} from '#src/ir'

import { findClosest } from './levenshtein'

/**
 * Normalizes a discrete `axis` stop label into a lowercase URL-style slug
 * for `#<slug>` attachments (e.g. `"DSL"` -> `"dsl"`, `"Self-Hosted"` ->
 * `"self-hosted"`).
 */
export function slugifyAxisStop(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
}

/**
 * Returns `true` when `node` is a resolved `axis` shape node.
 */
export function isAxisNode(node: ResolvedNode): node is ResolvedShapeNode {
  return node.nodeType === 'shape' && node.shape === 'axis'
}

function parse_finite_number(text: string): number | undefined {
  if (text.trim().length === 0) return undefined
  const num = Number(text)
  return Number.isFinite(num) ? num : undefined
}

function matches_label_list(
  labels: readonly string[] | undefined,
  key: string,
): boolean {
  if (!labels?.length) return false
  const lower = key.trim().toLowerCase()
  const slug = slugifyAxisStop(key)
  return labels.some(
    (label) =>
      label.trim().toLowerCase() === lower ||
      slugifyAxisStop(label) === slug,
  )
}

function matches_stop_index(count: number, key: string): boolean {
  const num = parse_finite_number(key)
  return (
    num !== undefined && Number.isInteger(num) && num >= 0 && num < count
  )
}

function matches_axis_stops(
  stops: readonly string[],
  key: string,
): boolean {
  return (
    matches_label_list(stops, key) || matches_stop_index(stops.length, key)
  )
}

function numeric_ticks(ticks: readonly AxisTickValue[]): number[] {
  const out: number[] = []
  for (const tick of ticks) {
    if (typeof tick === 'number' && Number.isFinite(tick)) out.push(tick)
  }
  return out
}

function within_bounds(value: number, a: number, b: number): boolean {
  const lo = Math.min(a, b)
  const hi = Math.max(a, b)
  return value >= lo && value <= hi
}

function matches_numeric_ticks(
  ticks: readonly AxisTickValue[],
  key: string,
): boolean {
  const num = parse_finite_number(key)
  if (num === undefined) return false
  const nums = numeric_ticks(ticks)
  if (nums.length === 0) return false
  return within_bounds(num, Math.min(...nums), Math.max(...nums))
}

function matches_explicit_ticks(
  ticks: readonly AxisTickValue[],
  labels: readonly string[] | undefined,
  key: string,
): boolean {
  if (ticks.some((tick) => String(tick) === key)) return true
  if (matches_label_list(labels, key)) return true
  return matches_numeric_ticks(ticks, key)
}

function matches_numeric_range(
  from: number,
  to: number,
  labels: readonly string[] | undefined,
  key: string,
): boolean {
  const num = parse_finite_number(key)
  if (num !== undefined && within_bounds(num, from, to)) return true
  return matches_label_list(labels, key)
}

function matches_range_or_bare(
  node: ResolvedShapeNode,
  key: string,
): boolean {
  if (node.from !== undefined && node.to !== undefined) {
    return matches_numeric_range(node.from, node.to, node.labels, key)
  }
  return parse_finite_number(key) !== undefined
}

/**
 * Returns `true` when `key` (the `#<key>` suffix on an endpoint or relative
 * anchor) addresses a valid tick, stop, index, or in-range numeric point on
 * `node`.
 */
export function isAxisPointValid(
  node: ResolvedShapeNode,
  key: string,
): boolean {
  if (node.stops && node.stops.length > 0) {
    return matches_axis_stops(node.stops, key)
  }
  if (node.ticks && node.ticks.length > 0) {
    return matches_explicit_ticks(node.ticks, node.labels, key)
  }
  return matches_range_or_bare(node, key)
}

function collect_tick_or_label_candidates(
  node: ResolvedShapeNode,
): string[] {
  if (node.ticks && node.ticks.length > 0) return node.ticks.map(String)
  return node.labels ? [...node.labels] : []
}

function collect_axis_candidates(node: ResolvedShapeNode): string[] {
  if (node.stops && node.stops.length > 0) {
    return node.stops.map(slugifyAxisStop)
  }
  return collect_tick_or_label_candidates(node)
}

function build_axis_hint(
  node: ResolvedShapeNode,
  suggestion: string | undefined,
): string {
  if (suggestion) return `did you mean '${suggestion}'?`
  if (node.from !== undefined && node.to !== undefined) {
    const lo = Math.min(node.from, node.to)
    const hi = Math.max(node.from, node.to)
    return `expected a value between ${lo} and ${hi}, or a cardinal side (n, e, s, w)`
  }
  return 'expected a valid axis stop/tick key or cardinal side (n, e, s, w)'
}

/**
 * Emits `LF2004` when an endpoint or relative anchor references an invalid
 * `#<key>` attachment on an `axis` node.
 */
export function emitInvalidAxisPoint(
  diagnostics: Diagnostic[],
  raw: string,
  base: string,
  key: string,
  node: ResolvedShapeNode,
  span?: Span,
): void {
  const candidates = collect_axis_candidates(node)
  const suggestion = findClosest(key, candidates)
  const fix =
    suggestion && span
      ? {
          message: `replace '${raw}' with '${base}#${suggestion}'`,
          span,
          replacement: `${base}#${suggestion}`,
        }
      : undefined
  diagnostics.push({
    code: 'LF2004',
    severity: 'error',
    message: `invalid axis point '${key}' on axis '${node.scopedId}'`,
    span,
    hint: build_axis_hint(node, suggestion),
    fix,
  })
}
