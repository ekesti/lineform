/**
 * Zero-bundle pluggable `icon=` / `art=` SVG asset resolution, safe
 * `@symbol` fallback, and optical slot placement inside any 2D or isometric
 * plane.
 */

import { isSafeSvgPath, isSafeViewBox } from '../ir'
import type {
  AssetResolver,
  PlannedPart,
  Rect,
  SvgAsset,
  SymbolDef,
} from '../ir'
import { escapeXml, fmt } from './escape'

/**
 * Normalized SVG payload ready for embedding inside a nested `<svg>`
 * viewport.
 */
export interface ResolvedSvgAsset {
  readonly viewBox: string
  readonly body: string
}

/**
 * Host asset resolvers threaded from {@link RenderOptions}.
 */
export interface AssetResolvers {
  readonly icons?: AssetResolver
  readonly art?: AssetResolver
}

const DEFAULT_VIEW_BOX = '0 0 24 24'
const SVG_TAG_RE = /^<svg\b([^>]*)>([\s\S]*)<\/svg>$/i
const SELF_CLOSING_SVG_RE = /^<svg\b([^>]*)\/>$/i
const VIEW_BOX_ATTR_RE = /\bviewBox\s*=\s*(?:"([^"]*)"|'([^']*)')/i
const WIDTH_ATTR_RE =
  /\bwidth\s*=\s*(?:"([\d.]+)(?:px)?"|'([\d.]+)(?:px)?')/i
const HEIGHT_ATTR_RE =
  /\bheight\s*=\s*(?:"([\d.]+)(?:px)?"|'([\d.]+)(?:px)?')/i

function lookup_resolver(
  resolver: AssetResolver | undefined,
  name: string,
): SvgAsset | undefined {
  if (!resolver) return undefined
  if (typeof resolver === 'function') return resolver(name)
  return Object.hasOwn(resolver, name) ? resolver[name] : undefined
}

function match_group(match: RegExpExecArray | null): string | undefined {
  if (!match) return undefined
  return match[1] ?? match[2]
}

function read_numeric_attr(attrs: string, re: RegExp): number | undefined {
  const raw = match_group(re.exec(attrs))
  if (!raw) return undefined
  const num = Number(raw)
  return Number.isFinite(num) && num > 0 ? num : undefined
}

function extract_svg_view_box(attrs: string): string {
  const rawVb = match_group(VIEW_BOX_ATTR_RE.exec(attrs))
  if (rawVb && isSafeViewBox(rawVb)) return rawVb.trim()
  const w = read_numeric_attr(attrs, WIDTH_ATTR_RE)
  const h = read_numeric_attr(attrs, HEIGHT_ATTR_RE)
  return w !== undefined && h !== undefined
    ? `0 0 ${fmt(w)} ${fmt(h)}`
    : DEFAULT_VIEW_BOX
}

function build_tag_asset(attrs: string, body: string): ResolvedSvgAsset {
  return { viewBox: extract_svg_view_box(attrs), body: body.trim() }
}

function parse_full_svg_tag(trimmed: string): ResolvedSvgAsset | undefined {
  const full = SVG_TAG_RE.exec(trimmed)
  return full ? build_tag_asset(full[1] ?? '', full[2] ?? '') : undefined
}

function parse_svg_tag(trimmed: string): ResolvedSvgAsset | undefined {
  const full = parse_full_svg_tag(trimmed)
  if (full) return full
  const selfClosing = SELF_CLOSING_SVG_RE.exec(trimmed)
  return selfClosing ? build_tag_asset(selfClosing[1] ?? '', '') : undefined
}

function parse_string_asset(raw: string): ResolvedSvgAsset | undefined {
  const trimmed = raw.trim()
  if (trimmed.length === 0) return undefined
  return (
    parse_svg_tag(trimmed) ?? { viewBox: DEFAULT_VIEW_BOX, body: trimmed }
  )
}

