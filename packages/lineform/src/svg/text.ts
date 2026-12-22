/**
 * Balanced centered typography, multi-line `<tspan>` layout, shape-specific
 * optical centering, window titlebar labels, label/sub hairline dividers,
 * monospace overrides, link cues, and node micro-badge pills.
 */

import type {
  Align,
  Fill,
  PlannedPart,
  PlannedPartTextFit,
  Rect,
} from '../ir'
import { badgeWidthPx } from '../route/geom'
import { CHROME_HEADER_H, hasWindowChrome } from './assets'
import { escapeXml, fmt, formatAttrs } from './escape'

const PATTERN_FILLS = new Set<Fill>([
  'hatch',
  'dots',
  'grid',
  'accent',
  'lines',
])

function has_pattern_fill(fill: Fill): boolean {
  return PATTERN_FILLS.has(fill)
}

interface _TextBox {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly centerY: number
}

interface _TypographyMetrics {
  readonly labelLh: number
  readonly noteLh: number
  readonly gap: number
}

function split_lines(text: string | undefined): readonly string[] {
  return text ? text.split('\n') : []
}

function store_cap_ry(h: number): number {
  return Math.min(10, Math.max(4, h * 0.14))
}

function compute_bus_text_box(rect: Rect): _TextBox {
  const reserve = rect.w >= 32 && rect.h >= 12 ? 24 : 0
  const w = Math.max(12, rect.w - reserve)
  return {
    x: rect.x,
    y: rect.y,
    w,
    h: rect.h,
    centerY: rect.y + rect.h / 2,
  }
}

function compute_chip_text_box(rect: Rect): _TextBox {
  const x = rect.x + 8
  const w = Math.max(12, rect.w - 16)
  return { x, y: rect.y, w, h: rect.h, centerY: rect.y + rect.h / 2 }
}

function compute_store_text_box(rect: Rect): _TextBox {
  const ry = store_cap_ry(rect.h)
  const centerY = rect.y + ry + (rect.h - ry) / 2
  return {
    x: rect.x + 6,
    y: rect.y + ry,
    w: Math.max(12, rect.w - 12),
    h: Math.max(10, rect.h - ry),
    centerY,
  }
}

function compute_cards_text_box(rect: Rect): _TextBox {
  const inset = 6
  const w = Math.max(12, rect.w - inset)
  const h = Math.max(12, rect.h - inset)
  return {
    x: rect.x,
    y: rect.y + inset,
    w,
    h,
    centerY: rect.y + inset + h / 2,
  }
}

function compute_plate_text_box(rect: Rect, noted: boolean): _TextBox {
  const blockH = noted ? 30 : 18
  const y = rect.y + rect.h - blockH - 4
  return {
    x: rect.x + 10,
    y,
    w: Math.max(16, rect.w - 20),
    h: blockH,
    centerY: y + blockH / 2,
  }
}

const SHAPE_TEXT_BOX: Readonly<
  Partial<Record<PlannedPart['shape'], (rect: Rect) => _TextBox>>
> = {
  store: compute_store_text_box,
  bus: compute_bus_text_box,
  chip: compute_chip_text_box,
  cards: compute_cards_text_box,
}

function default_text_box(rect: Rect): _TextBox {
  return {
    x: rect.x + 6,
    y: rect.y + 4,
    w: Math.max(12, rect.w - 12),
    h: Math.max(10, rect.h - 8),
    centerY: rect.y + rect.h / 2,
  }
}

function to_text_box(rect: Rect): _TextBox {
  return {
    x: rect.x,
    y: rect.y,
    w: rect.w,
    h: rect.h,
    centerY: rect.y + rect.h / 2,
  }
}

function resolve_shape_box_builder(
  part: PlannedPart,
): ((rect: Rect) => _TextBox) | undefined {
  if (part.shape === 'store' && part.plane) return undefined
  return SHAPE_TEXT_BOX[part.shape]
}

function uses_slab_edge_label(
  part: PlannedPart,
  isoSlabLabel: boolean,
): boolean {
  return isoSlabLabel || is_iso_plate(part)
}

