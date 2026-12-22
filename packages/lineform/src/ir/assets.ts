/**
 * Pluggable SVG asset types (`SvgAsset`, `AssetResolver`) and safe pure-DSL
 * `@symbol` path/viewBox validators.
 */

import type { Span } from './span'

/**
 * Safe pure-DSL inline vector glyph declared via `@symbol <name> path="..."
 * [view_box="..."]`.
 */
export interface SymbolDef {
  readonly name: string
  readonly path: string
  readonly viewBox?: string
  readonly span?: Span
}

/**
 * Pluggable SVG asset injected by host applications via `icons` or `art`
 * options on `render()` / `compile()`. Either raw SVG markup or a
 * structured `{ viewBox?, body }` object.
 */
export type SvgAsset =
  | string
  | { readonly viewBox?: string; readonly body: string }

/**
 * Static map or dynamic resolver callback mapping an `icon=` / `art=` key
 * to an {@link SvgAsset}.
 */
export type AssetResolver =
  | Readonly<Record<string, SvgAsset>>
  | ((name: string) => SvgAsset | undefined)

const SAFE_SVG_PATH_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9.,+\-\s]+$/
const SAFE_VIEW_BOX_RE =
  /^\s*-?\d+(?:\.\d+)?(?:[\s,]+-?\d+(?:\.\d+)?){3}\s*$/

/**
 * Returns `true` when `path` is a non-empty SVG `<path d="...">` command
 * string containing only standard path commands, numbers, and separators
 * (never raw XML).
 */
export function isSafeSvgPath(path: string): boolean {
  const trimmed = path.trim()
  return trimmed.length > 0 && SAFE_SVG_PATH_RE.test(trimmed)
}

/**
 * Returns `true` when `viewBox` is a valid four-number SVG `viewBox`
 * attribute (e.g. `"0 0 24 24"`).
 */
export function isSafeViewBox(viewBox: string): boolean {
  return SAFE_VIEW_BOX_RE.test(viewBox)
}