function normalize_svg_asset(
  asset: SvgAsset | undefined,
): ResolvedSvgAsset | undefined {
  if (asset === undefined) return undefined
  if (typeof asset === 'string') return parse_string_asset(asset)
  const viewBox =
    asset.viewBox && isSafeViewBox(asset.viewBox)
      ? asset.viewBox.trim()
      : DEFAULT_VIEW_BOX
  return { viewBox, body: asset.body }
}

function valid_view_box(viewBox: string | undefined): string {
  return viewBox && isSafeViewBox(viewBox)
    ? viewBox.trim()
    : DEFAULT_VIEW_BOX
}

function resolve_symbol_fallback(
  name: string,
  symbols: Readonly<Record<string, SymbolDef>> | undefined,
): ResolvedSvgAsset | undefined {
  if (!symbols || !Object.hasOwn(symbols, name)) return undefined
  const sym = symbols[name]
  if (!sym || !isSafeSvgPath(sym.path)) return undefined
  return {
    viewBox: valid_view_box(sym.viewBox),
    body: `<path class="lf-symbol-path" d="${escapeXml(sym.path.trim())}" />`,
  }
}

function lookup_host_asset(
  name: string,
  kind: 'icon' | 'art',
  resolvers: AssetResolvers | undefined,
): SvgAsset | undefined {
  if (!resolvers) return undefined
  if (kind === 'icon') return lookup_resolver(resolvers.icons, name)
  return (
    lookup_resolver(resolvers.art, name) ??
    lookup_resolver(resolvers.icons, name)
  )
}

/**
 * Resolves an `icon` or `art` key through host resolvers first and then
 * falls back to safe pure-DSL `@symbol` definitions on the scene.
 */
export function resolveSvgAsset(
  name: string | undefined,
  kind: 'icon' | 'art',
  resolvers: AssetResolvers | undefined,
  symbols: Readonly<Record<string, SymbolDef>> | undefined,
): ResolvedSvgAsset | undefined {
  if (!name) return undefined
  const host = normalize_svg_asset(lookup_host_asset(name, kind, resolvers))
  if (host) return host
  return resolve_symbol_fallback(name, symbols)
}

/**
 * Renders a resolved SVG asset inside a nested `<svg>` element so it scales
 * crisply, inherits `currentColor`, and projects automatically inside
 * `wrapIsoPlane(...)`.
 */
export function renderSvgAsset(
  asset: ResolvedSvgAsset,
  rect: Rect,
  className: string,
): string {
  if (rect.w <= 0 || rect.h <= 0) return ''
  return `<svg class="${className}" x="${fmt(rect.x)}" y="${fmt(rect.y)}" width="${fmt(rect.w)}" height="${fmt(rect.h)}" viewBox="${escapeXml(asset.viewBox)}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${asset.body}</svg>`
}

/**
 * Height (in SVG pixels) of the `chrome=window` titlebar header strip.
 */
export const CHROME_HEADER_H = 22

/**
 * Returns `true` when `part` renders a `chrome=window` titlebar strip.
 */
export function hasWindowChrome(part: PlannedPart): boolean {
  return part.chrome === 'window' && part.rect.h >= 32
}

/**
 * Computes the padded inner content box of a part, inset below any
 * `chrome=window` titlebar.
 */
export function computeContentRect(part: PlannedPart, pad = 6): Rect {
  const { x, y, w, h } = part.rect
  const topOffset = hasWindowChrome(part) ? CHROME_HEADER_H : 0
  const px = Math.min(pad, Math.max(2, w * 0.12))
  const py = Math.min(pad, Math.max(2, (h - topOffset) * 0.12))
  return {
    x: x + px,
    y: y + topOffset + py,
    w: Math.max(8, w - px * 2),
    h: Math.max(8, h - topOffset - py * 2),
  }
}