function compute_text_box(
  part: PlannedPart,
  isoSlabLabel = false,
): _TextBox {
  if (uses_slab_edge_label(part, isoSlabLabel)) {
    return compute_plate_text_box(part.rect, Boolean(part.sub))
  }
  const builder = resolve_shape_box_builder(part)
  return builder ? builder(part.rect) : default_text_box(part.rect)
}

function is_iso_plate(part: PlannedPart): boolean {
  return part.shape === 'plate' && Boolean(part.plane)
}

const EXPLICIT_ALIGN: Readonly<
  Partial<Record<Align, 'start' | 'center' | 'end'>>
> = {
  start: 'start',
  center: 'center',
  end: 'end',
}

function resolve_align(
  part: PlannedPart,
  isoSlabLabel = false,
): 'start' | 'center' | 'end' {
  const explicit = part.align ? EXPLICIT_ALIGN[part.align] : undefined
  if (explicit) return explicit
  return uses_slab_edge_label(part, isoSlabLabel) ? 'start' : 'center'
}

function resolve_anchor_x(
  box: _TextBox,
  align: 'start' | 'center' | 'end',
): { readonly x: number; readonly anchor: 'start' | 'middle' | 'end' } {
  if (align === 'start') return { x: box.x + 4, anchor: 'start' }
  if (align === 'end') return { x: box.x + box.w - 4, anchor: 'end' }
  return { x: box.x + box.w / 2, anchor: 'middle' }
}

function base_metrics(boxH: number, hasBoth: boolean): _TypographyMetrics {
  return hasBoth && boxH <= 34
    ? { labelLh: 13, noteLh: 11, gap: 1 }
    : { labelLh: 16, noteLh: 13, gap: 2 }
}

function resolve_metrics(
  boxH: number,
  hasBoth: boolean,
  divider = false,
): _TypographyMetrics {
  const base = base_metrics(boxH, hasBoth)
  return divider && hasBoth ? { ...base, gap: Math.max(base.gap, 9) } : base
}

function render_lines_content(
  lines: readonly string[],
  x: number,
  lh: number,
): string {
  if (lines.length <= 1) return escapeXml(lines[0] ?? '')
  const sx = fmt(x)
  const step = fmt(lh)
  return lines
    .map(
      (line, idx) =>
        `<tspan x="${sx}" dy="${idx === 0 ? '0' : step}">${escapeXml(line)}</tspan>`,
    )
    .join('')
}

/**
 * Options for {@link renderGlyphText}, the unified single-element SVG
 * `<text>` renderer with glyph-boundary `.lf-halo` (`paint-order: stroke
 * fill`).
 */
export interface GlyphTextOptions {
  readonly text: string | readonly string[]
  readonly x: number
  readonly y: number
  readonly className: string
  readonly anchor?: 'start' | 'middle' | 'end'
  readonly lineHeight?: number
  readonly fontSize?: number
  readonly textLength?: number
  readonly transform?: string
  readonly halo?: boolean
}

function to_lines(text: string | readonly string[]): readonly string[] {
  return typeof text === 'string' ? [text] : text
}

function glyph_text_class(
  className: string,
  anchor: 'start' | 'middle' | 'end' | undefined,
  halo: boolean,
): string {
  const parts = [className]
  if (anchor === 'middle') parts.push('is-center')
  if (halo) parts.push('lf-halo')
  return parts.join(' ')
}

function explicit_anchor(
  anchor: 'start' | 'middle' | 'end' | undefined,
): 'start' | 'end' | undefined {
  return anchor === 'start' || anchor === 'end' ? anchor : undefined
}

function glyph_style_attr(
  fontSize: number | undefined,
): string | undefined {
  return fontSize === undefined ? undefined : `font-size:${fmt(fontSize)}px`
}

function text_length_attrs(
  textLength: number | undefined,
  lineCount: number,
): { readonly textLength?: string; readonly lengthAdjust?: string } {
  if (textLength === undefined || lineCount !== 1) return {}
  return { textLength: fmt(textLength), lengthAdjust: 'spacingAndGlyphs' }
}

