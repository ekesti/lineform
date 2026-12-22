/**
 * Zero-bundle pluggable `icon=` / `art=` SVG asset resolution, safe
 * `@symbol` fallback, and non-overlapping inline slot placement inside any
 * 2D or isometric plane.
 */

import { isSafeSvgPath, isSafeViewBox } from '../ir'
import type {
  AssetResolver,
  PlannedPart,
  Rect,
  SvgAsset,
  SymbolDef,
} from '../ir'
import { estimateTextWidthPx } from '../route/geom'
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

/**
 * Non-overlapping icon and text slot placement computed by
 * {@link computeIconSlot}.
 */
export interface IconSlot {
  readonly iconRect: Rect
  readonly textRect?: Rect
  readonly textAlign?: 'start' | 'center' | 'end'
  readonly noteCentered?: boolean
}

/**
 * Horizontal gap (in SVG pixels) between an inline `icon=` and its adjacent
 * primary label.
 */
export const ICON_GAP = 6

const DEFAULT_VIEW_BOX = '0 0 24 24'
const DEFAULT_LABEL_FONT_SIZE = 13.5
const DEFAULT_NOTE_FONT_SIZE = 11
const SVG_TAG_RE = /^<svg\b([^>]*)>([\s\S]*)<\/svg>$/i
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

function build_tag_asset(
  attrs: string,
  body: string,
): ResolvedSvgAsset | undefined {
  const trimmedBody = body.trim()
  if (trimmedBody.length === 0) return undefined
  return { viewBox: extract_svg_view_box(attrs), body: trimmedBody }
}

const SELF_CLOSING_SVG_RE = /^<svg\b[^>]*\/>$/i

function parse_svg_element(trimmed: string): ResolvedSvgAsset | undefined {
  const full = SVG_TAG_RE.exec(trimmed)
  if (full) return build_tag_asset(full[1] ?? '', full[2] ?? '')
  return { viewBox: DEFAULT_VIEW_BOX, body: trimmed }
}

function parse_string_asset(raw: string): ResolvedSvgAsset | undefined {
  const trimmed = raw.trim()
  if (trimmed.length === 0 || SELF_CLOSING_SVG_RE.test(trimmed)) {
    return undefined
  }
  return parse_svg_element(trimmed)
}

function normalize_svg_asset(
  asset: SvgAsset | undefined,
): ResolvedSvgAsset | undefined {
  if (asset === undefined) return undefined
  if (typeof asset === 'string') return parse_string_asset(asset)
  const body = asset.body.trim()
  if (body.length === 0) return undefined
  return { viewBox: valid_view_box(asset.viewBox), body }
}

function valid_view_box(viewBox: string | undefined): string {
  return viewBox && isSafeViewBox(viewBox)
    ? viewBox.trim()
    : DEFAULT_VIEW_BOX
}

function valid_symbol_path(sym: SymbolDef | undefined): string | undefined {
  const path = sym ? sym.path.trim() : ''
  return path.length > 0 && isSafeSvgPath(path) ? path : undefined
}

