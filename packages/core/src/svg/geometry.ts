/**
 * Pure SVG geometry renderers for all 13 Blueprint part shapes (`box`,
 * `plate`, `store`, `bus`, `chip`, `circle`, `bar`, `label`, `region`,
 * `diamond`, `cards`, `record`, `packet`) and sketch-variant outlines.
 */

import { colorClass, colorStyleDeclaration } from '../ir'
import type { FieldEntry, Fill, PlannedPart, Point, Rect } from '../ir'
import { escapeXml, fmt } from './escape'
import { isoCornerRadius } from './iso'
import { sketchCircle, sketchHatch, sketchLine, sketchRect } from './sketch'
import { renderGlyphText, renderWordsInBox } from './text'
import type { StyleVariantConfig } from './variants'

/**
 * Minimal rendering context required by shape geometry builders.
 */
export interface GeometryContext {
  readonly prefix: string
  readonly variant: StyleVariantConfig
}

const PATTERN_FILLS = new Set<Fill>(['hatch', 'dots', 'grid', 'accent'])

function pattern_url(fill: Fill, prefix: string): string | undefined {
  return PATTERN_FILLS.has(fill) ? `url(#${prefix}-${fill})` : undefined
}

function sanitize_clip_key(key: string): string {
  return key.replace(/[^a-zA-Z0-9_-]/g, '-')
}

function render_sketch_fill(
  rect: Rect,
  accent: boolean,
  rand: () => number,
  clipId?: string,
): string {
  const d = sketchHatch(
    rect.x + 2,
    rect.y + 2,
    rect.w - 4,
    rect.h - 4,
    rand,
  )
  if (!d) return ''
  const cls = accent ? 'bp-hatch is-accent' : 'bp-hatch'
  const clip = clipId ? ` clip-path="url(#${clipId})"` : ''
  return `<path class="${cls}" d="${d}"${clip} />`
}

function render_clipped_sketch_fill(
  clipId: string,
  clipShape: string,
  rect: Rect,
  accent: boolean,
  rand: () => number,
): string {
  const hatch = render_sketch_fill(rect, accent, rand, clipId)
  if (!hatch) return ''
  return `<clipPath id="${clipId}">${clipShape}</clipPath>${hatch}`
}

/* ---------- Store (2D Cylinder & Isometric 2.5D Raised Drum Top) --------- */

function render_iso_store_fill(
  part: PlannedPart,
  ctx: GeometryContext,
  r: number,
  rand: () => number,
): string {
  const { x, y, w, h } = part.rect
  if (ctx.variant.handDrawn && part.fill === 'hatch') {
    const clipId = `${ctx.prefix}-clip-${sanitize_clip_key(part.key)}`
    const shape = `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(r)}" />`
    return render_clipped_sketch_fill(
      clipId,
      shape,
      part.rect,
      part.accent,
      rand,
    )
  }
  const pat = pattern_url(part.fill, ctx.prefix)
  return pat
    ? `<rect class="bp-fill" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(r)}" fill="${pat}" />`
    : ''
}

function render_iso_store_top_face(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  const { x, y, w, h } = part.rect
  const r = isoCornerRadius(part)
  const fillEl = render_iso_store_fill(part, ctx, r, rand)
  return `<rect class="bp-face" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(r)}" />${fillEl}`
}

function store_outline_path(rect: Rect): {
  readonly body: string
  readonly cap: string
} {
  const { x, y, w, h } = rect
  const rx = w / 2
  const ry = Math.min(10, Math.max(4, h * 0.14))
  const topY = y + ry
  const botY = y + h - ry
  const body = [
    `M ${fmt(x)} ${fmt(topY)}`,
    `A ${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(x + w)} ${fmt(topY)}`,
    `V ${fmt(botY)}`,
    `A ${fmt(rx)} ${fmt(ry)} 0 0 1 ${fmt(x)} ${fmt(botY)}`,
    'Z',
  ].join(' ')
  const cap = `M ${fmt(x)} ${fmt(topY)} A ${fmt(rx)} ${fmt(ry)} 0 0 0 ${fmt(x + w)} ${fmt(topY)}`
  return { body, cap }
}

