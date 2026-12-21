/**
 * Balanced centered typography, multi-line `<tspan>` layout, shape-specific
 * optical centering, link cues, and node micro-badge pills.
 */

import type { Align, PlannedPart, Rect } from '../ir/index.ts'
import { badgeWidthPx } from '../route/geom.ts'
import { escapeXml, fmt, formatAttrs } from './escape.ts'

interface TextBox {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
  readonly centerY: number
}

interface TypographyMetrics {
  readonly labelLh: number
  readonly noteLh: number
  readonly gap: number
}

function splitLines(text: string | undefined): readonly string[] {
  return text ? text.split('\n') : []
}

function storeCapRy(h: number): number {
  return Math.min(10, Math.max(4, h * 0.14))
}

function computeBusTextBox(rect: Rect): TextBox {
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

function computeChipTextBox(rect: Rect): TextBox {
  const x = rect.x + 8
  const w = Math.max(12, rect.w - 16)
  return { x, y: rect.y, w, h: rect.h, centerY: rect.y + rect.h / 2 }
}

function computeStoreTextBox(rect: Rect): TextBox {
  const ry = storeCapRy(rect.h)
  const centerY = rect.y + ry + (rect.h - ry) / 2
  return {
    x: rect.x + 6,
    y: rect.y + ry,
    w: Math.max(12, rect.w - 12),
    h: Math.max(10, rect.h - ry),
    centerY,
  }
}

function computeCardsTextBox(rect: Rect): TextBox {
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

function computePlateTextBox(rect: Rect, noted: boolean): TextBox {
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
  Partial<Record<PlannedPart['shape'], (rect: Rect) => TextBox>>
> = {
  store: computeStoreTextBox,
  bus: computeBusTextBox,
  chip: computeChipTextBox,
  cards: computeCardsTextBox,
}

function defaultTextBox(rect: Rect): TextBox {
  return {
    x: rect.x + 6,
    y: rect.y + 4,
    w: Math.max(12, rect.w - 12),
    h: Math.max(10, rect.h - 8),
    centerY: rect.y + rect.h / 2,
  }
}

function resolveShapeBoxBuilder(
  part: PlannedPart,
): ((rect: Rect) => TextBox) | undefined {
  if (part.shape === 'store' && part.plane) return undefined
  return SHAPE_TEXT_BOX[part.shape]
}

function computeTextBox(part: PlannedPart): TextBox {
  if (isIsoPlate(part)) {
    return computePlateTextBox(part.rect, Boolean(part.note))
  }
  const builder = resolveShapeBoxBuilder(part)
  return builder ? builder(part.rect) : defaultTextBox(part.rect)
}

function isIsoPlate(part: PlannedPart): boolean {
  return part.shape === 'plate' && Boolean(part.plane)
}

function resolveAlign(part: PlannedPart): 'start' | 'center' | 'end' {
  if (part.align === 'start' || part.align === 'end') return part.align
  if (part.align === undefined && isIsoPlate(part)) return 'start'
  return 'center'
}

function resolveAnchorX(
  box: TextBox,
  align: 'start' | 'center' | 'end',
): { readonly x: number; readonly anchor: 'start' | 'middle' | 'end' } {
  if (align === 'start') return { x: box.x + 4, anchor: 'start' }
  if (align === 'end') return { x: box.x + box.w - 4, anchor: 'end' }
  return { x: box.x + box.w / 2, anchor: 'middle' }
}

function resolveMetrics(boxH: number, hasBoth: boolean): TypographyMetrics {
  if (hasBoth && boxH <= 34) {
    return { labelLh: 13, noteLh: 11, gap: 1 }
  }
  return { labelLh: 16, noteLh: 13, gap: 2 }
}

function renderLinesContent(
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
 * `<text>` renderer with glyph-boundary `.bp-halo` (`paint-order: stroke
 * fill`).
 */
export interface GlyphTextOptions {
  readonly text: string | readonly string[]
  readonly x: number
  readonly y: number
  readonly className: string
  readonly anchor?: 'start' | 'middle' | 'end'
  readonly lineHeight?: number
  readonly transform?: string
  readonly halo?: boolean
}

function toLines(text: string | readonly string[]): readonly string[] {
  return typeof text === 'string' ? [text] : text
}

function glyphTextClass(
  className: string,
  anchor: 'start' | 'middle' | 'end' | undefined,
  halo: boolean,
): string {
  const parts = [className]
  if (anchor === 'middle') parts.push('is-center')
  if (halo) parts.push('bp-halo')
  return parts.join(' ')
}

function explicitAnchor(
  anchor: 'start' | 'middle' | 'end' | undefined,
): 'start' | 'end' | undefined {
  return anchor === 'start' || anchor === 'end' ? anchor : undefined
}

/**
 * Renders a single-line or multi-line (`<tspan>`) SVG `<text>` element
 * using the unified glyph-boundary `.bp-halo` knockout (`paint-order:
 * stroke fill`) by default (`halo: true`).
 */
export function renderGlyphText(options: GlyphTextOptions): string {
  const lines = toLines(options.text)
  if (lines.length === 0) return ''
  const halo = options.halo ?? true
  const attrs = formatAttrs({
    'class': glyphTextClass(options.className, options.anchor, halo),
    'x': fmt(options.x),
    'y': fmt(options.y),
    'text-anchor': explicitAnchor(options.anchor),
    'transform': options.transform,
  })
  const inner = renderLinesContent(
    lines,
    options.x,
    options.lineHeight ?? 14,
  )
  return `<text${attrs}>${inner}</text>`
}

interface TextLayout {
  readonly labelLines: readonly string[]
  readonly noteLines: readonly string[]
  readonly metrics: TypographyMetrics
  readonly labelFirstY: number
  readonly noteFirstY: number
}

function computeTextLayout(
  label: string | undefined,
  note: string | undefined,
  boxH: number,
  centerY: number,
): TextLayout {
  const labelLines = splitLines(label)
  const noteLines = splitLines(note)
  const hasBoth = labelLines.length > 0 && noteLines.length > 0
  const metrics = resolveMetrics(boxH, hasBoth)
  const labelH = labelLines.length * metrics.labelLh
  const noteH = noteLines.length * metrics.noteLh
  const gap = hasBoth ? metrics.gap : 0
  const totalH = labelH + gap + noteH
  const topY = centerY - totalH / 2
  return {
    labelLines,
    noteLines,
    metrics,
    labelFirstY: topY + metrics.labelLh / 2,
    noteFirstY: topY + labelH + gap + metrics.noteLh / 2,
  }
}

/**
 * Renders centered/aligned label & note text inside an explicit local box
 * using unified `.bp-halo` (`paint-order: stroke fill`) glyph-tight halos
 * for crisp legibility over patterned fills.
 */
export function renderWordsInBox(
  label: string | undefined,
  note: string | undefined,
  box: TextBox,
  align: 'start' | 'center' | 'end',
): string {
  if (!label && !note) return ''
  const layout = computeTextLayout(label, note, box.h, box.centerY)
  const { x, anchor } = resolveAnchorX(box, align)
  const labelEl = renderGlyphText({
    text: layout.labelLines,
    x,
    y: layout.labelFirstY,
    lineHeight: layout.metrics.labelLh,
    className: 'bp-label',
    anchor,
  })
  const noteEl = renderGlyphText({
    text: layout.noteLines,
    x,
    y: layout.noteFirstY,
    lineHeight: layout.metrics.noteLh,
    className: 'bp-note',
    anchor,
  })
  return `${labelEl}${noteEl}`
}

function renderSmallStateLabel(part: PlannedPart): string {
  if (!part.label) return ''
  const cx = part.rect.x + part.rect.w / 2
  const y = part.rect.y + part.rect.h + 11
  return renderGlyphText({
    text: splitLines(part.label),
    x: cx,
    y,
    lineHeight: 13,
    className: 'bp-note',
    anchor: 'middle',
  })
}

function isSmallStateCircle(part: PlannedPart): boolean {
  return (
    part.shape === 'circle' &&
    part.state !== undefined &&
    Math.min(part.rect.w, part.rect.h) < 36
  )
}

/**
 * Renders a part's label and subtitle note with shape-specific optical
 * centering and multi-line `<tspan>` support.
 */
export function renderPartWords(part: PlannedPart): string {
  if (part.shape === 'record' || part.shape === 'packet') return ''
  if (isSmallStateCircle(part)) return renderSmallStateLabel(part)
  return renderWordsInBox(
    part.label,
    part.note,
    computeTextBox(part),
    resolveAlign(part),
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
  return `<path class="bp-link-cue" d="${d}" aria-hidden="true" />`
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
    `<rect class="bp-node-badge-bg" x="${fmt(bx)}" y="${fmt(by)}" width="${fmt(badgeW)}" height="14" rx="3" />`,
    `<text class="bp-node-badge" x="${fmt(cx)}" y="${fmt(cy)}">${escapeXml(part.badge)}</text>`,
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
