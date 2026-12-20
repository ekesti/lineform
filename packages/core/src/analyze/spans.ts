/**
 * Weak-keyed side-table storing exact sub-field source spans for parsed
 * spec objects without mutating or polluting the canonical IR schema.
 */

import type { Span } from '#src/ir/index.ts'

const subSpanMap = new WeakMap<object, Map<string, Span>>()

/**
 * Records a named sub-span (such as `'from'`, `'to'`, `'layer'`, or `'id'`)
 * associated with a parsed IR spec object.
 */
export function setSubSpan(target: object, key: string, span: Span): void {
  let table = subSpanMap.get(target)
  if (!table) {
    table = new Map<string, Span>()
    subSpanMap.set(target, table)
  }
  table.set(key, span)
}

/**
 * Retrieves a recorded sub-span for a parsed IR spec object, falling back
 * to `fallback` when unavailable.
 */
export function getSubSpan(
  target: object,
  key: string,
  fallback?: Span,
): Span | undefined {
  return subSpanMap.get(target)?.get(key) ?? fallback
}