function render_store_geometry(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  if (part.plane) return render_iso_store_top_face(part, ctx, rand)
  const { body, cap } = store_outline_path(part.rect)
  const pat = pattern_url(part.fill, ctx.prefix)
  const fillEl = pat
    ? `<path class="bp-fill" d="${body}" fill="${pat}" />`
    : ''
  const clipId = `${ctx.prefix}-clip-${sanitize_clip_key(part.key)}`
  const hatchOverlay =
    ctx.variant.handDrawn && part.fill === 'hatch'
      ? render_clipped_sketch_fill(
          clipId,
          `<path d="${body}" />`,
          part.rect,
          part.accent,
          rand,
        )
      : fillEl
  return [
    `<path class="bp-face" d="${body}" />`,
    hatchOverlay,
    `<path class="bp-store-cap" d="${cap}" />`,
  ].join('')
}

/* ---------- Circle & State Machine Initial/Terminal Markers -------------- */

function render_circle_fill(
  part: PlannedPart,
  ctx: GeometryContext,
  cx: number,
  cy: number,
  r: number,
  rand: () => number,
): string {
  if (ctx.variant.handDrawn && part.fill === 'hatch') {
    const clipId = `${ctx.prefix}-clip-${sanitize_clip_key(part.key)}`
    const shape = `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" />`
    return render_clipped_sketch_fill(
      clipId,
      shape,
      part.rect,
      part.accent,
      rand,
    )
  }
  const pat = pattern_url(part.fill, ctx.prefix)
  return pat
    ? `<circle class="bp-fill" cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" fill="${pat}" />`
    : ''
}

function render_state_circle(
  part: PlannedPart,
  cx: number,
  cy: number,
  r: number,
): string {
  const scx = fmt(cx)
  const scy = fmt(cy)
  if (part.state === 'initial') {
    return `<circle class="bp-face bp-state-dot" cx="${scx}" cy="${scy}" r="${fmt(r)}" />`
  }
  const innerR = Math.max(3, r * 0.58)
  return `<circle class="bp-face bp-state-ring" cx="${scx}" cy="${scy}" r="${fmt(r)}" /><circle class="bp-state-dot" cx="${scx}" cy="${scy}" r="${fmt(innerR)}" />`
}

function render_circle_geometry(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  const { x, y, w, h } = part.rect
  const cx = x + w / 2
  const cy = y + h / 2
  const r = Math.min(w, h) / 2
  if (part.state !== undefined) return render_state_circle(part, cx, cy, r)
  const fillEl = render_circle_fill(part, ctx, cx, cy, r, rand)
  if (ctx.variant.handDrawn) {
    const d = sketchCircle(cx, cy, r, rand)
    return `<circle class="bp-face" cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" stroke="none" />${fillEl}<path class="bp-face" d="${d}" fill="none" />`
  }
  return `<circle class="bp-face" cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" />${fillEl}`
}

/* ---------- Diamond (Decision Rhombus) ----------------------------------- */