/**
 * Renders a single-line or multi-line (`<tspan>`) SVG `<text>` element
 * using the unified glyph-boundary `.lf-halo` knockout (`paint-order:
 * stroke fill`) by default (`halo: true`).
 */
export function renderGlyphText(options: GlyphTextOptions): string {
  const lines = to_lines(options.text)
  if (lines.length === 0) return ''
  const halo = options.halo ?? true
  const lenAttrs = text_length_attrs(options.textLength, lines.length)
  const attrs = formatAttrs({
    'class': glyph_text_class(options.className, options.anchor, halo),
    'x': fmt(options.x),
    'y': fmt(options.y),
    'text-anchor': explicit_anchor(options.anchor),
    'style': glyph_style_attr(options.fontSize),
    ...lenAttrs,
    'transform': options.transform,
  })
  const inner = render_lines_content(
    lines,
    options.x,
    options.lineHeight ?? 14,
  )
  return `<text${attrs}>${inner}</text>`
}

interface _TextLayout {
  readonly labelLines: readonly string[]
  readonly noteLines: readonly string[]
  readonly metrics: _TypographyMetrics
  readonly labelFirstY: number
  readonly noteFirstY: number
  readonly dividerY?: number
}

function apply_line_height_override(
  base: _TypographyMetrics,
  lineHeight: number | undefined,
): _TypographyMetrics {
  return lineHeight === undefined ? base : { ...base, labelLh: lineHeight }
}

function resolve_label_lines(
  label: string | undefined,
  textFit?: PlannedPartTextFit,
): readonly string[] {
  return textFit?.labelLines ?? split_lines(label)
}

function compute_divider_y(
  topY: number,
  labelH: number,
  gap: number,
  enabled: boolean,
): number | undefined {
  return enabled ? topY + labelH + gap / 2 : undefined
}

function optional_divider_field(dividerY: number | undefined): {
  readonly dividerY?: number
} {
  return dividerY === undefined ? {} : { dividerY }
}

function has_both_lines(
  a: readonly string[],
  b: readonly string[],
): boolean {
  return a.length > 0 && b.length > 0
}

function compute_text_layout(
  label: string | undefined,
  note: string | undefined,
  boxH: number,
  centerY: number,
  textFit: PlannedPartTextFit | undefined,
  divider: boolean,
): _TextLayout {
  const labelLines = resolve_label_lines(label, textFit)
  const noteLines = split_lines(note)
  const hasBoth = has_both_lines(labelLines, noteLines)
  const metrics = apply_line_height_override(
    resolve_metrics(boxH, hasBoth, divider),
    textFit?.lineHeight,
  )
  const labelH = labelLines.length * metrics.labelLh
  const gap = hasBoth ? metrics.gap : 0
  const totalH = labelH + gap + noteLines.length * metrics.noteLh
  const topY = centerY - totalH / 2
  const dividerY = compute_divider_y(topY, labelH, gap, divider && hasBoth)
  return {
    labelLines,
    noteLines,
    metrics,
    labelFirstY: topY + metrics.labelLh / 2,
    noteFirstY: topY + labelH + gap + metrics.noteLh / 2,
    ...optional_divider_field(dividerY),
  }
}

function fit_glyph_overrides(textFit?: PlannedPartTextFit): {
  readonly fontSize?: number
  readonly textLength?: number
} {
  return {
    ...(textFit?.fontSize === undefined
      ? {}
      : { fontSize: textFit.fontSize }),
    ...(textFit?.maxTextWidth === undefined
      ? {}
      : { textLength: textFit.maxTextWidth }),
  }
}

function render_words_divider(
  box: _TextBox,
  dividerY: number | undefined,
): string {
  if (dividerY === undefined || box.w < 20) return ''
  const inset = Math.min(8, box.w * 0.1)
  return `<path class="lf-part-divider" d="M ${fmt(box.x + inset)} ${fmt(dividerY)} H ${fmt(box.x + box.w - inset)}" />`
}