function center_square_rect(rect: Rect, size: number): Rect {
  return {
    x: rect.x + (rect.w - size) / 2,
    y: rect.y + (rect.h - size) / 2,
    w: size,
    h: size,
  }
}

function compute_icon_only_rect(rect: Rect): Rect {
  const side = Math.min(rect.w, rect.h)
  const size = Math.min(28, Math.max(14, Math.min(side, side * 0.56)))
  return center_square_rect(rect, size)
}

function compute_stacked_icon_slot(rect: Rect): {
  readonly iconRect: Rect
  readonly textRect: Rect
} {
  const size = Math.min(18, Math.max(14, rect.h * 0.3))
  const iconY = rect.y + 4
  const iconRect: Rect = {
    x: rect.x + (rect.w - size) / 2,
    y: iconY,
    w: size,
    h: size,
  }
  const textTop = iconY + size + 4
  const textRect: Rect = {
    x: rect.x,
    y: textTop,
    w: rect.w,
    h: Math.max(12, rect.y + rect.h - textTop),
  }
  return { iconRect, textRect }
}

function compute_inline_icon_slot(
  rect: Rect,
  size: number,
): { readonly iconRect: Rect; readonly textRect: Rect } {
  const gap = 6
  const ix = rect.x + 4
  const iconRect: Rect = {
    x: ix,
    y: rect.y + (rect.h - size) / 2,
    w: size,
    h: size,
  }
  const shift = size + gap + 2
  const textRect: Rect = {
    x: rect.x + shift,
    y: rect.y,
    w: Math.max(12, rect.w - shift),
    h: rect.h,
  }
  return { iconRect, textRect }
}

function compute_slab_edge_icon_slot(part: PlannedPart): {
  readonly iconRect: Rect
  readonly textRect: Rect
} {
  const blockH = part.sub ? 30 : 18
  const y = part.rect.y + part.rect.h - blockH - 4
  const size = 14
  const iconRect: Rect = {
    x: part.rect.x + 10,
    y: y + (blockH - size) / 2,
    w: size,
    h: size,
  }
  const textRect: Rect = {
    x: part.rect.x + 10 + size + 5,
    y,
    w: Math.max(16, part.rect.w - 20 - size - 5),
    h: blockH,
  }
  return { iconRect, textRect }
}

/**
 * Computes non-overlapping icon and text slots for a part carrying a
 * resolved `icon=`.
 */
export function computeIconSlot(
  part: PlannedPart,
  hasText: boolean,
  isoSlabLabel: boolean,
): { readonly iconRect: Rect; readonly textRect?: Rect } {
  const content = computeContentRect(part, 6)
  if (!hasText) return { iconRect: compute_icon_only_rect(content) }
  if (isoSlabLabel) return compute_slab_edge_icon_slot(part)
  if (content.h >= 54 && content.w <= content.h * 1.35) {
    return compute_stacked_icon_slot(content)
  }
  const size = Math.min(16, Math.max(12, content.h - 4))
  return compute_inline_icon_slot(content, size)
}

function has_part_caption(part: PlannedPart): boolean {
  return Boolean(part.label ?? part.sub)
}

function inset_art_for_caption(
  content: Rect,
  part: PlannedPart,
  isoSlabLabel: boolean,
): Rect {
  const reserve = 20
  if (isoSlabLabel && content.h >= reserve + 20) {
    return { ...content, h: content.h - reserve }
  }
  if (has_part_caption(part) && content.h >= reserve + 24) {
    return { ...content, y: content.y + reserve, h: content.h - reserve }
  }
  return content
}

/**
 * Computes the padded inner rectangle for an `art=` SVG graphic inside a
 * part, cleanly avoiding `chrome=window` titlebars and optional labels.
 */
export function computeArtRect(
  part: PlannedPart,
  isoSlabLabel: boolean,
): Rect {
  const content = computeContentRect(part, 8)
  if (hasWindowChrome(part)) return content
  return inset_art_for_caption(content, part, isoSlabLabel)
}
