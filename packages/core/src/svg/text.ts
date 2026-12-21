/**
 * Balanced centered typography, multi-line `<tspan>` layout, pattern
 * knockout plates (`.bp-text-plate`), shape-specific optical centering,
 * link cues, and node micro-badge pills.
 */

import type { Align, Fill, PlannedPart, Rect } from '../ir/index.ts'
import { escapeXml, fmt } from './escape.ts'

const PATTERN_FILLS = new Set<Fill>(['hatch', 'dots', 'grid', 'accent'])
const LABEL_CHAR_PX = 7.6
const NOTE_CHAR_PX = 6.2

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

function maxChars(lines: readonly string[]): number {
  let max = 0
  for (const line of lines) {
    if (line.length > max) max = line.length
  }
  return max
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

function computeTextBox(part: PlannedPart): TextBox {
  const { rect, shape } = part
  if (shape === 'plate' && part.plane) {
    return computePlateTextBox(rect, Boolean(part.note))
  }
  const builder = SHAPE_TEXT_BOX[shape]
  if (builder) return builder(rect)
  return {
    x: rect.x + 6,
    y: rect.y + 4,
    w: Math.max(12, rect.w - 12),
    h: Math.max(10, rect.h - 8),
    centerY: rect.y + rect.h / 2,
  }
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
 * Renders single-line or multi-line (`<tspan>`) SVG `<text>` centered on
 * its baseline, with optional `--_paper` halo clone.
 */
export function renderTextBlock(
  lines: readonly string[],
  x: number,
  firstY: number,
  lh: number,
  cls: string,
  anchor: 'start' | 'middle' | 'end',
  withHalo: boolean,
): string {
  if (lines.length === 0) return ''
  const sx = fmt(x)
  const sy = fmt(firstY)
  const inner = renderLinesContent(lines, x, lh)
  const anchorAttr = anchor === 'middle' ? '' : ` text-anchor="${anchor}"`
  const clsFull = anchor === 'middle' ? `${cls} is-center` : cls
  const halo = withHalo
    ? `<text class="${clsFull} bp-halo" x="${sx}" y="${sy}"${anchorAttr} aria-hidden="true">${inner}</text>`
    : ''
  return `${halo}<text class="${clsFull}" x="${sx}" y="${sy}"${anchorAttr}>${inner}</text>`
}

function plateLeftX(
  anchorX: number,
  plateW: number,
  anchor: 'start' | 'middle' | 'end',
): number {
  if (anchor === 'start') return anchorX - 4
  if (anchor === 'end') return anchorX - plateW + 4
  return anchorX - plateW / 2
}

function clampRectInside(inner: Rect, outer: Rect, margin: number): Rect {
  const minX = outer.x + margin
  const minY = outer.y + margin
  const maxW = Math.max(4, outer.w - margin * 2)
  const maxH = Math.max(4, outer.h - margin * 2)
  const w = Math.min(inner.w, maxW)
  const h = Math.min(inner.h, maxH)
  const x = Math.min(
    Math.max(inner.x, minX),
    outer.x + outer.w - margin - w,
  )
  const y = Math.min(
    Math.max(inner.y, minY),
    outer.y + outer.h - margin - h,
  )
  return { x, y, w, h }
}

/**
 * Renders an opaque `--_paper` knockout `<rect class="bp-text-plate">`
 * behind text on patterned fills (`hatch`, `dots`, `grid`, `accent`).
 */
export function renderTextPlate(bounds: Rect, clipBounds: Rect): string {
  const clamped = clampRectInside(bounds, clipBounds, 3)
  return `<rect class="bp-text-plate" x="${fmt(clamped.x)}" y="${fmt(clamped.y)}" width="${fmt(clamped.w)}" height="${fmt(clamped.h)}" rx="3" aria-hidden="true" />`
}

interface TextLayout {
  readonly labelLines: readonly string[]
  readonly noteLines: readonly string[]
  readonly metrics: TypographyMetrics
  readonly totalH: number
  readonly labelFirstY: number
  readonly noteFirstY: number
  readonly blockW: number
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
  const blockW = Math.max(
    maxChars(labelLines) * LABEL_CHAR_PX,
    maxChars(noteLines) * NOTE_CHAR_PX,
  )
  return {
    labelLines,
    noteLines,
    metrics,
    totalH,
    labelFirstY: topY + metrics.labelLh / 2,
    noteFirstY: topY + labelH + gap + metrics.noteLh / 2,
    blockW,
  }
}

/**
 * Renders centered/aligned label & note text (plus pattern knockout plate)
 * inside an explicit screen-space box (used for standard shapes and 3D
 * extruded isometric cylinders).
 */
export function renderWordsInBox(
  label: string | undefined,
  note: string | undefined,
  fill: Fill,
  box: TextBox,
  clipRect: Rect,
  align: 'start' | 'center' | 'end',
): string {
  if (!label && !note) return ''
  const layout = computeTextLayout(label, note, box.h, box.centerY)
  const { x, anchor } = resolveAnchorX(box, align)
  const isPattern = PATTERN_FILLS.has(fill)
  const plateW = layout.blockW + 8
  const plateH = layout.totalH + 4
  const plate = isPattern
    ? renderTextPlate(
        {
          x: plateLeftX(x, plateW, anchor),
          y: box.centerY - plateH / 2,
          w: plateW,
          h: plateH,
        },
        clipRect,
      )
    : ''
  const withHalo = !isPattern && fill !== 'solid'
  const labelEl = renderTextBlock(
    layout.labelLines,
    x,
    layout.labelFirstY,
    layout.metrics.labelLh,
    'bp-label',
    anchor,
    withHalo,
  )
  const noteEl = renderTextBlock(
    layout.noteLines,
    x,
    layout.noteFirstY,
    layout.metrics.noteLh,
    'bp-note',
    anchor,
    withHalo,
  )
  return `${plate}${labelEl}${noteEl}`
}

function renderSmallStateLabel(part: PlannedPart): string {
  if (!part.label) return ''
  const cx = part.rect.x + part.rect.w / 2
  const y = part.rect.y + part.rect.h + 11
  return renderTextBlock(
    splitLines(part.label),
    cx,
    y,
    13,
    'bp-note',
    'middle',
    true,
  )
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
 * centering, multi-line `<tspan>`, and pattern knockout plates.
 */
export function renderPartWords(part: PlannedPart): string {
  if (part.shape === 'record' || part.shape === 'packet') return ''
  if (isSmallStateCircle(part)) return renderSmallStateLabel(part)
  return renderWordsInBox(
    part.label,
    part.note,
    part.fill,
    computeTextBox(part),
    part.rect,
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
  const badgeW = Math.max(24, part.badge.length * 5.8 + 10)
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