/**
 * Optional typography modifiers passed to {@link renderWordsInBox}.
 */
export interface WordsRenderExtras {
  readonly mono?: boolean
  readonly divider?: boolean
}

function label_class_name(mono: boolean | undefined): string {
  return mono ? 'lf-label is-mono' : 'lf-label'
}

function has_divider_flag(extras: WordsRenderExtras | undefined): boolean {
  return Boolean(extras?.divider)
}

/**
 * Renders centered/aligned label & note text inside an explicit local box,
 * applying unified `.lf-halo` (`paint-order: stroke fill`) glyph-tight
 * halos only when `halo` is `true` (over patterned fills).
 */
export function renderWordsInBox(
  label: string | undefined,
  note: string | undefined,
  box: _TextBox,
  align: 'start' | 'center' | 'end',
  halo = false,
  textFit?: PlannedPartTextFit,
  extras?: WordsRenderExtras,
): string {
  if (!label && !note) return ''
  const layout = compute_text_layout(
    label,
    note,
    box.h,
    box.centerY,
    textFit,
    has_divider_flag(extras),
  )
  const { x, anchor } = resolve_anchor_x(box, align)
  const labelEl = renderGlyphText({
    text: layout.labelLines,
    x,
    y: layout.labelFirstY,
    lineHeight: layout.metrics.labelLh,
    className: label_class_name(extras?.mono),
    anchor,
    halo,
    ...fit_glyph_overrides(textFit),
  })
  const divEl = render_words_divider(box, layout.dividerY)
  const noteEl = renderGlyphText({
    text: layout.noteLines,
    x,
    y: layout.noteFirstY,
    lineHeight: layout.metrics.noteLh,
    className: 'lf-note',
    anchor,
    halo,
  })
  return `${labelEl}${divEl}${noteEl}`
}

function render_external_part_label(part: PlannedPart): string {
  const ext = part.textFit?.external
  if (!ext || !part.label) return ''
  return renderGlyphText({
    text: part.label.replace(/\s+/g, ' ').trim(),
    x: ext.at[0],
    y: ext.at[1],
    className: part.mono
      ? 'lf-label is-external is-mono'
      : 'lf-label is-external',
    anchor: ext.anchor,
    halo: true,
    ...fit_glyph_overrides(part.textFit),
  })
}

function render_window_header_label(part: PlannedPart): string {
  if (!part.label) return ''
  const { x, y, w } = part.rect
  const titleX = w >= 120 ? x + w / 2 : x + 36
  const anchor = w >= 120 ? 'middle' : 'start'
  return renderGlyphText({
    text: part.label.replace(/\s+/g, ' ').trim(),
    x: titleX,
    y: y + CHROME_HEADER_H / 2,
    className: part.mono
      ? 'lf-label lf-chrome-title is-mono'
      : 'lf-label lf-chrome-title',
    anchor,
    halo: false,
  })
}

function render_window_part_words(
  part: PlannedPart,
  boxOverride: Rect | undefined,
): string {
  const titleEl = render_window_header_label(part)
  if (!part.sub) return titleEl
  const bodyRect: Rect = boxOverride ?? {
    x: part.rect.x + 8,
    y: part.rect.y + CHROME_HEADER_H + 4,
    w: Math.max(12, part.rect.w - 16),
    h: Math.max(12, part.rect.h - CHROME_HEADER_H - 8),
  }
  const subEl = renderWordsInBox(
    undefined,
    part.sub,
    to_text_box(bodyRect),
    resolve_align(part, false),
    has_pattern_fill(part.fill),
  )
  return `${titleEl}${subEl}`
}

function is_small_state_circle(part: PlannedPart): boolean {
  return part.shape === 'circle' && part.state !== undefined
}

const STRUCTURED_SHAPES = new Set<PlannedPart['shape']>([
  'record',
  'packet',
  'axis',
])

function render_special_part_words(part: PlannedPart): string | undefined {
  if (STRUCTURED_SHAPES.has(part.shape)) return ''
  if (is_small_state_circle(part)) return ''
  if (part.textFit?.external) return render_external_part_label(part)
  return undefined
}