function lerp_point(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

function diamond_path(rect: Rect, cornerR: number): string {
  const { x, y, w, h } = rect
  const cx = x + w / 2
  const cy = y + h / 2
  const verts: readonly Point[] = [
    [cx, y],
    [x + w, cy],
    [cx, y + h],
    [x, cy],
  ]
  const edgeLen = Math.hypot(w / 2, h / 2)
  const t = edgeLen > 0 ? Math.min(0.16, cornerR / edgeLen) : 0
  if (t <= 0.005) {
    return `M ${fmt(cx)} ${fmt(y)} L ${fmt(x + w)} ${fmt(cy)} L ${fmt(cx)} ${fmt(y + h)} L ${fmt(x)} ${fmt(cy)} Z`
  }
  const segs: string[] = []
  for (let i = 0; i < 4; i += 1) {
    const prev = verts[(i + 3) % 4] as Point
    const curr = verts[i] as Point
    const next = verts[(i + 1) % 4] as Point
    const pIn = lerp_point(curr, prev, t)
    const pOut = lerp_point(curr, next, t)
    segs.push(
      i === 0
        ? `M ${fmt(pIn[0])} ${fmt(pIn[1])}`
        : `L ${fmt(pIn[0])} ${fmt(pIn[1])}`,
    )
    segs.push(
      `Q ${fmt(curr[0])} ${fmt(curr[1])} ${fmt(pOut[0])} ${fmt(pOut[1])}`,
    )
  }
  segs.push('Z')
  return segs.join(' ')
}

function sketch_diamond_outline(rect: Rect, rand: () => number): string {
  const { x, y, w, h } = rect
  const cx = x + w / 2
  const cy = y + h / 2
  const edges: readonly (readonly [number, number, number, number])[] = [
    [cx, y, x + w, cy],
    [x + w, cy, cx, y + h],
    [cx, y + h, x, cy],
    [x, cy, cx, y],
  ]
  return edges
    .map(([x1, y1, x2, y2]) => sketchLine(x1, y1, x2, y2, rand))
    .join(' ')
}

function render_diamond_geometry(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  const cornerR = Math.min(4, ctx.variant.cornerRadius)
  const d = diamond_path(part.rect, cornerR)
  const pat = pattern_url(part.fill, ctx.prefix)
  const clipId = `${ctx.prefix}-clip-${sanitize_clip_key(part.key)}`
  const fillEl =
    ctx.variant.handDrawn && part.fill === 'hatch'
      ? render_clipped_sketch_fill(
          clipId,
          `<path d="${d}" />`,
          part.rect,
          part.accent,
          rand,
        )
      : pat
        ? `<path class="bp-fill" d="${d}" fill="${pat}" />`
        : ''
  if (ctx.variant.handDrawn) {
    const outline = sketch_diamond_outline(part.rect, rand)
    return `<path class="bp-face" d="${d}" stroke="none" />${fillEl}<path class="bp-face" d="${outline}" fill="none" />`
  }
  return `<path class="bp-face" d="${d}" />${fillEl}`
}

/* ---------- Cards (3-Layer Stacked Deck) --------------------------------- */

function render_cards_layer(
  rect: Rect,
  rx: number,
  handDrawn: boolean,
  rand: () => number,
): string {
  const { x, y, w, h } = rect
  if (handDrawn) {
    const d = sketchRect(x, y, w, h, rand, { doubleStroke: false })
    return `<rect class="bp-cards-back" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(rx)}" stroke="none" /><path class="bp-cards-back" d="${d}" fill="none" />`
  }
  return `<rect class="bp-cards-back" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(rx)}" />`
}

function render_cards_geometry(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  const { x, y, w, h } = part.rect
  const step = 3
  const cw = Math.max(12, w - step * 2)
  const ch = Math.max(12, h - step * 2)
  const rx = ctx.variant.cornerRadius
  const back2 = render_cards_layer(
    { x: x + step * 2, y, w: cw, h: ch },
    rx,
    ctx.variant.handDrawn,
    rand,
  )
  const back1 = render_cards_layer(
    { x: x + step, y: y + step, w: cw, h: ch },
    rx,
    ctx.variant.handDrawn,
    rand,
  )
  const frontRect: Rect = { x, y: y + step * 2, w: cw, h: ch }
  const front = render_rect_box(frontRect, part, ctx, rx, rand)
  return `${back2}${back1}${front}`
}

/* ---------- Record (Tabular Schema / Struct Box) ------------------------- */

function top_rounded_band_path(rect: Rect, h: number, rx: number): string {
  const { x, y, w } = rect
  const r = Math.min(rx, w / 2, h)
  return [
    `M ${fmt(x)} ${fmt(y + h)}`,
    `V ${fmt(y + r)}`,
    `Q ${fmt(x)} ${fmt(y)} ${fmt(x + r)} ${fmt(y)}`,
    `H ${fmt(x + w - r)}`,
    `Q ${fmt(x + w)} ${fmt(y)} ${fmt(x + w)} ${fmt(y + r)}`,
    `V ${fmt(y + h)}`,
    'Z',
  ].join(' ')
}

function render_record_header(
  part: PlannedPart,
  headerH: number,
  rx: number,
): string {
  if (!part.label || headerH <= 0) return ''
  const { x, y, w } = part.rect
  const band = `<path class="bp-record-header" d="${top_rounded_band_path(part.rect, headerH, rx)}" />`
  const sep = `<path class="bp-record-sep" d="M ${fmt(x)} ${fmt(y + headerH)} H ${fmt(x + w)}" />`
  const title = renderGlyphText({
    text: part.label,
    x: x + w / 2,
    y: y + headerH / 2,
    lineHeight: 15,
    className: 'bp-label bp-record-title',
    anchor: 'middle',
    halo: false,
  })
  return `${band}${sep}${title}`
}

function render_record_row(
  field: FieldEntry,
  rect: Rect,
  rowTop: number,
  rowH: number,
  index: number,
): string {
  const { x, w } = rect
  const midY = fmt(rowTop + rowH / 2)
  const sep =
    index > 0
      ? `<path class="bp-record-row-sep" d="M ${fmt(x + 1)} ${fmt(rowTop)} H ${fmt(x + w - 1)}" />`
      : ''
  const name = `<text class="bp-record-name" x="${fmt(x + 10)}" y="${midY}">${escapeXml(field.name)}</text>`
  const type = field.type
    ? `<text class="bp-record-type" x="${fmt(x + w - 10)}" y="${midY}">${escapeXml(field.type)}</text>`
    : ''
  return `${sep}${name}${type}`
}

function render_record_geometry(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  const rx = ctx.variant.cornerRadius
  const base = render_rect_box(part.rect, part, ctx, rx, rand)
  const fields = part.parsedFields ?? []
  const headerRows = part.label ? 1.25 : 0
  const totalRows = Math.max(1, headerRows + fields.length)
  const rowH = part.rect.h / totalRows
  const headerH = headerRows * rowH
  const header = render_record_header(part, headerH, rx)
  const rows = fields
    .map((field, idx) =>
      render_record_row(
        field,
        part.rect,
        part.rect.y + headerH + idx * rowH,
        rowH,
        idx,
      ),
    )
    .join('')
  return `${base}${header}${rows}`
}

/* ---------- Packet (Proportional Bitfield Protocol Frame) ---------------- */

function render_packet_offset_tick(
  cx: number,
  y: number,
  bitOffset: number,
): string {
  const sx = fmt(cx)
  const label = renderGlyphText({
    text: String(bitOffset),
    x: cx,
    y: y - 5,
    className: 'bp-packet-offset',
  })
  return `<path class="bp-packet-tick" d="M ${sx} ${fmt(y - 3)} V ${fmt(y)}" />${label}`
}

function render_packet_cell_wash(
  field: FieldEntry,
  cx: number,
  cw: number,
  topY: number,
  cellH: number,
): string {
  if (field.color === undefined) return ''
  const cls = colorClass(field.color, false)
  const style = colorStyleDeclaration(field.color, false)
  const className = cls
    ? `bp-packet-cell-tint has-color ${cls}`
    : 'bp-packet-cell-tint has-color'
  const styleAttr = style ? ` style="${escapeXml(style)}"` : ''
  return `<rect class="${className}"${styleAttr} x="${fmt(cx + 0.5)}" y="${fmt(topY + 0.5)}" width="${fmt(Math.max(1, cw - 1))}" height="${fmt(Math.max(1, cellH - 1))}" />`
}

function render_packet_cell_labels(
  field: FieldEntry,
  midX: number,
  midY: number,
  cw: number,
  cellH: number,
): string {
  const showBits = field.bits !== undefined && cellH >= 30 && cw >= 24
  const nameY = showBits ? midY - 6 : midY
  const nameEl = `<text class="bp-packet-name" x="${fmt(midX)}" y="${fmt(nameY)}">${escapeXml(field.name)}</text>`
  const bitsEl = showBits
    ? `<text class="bp-packet-bits" x="${fmt(midX)}" y="${fmt(midY + 8)}">${field.bits}b</text>`
    : ''
  return `${nameEl}${bitsEl}`
}

function render_packet_cell(
  field: FieldEntry,
  cx: number,
  cw: number,
  topY: number,
  cellH: number,
  index: number,
): string {
  const sep =
    index > 0
      ? `<path class="bp-packet-sep" d="M ${fmt(cx)} ${fmt(topY)} V ${fmt(topY + cellH)}" />`
      : ''
  const wash = render_packet_cell_wash(field, cx, cw, topY, cellH)
  const labels = render_packet_cell_labels(
    field,
    cx + cw / 2,
    topY + cellH / 2,
    cw,
    cellH,
  )
  return `${wash}${sep}${labels}`
}

function render_packet_caption(
  part: PlannedPart,
  hasHeader: boolean,
): string {
  if (!part.label) return ''
  const { x, y, w, h } = part.rect
  if (hasHeader) {
    return `<text class="bp-packet-title" x="${fmt(x + w / 2)}" y="${fmt(y + 9)}">${escapeXml(part.label)}</text><path class="bp-packet-sep" d="M ${fmt(x)} ${fmt(y + 18)} H ${fmt(x + w)}" />`
  }
  return renderGlyphText({
    text: part.label,
    x: x + w / 2,
    y: y + h + 11,
    className: 'bp-note',
    anchor: 'middle',
  })
}

function render_packet_cells(
  part: PlannedPart,
  fields: readonly FieldEntry[],
  cellTop: number,
  cellH: number,
): string {
  const { x, y, w } = part.rect
  const totalBits = fields.reduce((acc, f) => acc + (f.bits ?? 1), 0)
  const out: string[] = []
  let bitAcc = 0
  for (let i = 0; i < fields.length; i += 1) {
    const field = fields[i] as FieldEntry
    const bits = field.bits ?? 1
    const cx = x + (bitAcc / totalBits) * w
    const cw = (bits / totalBits) * w
    out.push(render_packet_offset_tick(cx, y, bitAcc))
    out.push(render_packet_cell(field, cx, cw, cellTop, cellH, i))
    bitAcc += bits
  }
  out.push(render_packet_offset_tick(x + w, y, bitAcc))
  return out.join('')
}

function render_packet_geometry(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  const rx = Math.min(3, ctx.variant.cornerRadius)
  const base = render_rect_box(part.rect, part, ctx, rx, rand)
  const fields = part.parsedFields ?? []
  if (fields.length === 0) {
    const words = renderWordsInBox(
      part.label,
      part.note,
      { ...part.rect, centerY: part.rect.y + part.rect.h / 2 },
      'center',
      PATTERN_FILLS.has(part.fill),
    )
    return `${base}${words}`
  }
  const hasHeader = Boolean(part.label) && part.rect.h >= 54
  const headerOffset = hasHeader ? 18 : 0
  return `${base}${render_packet_caption(part, hasHeader)}${render_packet_cells(part, fields, part.rect.y + headerOffset, part.rect.h - headerOffset)}`
}

/* ---------- Rect-Based Shapes (`box`, `plate`, `bus`, `chip`, `bar`, `region`) */

function rect_radius(
  part: PlannedPart,
  variant: StyleVariantConfig,
): number {
  if (part.plane) return 6
  if (part.shape === 'bar') return Math.min(2, variant.cornerRadius)
  return variant.cornerRadius
}

function render_rect_box(
  rect: Rect,
  part: PlannedPart,
  ctx: GeometryContext,
  rx: number,
  rand: () => number,
): string {
  const { x, y, w, h } = rect
  const pat = pattern_url(part.fill, ctx.prefix)
  const fillOverlay =
    ctx.variant.handDrawn && part.fill === 'hatch'
      ? render_sketch_fill(rect, part.accent, rand)
      : pat
        ? `<rect class="bp-fill" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(rx)}" fill="${pat}" />`
        : ''

  if (ctx.variant.handDrawn) {
    const outline = sketchRect(x, y, w, h, rand, {
      doubleStroke: part.shape !== 'region',
    })
    return [
      `<rect class="bp-face" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(rx)}" stroke="none" />`,
      fillOverlay,
      `<path class="bp-face" d="${outline}" fill="none" />`,
    ].join('')
  }
  return `<rect class="bp-face" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(rx)}" />${fillOverlay}`
}

function render_bus_stripes(
  rect: Rect,
  handDrawn: boolean,
  rand: () => number,
): string {
  const { x, y, w, h } = rect
  if (w < 32 || h < 12) return ''
  const offsets = [w - 18, w - 12, w - 6]
  const segs: string[] = []
  for (const offset of offsets) {
    const sx = x + offset
    const d = handDrawn
      ? sketchLine(sx, y + 4, sx, y + h - 4, rand, {
          overshoot: 0,
          doubleStroke: false,
        })
      : `M ${fmt(sx)} ${fmt(y + 4)} V ${fmt(y + h - 4)}`
    segs.push(`<path class="bp-bus-stripe" d="${d}" />`)
  }
  return segs.join('')
}

function render_chip_pins(rect: Rect): string {
  const { x, y, w, h } = rect
  const count = Math.max(2, Math.min(8, Math.floor((w - 16) / 14)))
  const step = (w - 16) / Math.max(1, count - 1)
  const segs: string[] = []
  for (let i = 0; i < count; i += 1) {
    const px = count === 1 ? x + w / 2 : x + 8 + i * step
    segs.push(
      `M ${fmt(px)} ${fmt(y - 4)} V ${fmt(y)} M ${fmt(px)} ${fmt(y + h)} V ${fmt(y + h + 4)}`,
    )
  }
  const notch = `<circle class="bp-chip-notch" cx="${fmt(x + 6)}" cy="${fmt(y + 6)}" r="1.6" />`
  return `<path class="bp-chip-pin" d="${segs.join(' ')}" />${notch}`
}

function render_rect_accent(
  part: PlannedPart,
  handDrawn: boolean,
  rand: () => number,
): string {
  if (part.shape === 'bus') {
    return render_bus_stripes(part.rect, handDrawn, rand)
  }
  if (part.shape === 'chip') return render_chip_pins(part.rect)
  return ''
}

type _ShapeBuilder = (
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
) => string

const SPECIAL_SHAPES: Readonly<
  Partial<Record<PlannedPart['shape'], _ShapeBuilder>>
> = {
  circle: render_circle_geometry,
  store: render_store_geometry,
  diamond: render_diamond_geometry,
  cards: render_cards_geometry,
  record: render_record_geometry,
  packet: render_packet_geometry,
}

/**
 * Renders the plane-local geometry body for any non-label
 * {@link PlannedPart}.
 */
export function renderShapeBody(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  const special = SPECIAL_SHAPES[part.shape]
  if (special) return special(part, ctx, rand)
  const rx = rect_radius(part, ctx.variant)
  const base = render_rect_box(part.rect, part, ctx, rx, rand)
  return `${base}${render_rect_accent(part, ctx.variant.handDrawn, rand)}`
}