function resolve_symbol_fallback(
  name: string,
  symbols: Readonly<Record<string, SymbolDef>> | undefined,
): ResolvedSvgAsset | undefined {
  if (!symbols || !Object.hasOwn(symbols, name)) return undefined
  const sym = symbols[name]
  const path = valid_symbol_path(sym)
  if (!sym || !path) return undefined
  return {
    viewBox: valid_view_box(sym.viewBox),
    body: `<path class="lf-symbol-path" d="${escapeXml(path)}" />`,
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
 * falls back to safe pure-DSL `@symbol` definitions on the scene. Returns
 * `undefined` when unresolved or empty so nothing is emitted.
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
  if (rect.w <= 0 || rect.h <= 0 || asset.body.length === 0) return ''
  return `<svg class="${className}" x="${fmt(rect.x)}" y="${fmt(rect.y)}" width="${fmt(rect.w)}" height="${fmt(rect.h)}" viewBox="${escapeXml(asset.viewBox)}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${asset.body}</svg>`
}

/**
 * Computes the padded inner content box of a part.
 */
export function computeContentRect(part: PlannedPart, pad = 6): Rect {
  const { x, y, w, h } = part.rect
  const px = Math.min(pad, Math.max(2, w * 0.12))
  const py = Math.min(pad, Math.max(2, h * 0.12))
  return {
    x: x + px,
    y: y + py,
    w: Math.max(8, w - px * 2),
    h: Math.max(8, h - py * 2),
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

function max_line_width(
  lines: readonly string[],
  fontSize: number,
  mono: boolean,
): number {
  let maxW = 0
  for (const line of lines) {
    maxW = Math.max(maxW, estimateTextWidthPx(line, fontSize, mono))
  }
  return maxW
}

function resolve_label_lines(part: PlannedPart): readonly string[] {
  if (part.textFit?.labelLines) return part.textFit.labelLines
  return part.label ? part.label.split('\n') : []
}

function clamp_single_line_width(
  rawW: number,
  maxW: number | undefined,
  lineCount: number,
): number {
  return maxW !== undefined && lineCount === 1 ? Math.min(rawW, maxW) : rawW
}

function estimate_inline_text_width(
  part: PlannedPart,
  labelLines: readonly string[],
  noteLines: readonly string[],
  noteCentered: boolean,
): number {
  const labelFontSize = part.textFit?.fontSize ?? DEFAULT_LABEL_FONT_SIZE
  const rawLabelW = max_line_width(
    labelLines,
    labelFontSize,
    Boolean(part.mono),
  )
  const labelW = clamp_single_line_width(
    rawLabelW,
    part.textFit?.maxTextWidth,
    labelLines.length,
  )
  if (noteCentered) return labelW
  const noteW = max_line_width(noteLines, DEFAULT_NOTE_FONT_SIZE, false)
  return Math.max(labelW, noteW)
}

function inline_vertical_metrics(
  boxH: number,
  lineHeightOverride: number | undefined,
  divider: boolean,
): {
  readonly labelLh: number
  readonly noteLh: number
  readonly gap: number
} {
  const base =
    boxH <= 34
      ? { labelLh: 13, noteLh: 11, gap: 1 }
      : { labelLh: 16, noteLh: 13, gap: 2 }
  return {
    labelLh: lineHeightOverride ?? base.labelLh,
    noteLh: base.noteLh,
    gap: divider ? Math.max(base.gap, 9) : base.gap,
  }
}

function compute_primary_label_y(
  part: PlannedPart,
  box: Rect,
  labelCount: number,
  noteCount: number,
): number {
  const centerY = box.y + box.h / 2
  if (labelCount === 0 || noteCount === 0) return centerY
  const { labelLh, noteLh, gap } = inline_vertical_metrics(
    box.h,
    part.textFit?.lineHeight,
    Boolean(part.divider),
  )
  const labelH = labelCount * labelLh
  const totalH = labelH + gap + noteCount * noteLh
  return centerY - totalH / 2 + labelH / 2
}

function resolve_inline_start_x(
  part: PlannedPart,
  content: Rect,
  totalW: number,
): number {
  if (part.align === 'start') return content.x
  if (part.align === 'end') {
    return Math.max(content.x, content.x + content.w - totalW)
  }
  return Math.max(content.x, content.x + (content.w - totalW) / 2)
}

function cap_icon_for_note(
  size: number,
  boxH: number,
  hasBoth: boolean,
): number {
  if (!hasBoth) return size
  return Math.min(size, boxH <= 34 ? 13 : 16)
}

function should_center_note(part: PlannedPart, hasBoth: boolean): boolean {
  return hasBoth && part.align !== 'start' && part.align !== 'end'
}

function compute_inline_icon_slot(
  part: PlannedPart,
  content: Rect,
  rawSize: number,
): IconSlot {
  const labelLines = resolve_label_lines(part)
  const noteLines = part.sub ? part.sub.split('\n') : []
  const hasBoth = labelLines.length > 0 && noteLines.length > 0
  const noteCentered = should_center_note(part, hasBoth)
  const size = cap_icon_for_note(rawSize, content.h, hasBoth)
  const textW = estimate_inline_text_width(
    part,
    labelLines,
    noteLines,
    noteCentered,
  )
  const totalW = size + ICON_GAP + textW
  const iconX = resolve_inline_start_x(part, content, totalW)
  const primaryY = compute_primary_label_y(
    part,
    content,
    labelLines.length,
    noteLines.length,
  )
  const iconY = Math.max(
    content.y,
    Math.min(content.y + content.h - size, primaryY - size / 2),
  )
  const textX = iconX + size + ICON_GAP
  return {
    iconRect: { x: iconX, y: iconY, w: size, h: size },
    textRect: {
      x: textX,
      y: content.y,
      w: Math.max(12, content.x + content.w - textX),
      h: content.h,
    },
    textAlign: 'start',
    noteCentered,
  }
}

function compute_slab_edge_icon_slot(part: PlannedPart): IconSlot {
  const blockH = part.sub ? 30 : 18
  const y = part.rect.y + part.rect.h - blockH - 4
  const size = 14
  const strip: Rect = {
    x: part.rect.x + 10,
    y,
    w: part.rect.w - 20,
    h: blockH,
  }
  const labelLines = resolve_label_lines(part)
  const noteLines = part.sub ? part.sub.split('\n') : []
  const primaryY = compute_primary_label_y(
    part,
    strip,
    labelLines.length,
    noteLines.length,
  )
  const iconX = part.rect.x + 10
  const textX = iconX + size + ICON_GAP
  return {
    iconRect: { x: iconX, y: primaryY - size / 2, w: size, h: size },
    textRect: {
      x: textX,
      y,
      w: Math.max(16, part.rect.x + part.rect.w - 10 - textX),
      h: blockH,
    },
    textAlign: 'start',
  }
}

/**
 * Computes non-overlapping icon and text slots for a part carrying a
 * resolved `icon=`. When both icon and label are present, places the icon
 * on the left and starts the label cleanly to the right
 * (`text-anchor="start"`) as a centered inline pair so icon and text never
 * collide.
 */
export function computeIconSlot(
  part: PlannedPart,
  hasText: boolean,
  isoSlabLabel: boolean,
): IconSlot {
  const content = computeContentRect(part, 6)
  if (!hasText) return { iconRect: compute_icon_only_rect(content) }
  if (isoSlabLabel) return compute_slab_edge_icon_slot(part)
  const size = Math.min(16, Math.max(12, content.h - 4))
  return compute_inline_icon_slot(part, content, size)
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
 * part, cleanly avoiding optional labels.
 */
export function computeArtRect(
  part: PlannedPart,
  isoSlabLabel: boolean,
): Rect {
  const content = computeContentRect(part, 8)
  return inset_art_for_caption(content, part, isoSlabLabel)
}