function render_art_caption_words(part: PlannedPart): string {
  const { x, y, w } = part.rect
  return renderWordsInBox(
    part.label,
    undefined,
    { x: x + 6, y: y + 4, w: Math.max(12, w - 12), h: 18, centerY: y + 13 },
    resolve_align(part, false),
    has_pattern_fill(part.fill),
    undefined,
    { mono: Boolean(part.mono) },
  )
}

function render_override_part_words(
  part: PlannedPart,
  isoSlabLabel: boolean,
  boxOverride: Rect | undefined,
  hasResolvedArt: boolean,
): string | undefined {
  if (isoSlabLabel) return undefined
  if (hasWindowChrome(part)) {
    return render_window_part_words(part, boxOverride)
  }
  if (hasResolvedArt && part.label) return render_art_caption_words(part)
  return undefined
}

function resolve_part_text_box(
  part: PlannedPart,
  isoSlabLabel: boolean,
  boxOverride: Rect | undefined,
): _TextBox {
  return boxOverride
    ? to_text_box(boxOverride)
    : compute_text_box(part, isoSlabLabel)
}

/**
 * Renders a part's label and subtitle with shape-specific optical
 * centering, optional window chrome header placement, monospace/divider
 * modifiers, and multi-line `<tspan>` support.
 */
export function renderPartWords(
  part: PlannedPart,
  isoSlabLabel = false,
  boxOverride?: Rect,
  hasResolvedArt = false,
): string {
  const early =
    render_special_part_words(part) ??
    render_override_part_words(
      part,
      isoSlabLabel,
      boxOverride,
      hasResolvedArt,
    )
  if (early !== undefined) return early
  return renderWordsInBox(
    part.label,
    part.sub,
    resolve_part_text_box(part, isoSlabLabel, boxOverride),
    resolve_align(part, isoSlabLabel),
    has_pattern_fill(part.fill),
    part.textFit,
    { mono: Boolean(part.mono), divider: Boolean(part.divider) },
  )
}

/**
 * Renders a subtle compact `↗` link cue tucked in the top-right corner of
 * linked parts (shifted cleanly away from any top-right node badge).
 */
export function renderLinkCue(rect: Rect, hasBadge: boolean): string {
  const x = rect.x + rect.w - 10
  const y = hasBadge ? rect.y + rect.h - 10 : rect.y + 4
  const d = `M ${fmt(x + 1.5)} ${fmt(y)} H ${fmt(x + 6)} V ${fmt(y + 4.5)} M ${fmt(x + 6)} ${fmt(y)} L ${fmt(x + 1)} ${fmt(y + 5)}`
  return `<path class="lf-link-cue" d="${d}" aria-hidden="true" />`
}

/**
 * Renders a crisp compact top-right micro-badge pill on any shape node.
 */
export function renderNodeBadge(part: PlannedPart): string {
  if (!part.badge) return ''
  const badgeW = badgeWidthPx(part.badge)
  const bx = part.rect.x + part.rect.w - badgeW - 6
  const by = part.rect.y - 7
  const cx = bx + badgeW / 2
  const cy = by + 7
  return [
    `<rect class="lf-node-badge-bg" x="${fmt(bx)}" y="${fmt(by)}" width="${fmt(badgeW)}" height="14" rx="3" />`,
    `<text class="lf-node-badge" x="${fmt(cx)}" y="${fmt(cy)}">${escapeXml(part.badge)}</text>`,
  ].join('')
}

/**
 * Resolves the horizontal alignment for standalone and lane-header `label`
 * parts (`end` for lane headers aligned to the track gutter).
 */
export function resolveLabelPartAlign(
  part: PlannedPart,
): 'start' | 'middle' | 'end' {
  const align: Align | undefined = part.align
  if (align === 'start') return 'start'
  if (align === 'center') return 'middle'
  if (align === 'end' || part.scopedId.endsWith('-header')) return 'end'
  return 'start'
}
