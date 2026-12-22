/**
 * Pure SVG geometry renderers for all 14 Lineform part shapes (`box`,
 * `plate`, `store`, `bus`, `chip`, `circle`, `bar`, `label`, `region`,
 * `diamond`, `cards`, `record`, `packet`, `axis`), `chrome=window`,
 * `fill=lines`, `radius`, 2D elevation shadows, and sketch outlines.
 */

import { colorClass, colorStyleDeclaration } from '../ir'
import type {
  FieldEntry,
  Fill,
  PlannedAxis,
  PlannedAxisTick,
  PlannedPart,
  Point,
  Rect,
} from '../ir'
import { badgeWidthPx, estimateTextWidthPx } from '../route/geom'
import { CHROME_HEADER_H, hasWindowChrome } from './assets'
import { escapeXml, fmt, formatAttrs } from './escape'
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
  readonly arrowRef?: string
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
  const cls = accent ? 'lf-hatch is-accent' : 'lf-hatch'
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

/* ---------- Skeleton Code-Line Fill (`fill=lines`) ----------------------- */

const SKELETON_PATTERNS: readonly (readonly [number, number])[] = [
  [0, 0.72],
  [0.08, 0.54],
  [0.08, 0.8],
  [0.16, 0.46],
  [0, 0.64],
  [0.08, 0.7],
  [0, 0.4],
]

function skeleton_bar_svg(
  rect: Rect,
  padX: number,
  innerW: number,
  y: number,
  idx: number,
): string {
  const [indentFrac, widthFrac] = SKELETON_PATTERNS[
    idx % SKELETON_PATTERNS.length
  ] as readonly [number, number]
  const bx = rect.x + padX + innerW * indentFrac
  const maxW = rect.x + rect.w - padX - bx
  const bw = Math.max(8, Math.min(innerW * widthFrac, maxW))
  return `<rect class="lf-skeleton-line" x="${fmt(bx)}" y="${fmt(y)}" width="${fmt(bw)}" height="3" rx="1.5" />`
}

/**
 * Renders abstract horizontal skeleton/code-line bars inside `rect`
 * (respecting `topInset` such as a `chrome=window` header strip).
 */
export function renderSkeletonLines(
  rect: Rect,
  topInset: number,
  seedOffset = 0,
): string {
  const padX = Math.min(12, Math.max(6, rect.w * 0.08))
  const innerW = rect.w - padX * 2
  const startY = rect.y + topInset + 8
  const maxY = rect.y + rect.h - 8
  if (innerW < 12 || maxY - startY < 6) return ''
  const bars: string[] = []
  let idx = seedOffset
  for (let y = startY; y + 3 <= maxY; y += 8) {
    bars.push(skeleton_bar_svg(rect, padX, innerW, y, idx))
    idx += 1
  }
  return `<g class="lf-fill-lines" aria-hidden="true">${bars.join('')}</g>`
}

/* ---------- Window Chrome (`chrome=window`) ------------------------------ */

/**
 * Renders the minimal 3-dot window titlebar strip and hairline bottom rule
 * at the top of a `box`, `plate`, or `group` container.
 */
export function renderWindowChrome(rect: Rect, rx: number): string {
  const { x, y, w } = rect
  const barH = CHROME_HEADER_H
  const cy = y + barH / 2
  const band = `<path class="lf-chrome-bar" d="${top_rounded_band_path(rect, barH, rx)}" />`
  const sep = `<path class="lf-chrome-sep" d="M ${fmt(x)} ${fmt(y + barH)} H ${fmt(x + w)}" />`
  const dots = [10, 18, 26]
    .map(
      (dx) =>
        `<circle class="lf-chrome-dot" cx="${fmt(x + dx)}" cy="${fmt(cy)}" r="2.2" />`,
    )
    .join('')
  return `${band}${sep}${dots}`
}

/* ---------- 2D Plan Elevation Shadow (`shadow=dots|soft`) ---------------- */

function explicit_rect_radius(
  radius: PlannedPart['radius'],
  halfMin: number,
): number | undefined {
  if (radius === 'sharp') return 0
  if (radius === 'pill') return halfMin
  if (typeof radius === 'number') {
    return Math.max(0, Math.min(radius, halfMin))
  }
  return undefined
}

/**
 * Resolves the effective corner radius for a rectangle-based part or group.
 */
export function resolveRectRadius(
  part: PlannedPart,
  variant: StyleVariantConfig,
): number {
  const halfMin = Math.min(part.rect.w, part.rect.h) / 2
  const explicit = explicit_rect_radius(part.radius, halfMin)
  if (explicit !== undefined) return explicit
  if (part.plane) return 6
  return part.shape === 'bar'
    ? Math.min(2, variant.cornerRadius)
    : variant.cornerRadius
}

function plan_shadow_attrs(
  shadow: 'dots' | 'soft',
  prefix: string,
): { readonly cls: string; readonly paint: string } {
  return shadow === 'dots'
    ? { cls: 'lf-shadow is-dots', paint: ` fill="url(#${prefix}-dots)"` }
    : {
        cls: 'lf-shadow is-soft',
        paint: ` filter="url(#${prefix}-shadow-soft)"`,
      }
}

/**
 * Renders a 2D plan-space elevation shadow (`shadow=dots|soft`) behind a
 * non-isometric part or group frame.
 */
export function renderPlanShadow(
  part: PlannedPart,
  ctx: GeometryContext,
): string {
  if (part.plane || !part.shadow || part.shadow === 'none') return ''
  const { cls, paint } = plan_shadow_attrs(part.shadow, ctx.prefix)
  const { x, y, w, h } = part.rect
  if (part.shape === 'circle') {
    const r = Math.min(w, h) / 2
    return `<circle class="${cls}" cx="${fmt(x + w / 2 + 6)}" cy="${fmt(y + h / 2 + 6)}" r="${fmt(r)}"${paint} aria-hidden="true" />`
  }
  const rx = resolveRectRadius(part, ctx.variant)
  return `<rect class="${cls}" x="${fmt(x + 6)}" y="${fmt(y + 6)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(rx)}"${paint} aria-hidden="true" />`
}

/* ---------- Store (2D Cylinder & Isometric 2.5D Raised Drum Top) --------- */

function render_iso_store_fill(
  part: PlannedPart,
  ctx: GeometryContext,
  r: number,
  rand: () => number,
): string {
  const { x, y, w, h } = part.rect
  if (part.fill === 'lines') return renderSkeletonLines(part.rect, 0)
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
    ? `<rect class="lf-fill" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(r)}" fill="${pat}" />`
    : ''
}

function render_layered(
  surface: string,
  underFrame: string,
  frame: string,
  overFrame = '',
): string {
  return `${surface}${underFrame}${frame}${overFrame}`
}

function render_iso_store_top_face(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  const { x, y, w, h } = part.rect
  const r = isoCornerRadius(part)
  const fillEl = render_iso_store_fill(part, ctx, r, rand)
  const geom = `x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(r)}"`
  if (!fillEl) return `<rect class="lf-face" ${geom} />`
  return render_layered(
    `<rect class="lf-face is-surface" ${geom} />`,
    fillEl,
    `<rect class="lf-face is-frame" ${geom} />`,
  )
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

function render_store_fill_overlay(
  part: PlannedPart,
  ctx: GeometryContext,
  body: string,
  rand: () => number,
): string {
  if (part.fill === 'lines') return renderSkeletonLines(part.rect, 10)
  if (ctx.variant.handDrawn && part.fill === 'hatch') {
    const clipId = `${ctx.prefix}-clip-${sanitize_clip_key(part.key)}`
    return render_clipped_sketch_fill(
      clipId,
      `<path d="${body}" />`,
      part.rect,
      part.accent,
      rand,
    )
  }
  const pat = pattern_url(part.fill, ctx.prefix)
  return pat ? `<path class="lf-fill" d="${body}" fill="${pat}" />` : ''
}

function render_store_geometry(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  if (part.plane) return render_iso_store_top_face(part, ctx, rand)
  const { body, cap } = store_outline_path(part.rect)
  const overlay = render_store_fill_overlay(part, ctx, body, rand)
  return render_layered(
    `<path class="lf-face is-surface" d="${body}" />`,
    `${overlay}<path class="lf-store-cap" d="${cap}" />`,
    `<path class="lf-face is-frame" d="${body}" />`,
  )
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
    ? `<circle class="lf-fill" cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" fill="${pat}" />`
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
    return `<circle class="lf-face lf-state-dot" cx="${scx}" cy="${scy}" r="${fmt(r)}" />`
  }
  const innerR = Math.max(3, r * 0.58)
  return `<circle class="lf-face lf-state-ring" cx="${scx}" cy="${scy}" r="${fmt(r)}" /><circle class="lf-state-dot" cx="${scx}" cy="${scy}" r="${fmt(innerR)}" />`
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
  const geom = `cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}"`
  if (!ctx.variant.handDrawn && !fillEl) {
    return `<circle class="lf-face" ${geom} />`
  }
  const frame = ctx.variant.handDrawn
    ? `<path class="lf-face is-frame" d="${sketchCircle(cx, cy, r, rand)}" />`
    : `<circle class="lf-face is-frame" ${geom} />`
  return render_layered(
    `<circle class="lf-face is-surface" ${geom} />`,
    fillEl,
    frame,
  )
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

function render_diamond_fill(
  part: PlannedPart,
  ctx: GeometryContext,
  d: string,
  rand: () => number,
): string {
  if (ctx.variant.handDrawn && part.fill === 'hatch') {
    const clipId = `${ctx.prefix}-clip-${sanitize_clip_key(part.key)}`
    return render_clipped_sketch_fill(
      clipId,
      `<path d="${d}" />`,
      part.rect,
      part.accent,
      rand,
    )
  }
  const pat = pattern_url(part.fill, ctx.prefix)
  return pat ? `<path class="lf-fill" d="${d}" fill="${pat}" />` : ''
}

function render_diamond_geometry(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  const cornerR = Math.min(4, ctx.variant.cornerRadius)
  const d = diamond_path(part.rect, cornerR)
  const fillEl = render_diamond_fill(part, ctx, d, rand)
  if (!ctx.variant.handDrawn && !fillEl) {
    return `<path class="lf-face" d="${d}" />`
  }
  const frame = ctx.variant.handDrawn
    ? `<path class="lf-face is-frame" d="${sketch_diamond_outline(part.rect, rand)}" />`
    : `<path class="lf-face is-frame" d="${d}" />`
  return render_layered(
    `<path class="lf-face is-surface" d="${d}" />`,
    fillEl,
    frame,
  )
}

/* ---------- Cards (3-Layer Stacked Deck) --------------------------------- */

function render_cards_layer(
  rect: Rect,
  rx: number,
  handDrawn: boolean,
  rand: () => number,
): string {
  const { x, y, w, h } = rect
  const geom = `x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(rx)}"`
  if (handDrawn) {
    const d = sketchRect(x, y, w, h, rand, { doubleStroke: false })
    return `<rect class="lf-cards-back is-surface" ${geom} /><path class="lf-cards-back is-frame" d="${d}" />`
  }
  return `<rect class="lf-cards-back" ${geom} />`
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
  const rx = resolveRectRadius(part, ctx.variant)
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

/* ---------- Calibrated 1D Axis (`axis` shape) ---------------------------- */

function fallback_axis(part: PlannedPart): PlannedAxis {
  const midY = part.rect.y + part.rect.h / 2
  return {
    dir: 'lr',
    start: [part.rect.x, midY],
    end: [part.rect.x + part.rect.w, midY],
    arrow: 'none',
    ticks: [],
  }
}

function axis_marker_attrs(
  arrow: PlannedAxis['arrow'],
  arrowRef: string | undefined,
): { readonly 'marker-start'?: string; readonly 'marker-end'?: string } {
  if (!arrowRef || arrow === 'none') return {}
  if (arrow === 'start') return { 'marker-start': arrowRef }
  if (arrow === 'both') {
    return { 'marker-start': arrowRef, 'marker-end': arrowRef }
  }
  return { 'marker-end': arrowRef }
}

function axis_label_class(vertical: boolean, mono: boolean): string {
  const base = vertical ? 'lf-axis-label is-vertical' : 'lf-axis-label'
  return mono ? `${base} is-mono` : base
}

function axis_tick_label(
  label: string,
  tx: number,
  ty: number,
  vertical: boolean,
  mono: boolean,
): string {
  return renderGlyphText({
    text: label,
    x: vertical ? tx + 10 : tx,
    y: vertical ? ty : ty + 14,
    className: axis_label_class(vertical, mono),
    anchor: vertical ? 'start' : 'middle',
  })
}

function render_axis_tick(
  tick: PlannedAxisTick,
  vertical: boolean,
  mono: boolean,
): string {
  const [tx, ty] = tick.at
  const mark = vertical
    ? `<path class="lf-axis-tick" d="M ${fmt(tx - 4)} ${fmt(ty)} H ${fmt(tx + 4)}" />`
    : `<path class="lf-axis-tick" d="M ${fmt(tx)} ${fmt(ty - 4)} V ${fmt(ty + 4)}" />`
  return tick.label
    ? `${mark}${axis_tick_label(tick.label, tx, ty, vertical, mono)}`
    : mark
}

function render_axis_unit(axis: PlannedAxis): string {
  if (!axis.unit) return ''
  const vertical = axis.dir === 'tb'
  const [ex, ey] = axis.end
  return renderGlyphText({
    text: axis.unit,
    x: vertical ? ex : ex + 10,
    y: vertical ? ey + 14 : ey,
    className: 'lf-axis-unit',
    anchor: vertical ? 'middle' : 'start',
  })
}

function render_axis_title(part: PlannedPart, axis: PlannedAxis): string {
  if (!part.label) return ''
  const vertical = axis.dir === 'tb'
  const x = vertical ? axis.start[0] : (axis.start[0] + axis.end[0]) / 2
  const y = axis.start[1] - 12
  return renderGlyphText({
    text: part.label,
    x,
    y,
    className: part.mono ? 'lf-axis-title is-mono' : 'lf-axis-title',
    anchor: 'middle',
  })
}

function render_axis_geometry(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  const axis = part.axis ?? fallback_axis(part)
  const vertical = axis.dir === 'tb'
  const [sx, sy] = axis.start
  const [ex, ey] = axis.end
  const d = ctx.variant.handDrawn
    ? sketchLine(sx, sy, ex, ey, rand, {
        overshoot: 0,
        doubleStroke: false,
      })
    : `M ${fmt(sx)} ${fmt(sy)} L ${fmt(ex)} ${fmt(ey)}`
  const arrowRef = ctx.arrowRef ?? `url(#${ctx.prefix}-arrow)`
  const lineAttrs = formatAttrs({
    class: 'lf-axis-line lf-draw',
    d,
    pathLength: 1,
    ...axis_marker_attrs(axis.arrow, arrowRef),
  })
  const ticks = axis.ticks
    .map((tick) => render_axis_tick(tick, vertical, Boolean(part.mono)))
    .join('')
  return `<path${lineAttrs} />${ticks}${render_axis_unit(axis)}${render_axis_title(part, axis)}`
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

function render_record_header_under(
  part: PlannedPart,
  headerH: number,
  rx: number,
): string {
  if (!part.label || headerH <= 0) return ''
  const { x, y, w } = part.rect
  const band = `<path class="lf-record-header" d="${top_rounded_band_path(part.rect, headerH, rx)}" />`
  const sep = `<path class="lf-record-sep" d="M ${fmt(x)} ${fmt(y + headerH)} H ${fmt(x + w)}" />`
  return `${band}${sep}`
}

function render_record_header_title(
  part: PlannedPart,
  headerH: number,
): string {
  if (!part.label || headerH <= 0) return ''
  const { x, y, w } = part.rect
  return renderGlyphText({
    text: part.label,
    x: x + w / 2,
    y: y + headerH / 2,
    lineHeight: 15,
    className: part.mono
      ? 'lf-label lf-record-title is-mono'
      : 'lf-label lf-record-title',
    anchor: 'middle',
    halo: false,
  })
}

function render_record_row_sep(
  rect: Rect,
  rowTop: number,
  index: number,
): string {
  if (index <= 0) return ''
  return `<path class="lf-record-row-sep" d="M ${fmt(rect.x)} ${fmt(rowTop)} H ${fmt(rect.x + rect.w)}" />`
}

function field_color_attrs(
  baseCls: string,
  field: FieldEntry,
): { readonly className: string; readonly styleAttr: string } {
  if (field.color === undefined) {
    return { className: baseCls, styleAttr: '' }
  }
  const cls = colorClass(field.color, false)
  const style = colorStyleDeclaration(field.color, false)
  const className = cls
    ? `${baseCls} has-color ${cls}`
    : `${baseCls} has-color`
  const styleAttr = style ? ` style="${escapeXml(style)}"` : ''
  return { className, styleAttr }
}

function render_record_row_wash(
  field: FieldEntry,
  rect: Rect,
  rowTop: number,
  rowH: number,
): string {
  if (field.color === undefined) return ''
  const { className, styleAttr } = field_color_attrs(
    'lf-record-row-tint',
    field,
  )
  return `<rect class="${className}"${styleAttr} x="${fmt(rect.x)}" y="${fmt(rowTop)}" width="${fmt(rect.w)}" height="${fmt(rowH)}" />`
}

function render_record_row_badge(
  field: FieldEntry,
  rect: Rect,
  rowTop: number,
  rowH: number,
): string {
  if (!field.badge) return ''
  const badgeW = badgeWidthPx(field.badge)
  const namePx = estimateTextWidthPx(field.name, 11.5, false)
  const bx = rect.x + 10 + namePx + 6
  if (bx + badgeW > rect.x + rect.w - 8) return ''
  const bh = Math.min(13, Math.max(10, rowH - 5))
  const by = rowTop + (rowH - bh) / 2
  const { className, styleAttr } = field_color_attrs(
    'lf-record-badge-wrap',
    field,
  )
  return `<g class="${className}"${styleAttr}><rect class="lf-record-badge-bg" x="${fmt(bx)}" y="${fmt(by)}" width="${fmt(badgeW)}" height="${fmt(bh)}" rx="3" /><text class="lf-record-badge" x="${fmt(bx + badgeW / 2)}" y="${fmt(rowTop + rowH / 2)}">${escapeXml(field.badge)}</text></g>`
}

function render_record_row_text(
  field: FieldEntry,
  rect: Rect,
  rowTop: number,
  rowH: number,
): string {
  const { x, w } = rect
  const midY = fmt(rowTop + rowH / 2)
  const name = `<text class="lf-record-name" x="${fmt(x + 10)}" y="${midY}">${escapeXml(field.name)}</text>`
  const badge = render_record_row_badge(field, rect, rowTop, rowH)
  const type = field.type
    ? `<text class="lf-record-type" x="${fmt(x + w - 10)}" y="${midY}">${escapeXml(field.type)}</text>`
    : ''
  return `${name}${badge}${type}`
}

function render_record_geometry(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  const rx = resolveRectRadius(part, ctx.variant)
  const fields = part.parsedFields ?? []
  const headerRows = part.label ? 1.25 : 0
  const totalRows = Math.max(1, headerRows + fields.length)
  const rowH = part.rect.h / totalRows
  const headerH = headerRows * rowH
  const rowWashes = fields
    .map((field, idx) =>
      render_record_row_wash(
        field,
        part.rect,
        part.rect.y + headerH + idx * rowH,
        rowH,
      ),
    )
    .join('')
  const clippedWashes = wrap_clipped_washes(
    rowWashes,
    part,
    rx,
    `${ctx.prefix}-rec`,
  )
  const rowSeps = fields
    .map((_, idx) =>
      render_record_row_sep(
        part.rect,
        part.rect.y + headerH + idx * rowH,
        idx,
      ),
    )
    .join('')
  const rowTexts = fields
    .map((field, idx) =>
      render_record_row_text(
        field,
        part.rect,
        part.rect.y + headerH + idx * rowH,
        rowH,
      ),
    )
    .join('')
  const underFrame = `${clippedWashes}${render_record_header_under(part, headerH, rx)}${rowSeps}`
  const overFrame = `${render_record_header_title(part, headerH)}${rowTexts}`
  return render_rect_box(
    part.rect,
    part,
    ctx,
    rx,
    rand,
    underFrame,
    overFrame,
  )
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
    className: 'lf-packet-offset',
  })
  return `<path class="lf-packet-tick" d="M ${sx} ${fmt(y - 3)} V ${fmt(y)}" />${label}`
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
    ? `lf-packet-cell-tint has-color ${cls}`
    : 'lf-packet-cell-tint has-color'
  const styleAttr = style ? ` style="${escapeXml(style)}"` : ''
  return `<rect class="${className}"${styleAttr} x="${fmt(cx)}" y="${fmt(topY)}" width="${fmt(Math.max(1, cw))}" height="${fmt(Math.max(1, cellH))}" />`
}

function render_packet_cell_badge(
  field: FieldEntry,
  cx: number,
  cw: number,
  cellTop: number,
  cellH: number,
): string {
  if (!field.badge || cellH < 28) return ''
  const badgeW = badgeWidthPx(field.badge)
  if (cw < badgeW + 6) return ''
  const bx = cx + cw - badgeW - 3
  const by = cellTop + 3
  const { className, styleAttr } = field_color_attrs(
    'lf-packet-badge-wrap',
    field,
  )
  return `<g class="${className}"${styleAttr}><rect class="lf-packet-badge-bg" x="${fmt(bx)}" y="${fmt(by)}" width="${fmt(badgeW)}" height="12" rx="2.5" /><text class="lf-packet-badge" x="${fmt(bx + badgeW / 2)}" y="${fmt(by + 6)}">${escapeXml(field.badge)}</text></g>`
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
  const nameEl = `<text class="lf-packet-name" x="${fmt(midX)}" y="${fmt(nameY)}">${escapeXml(field.name)}</text>`
  const bitsEl = showBits
    ? `<text class="lf-packet-bits" x="${fmt(midX)}" y="${fmt(midY + 8)}">${field.bits}b</text>`
    : ''
  return `${nameEl}${bitsEl}`
}

function render_packet_header_sep(
  part: PlannedPart,
  hasHeader: boolean,
): string {
  if (!part.label || !hasHeader) return ''
  const { x, y, w } = part.rect
  return `<path class="lf-packet-sep" d="M ${fmt(x)} ${fmt(y + 18)} H ${fmt(x + w)}" />`
}

function render_packet_caption(
  part: PlannedPart,
  hasHeader: boolean,
): string {
  if (!part.label) return ''
  const { x, y, w, h } = part.rect
  if (hasHeader) {
    return `<text class="lf-packet-title" x="${fmt(x + w / 2)}" y="${fmt(y + 9)}">${escapeXml(part.label)}</text>`
  }
  return renderGlyphText({
    text: part.label,
    x: x + w / 2,
    y: y + h + 11,
    className: 'lf-note',
    anchor: 'middle',
  })
}

function wrap_clipped_washes(
  washes: string,
  part: PlannedPart,
  rx: number,
  prefix: string,
): string {
  if (!washes || rx <= 0) return washes
  const { x, y, w, h } = part.rect
  const clipId = `${prefix}-pkt-${sanitize_clip_key(part.key)}`
  return `<clipPath id="${clipId}"><rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(rx)}" /></clipPath><g clip-path="url(#${clipId})">${washes}</g>`
}

function push_packet_cell(
  field: FieldEntry,
  index: number,
  cx: number,
  cw: number,
  cellTop: number,
  cellH: number,
  y: number,
  bitAcc: number,
  washes: string[],
  seps: string[],
  over: string[],
): void {
  const wash = render_packet_cell_wash(field, cx, cw, cellTop, cellH)
  if (wash) washes.push(wash)
  if (index > 0) {
    seps.push(
      `<path class="lf-packet-sep" d="M ${fmt(cx)} ${fmt(cellTop)} V ${fmt(cellTop + cellH)}" />`,
    )
  }
  over.push(
    render_packet_offset_tick(cx, y, bitAcc),
    render_packet_cell_labels(
      field,
      cx + cw / 2,
      cellTop + cellH / 2,
      cw,
      cellH,
    ),
    render_packet_cell_badge(field, cx, cw, cellTop, cellH),
  )
}

function render_packet_cells(
  part: PlannedPart,
  fields: readonly FieldEntry[],
  cellTop: number,
  cellH: number,
  rx: number,
  prefix: string,
): { readonly underFrame: string; readonly overFrame: string } {
  const { x, y, w } = part.rect
  const totalBits = fields.reduce((acc, f) => acc + (f.bits ?? 1), 0)
  const washes: string[] = []
  const seps: string[] = []
  const over: string[] = []
  let bitAcc = 0
  for (let i = 0; i < fields.length; i += 1) {
    const field = fields[i] as FieldEntry
    const bits = field.bits ?? 1
    const cx = x + (bitAcc / totalBits) * w
    const cw = (bits / totalBits) * w
    push_packet_cell(
      field,
      i,
      cx,
      cw,
      cellTop,
      cellH,
      y,
      bitAcc,
      washes,
      seps,
      over,
    )
    bitAcc += bits
  }
  over.push(render_packet_offset_tick(x + w, y, bitAcc))
  const clippedWashes = wrap_clipped_washes(
    washes.join(''),
    part,
    rx,
    prefix,
  )
  return {
    underFrame: `${clippedWashes}${seps.join('')}`,
    overFrame: over.join(''),
  }
}

function is_patterned_packet_fill(fill: Fill): boolean {
  return PATTERN_FILLS.has(fill) || fill === 'lines'
}

function render_packet_geometry(
  part: PlannedPart,
  ctx: GeometryContext,
  rand: () => number,
): string {
  const rx = Math.min(3, ctx.variant.cornerRadius)
  const fields = part.parsedFields ?? []
  if (fields.length === 0) {
    const words = renderWordsInBox(
      part.label,
      part.sub,
      { ...part.rect, centerY: part.rect.y + part.rect.h / 2 },
      'center',
      is_patterned_packet_fill(part.fill),
    )
    return render_rect_box(part.rect, part, ctx, rx, rand, '', words)
  }
  const hasHeader = Boolean(part.label) && part.rect.h >= 54
  const headerOffset = hasHeader ? 18 : 0
  const cells = render_packet_cells(
    part,
    fields,
    part.rect.y + headerOffset,
    part.rect.h - headerOffset,
    rx,
    ctx.prefix,
  )
  const underFrame = `${cells.underFrame}${render_packet_header_sep(part, hasHeader)}`
  const overFrame = `${render_packet_caption(part, hasHeader)}${cells.overFrame}`
  return render_rect_box(
    part.rect,
    part,
    ctx,
    rx,
    rand,
    underFrame,
    overFrame,
  )
}

/* ---------- Rect-Based Shapes (`box`, `plate`, `bus`, `chip`, `bar`, `region`) */

function render_rect_pattern_fill(
  rect: Rect,
  part: PlannedPart,
  ctx: GeometryContext,
  rx: number,
  rand: () => number,
): string {
  if (ctx.variant.handDrawn && part.fill === 'hatch') {
    return render_sketch_fill(rect, part.accent, rand)
  }
  const pat = pattern_url(part.fill, ctx.prefix)
  return pat
    ? `<rect class="lf-fill" x="${fmt(rect.x)}" y="${fmt(rect.y)}" width="${fmt(rect.w)}" height="${fmt(rect.h)}" rx="${fmt(rx)}" fill="${pat}" />`
    : ''
}

function render_rect_fill(
  rect: Rect,
  part: PlannedPart,
  ctx: GeometryContext,
  rx: number,
  rand: () => number,
): string {
  if (part.fill === 'lines') {
    return renderSkeletonLines(
      rect,
      hasWindowChrome(part) ? CHROME_HEADER_H : 0,
    )
  }
  return render_rect_pattern_fill(rect, part, ctx, rx, rand)
}

function render_rect_frame(
  rect: Rect,
  part: PlannedPart,
  ctx: GeometryContext,
  rx: number,
  rand: () => number,
): string {
  const { x, y, w, h } = rect
  if (ctx.variant.handDrawn) {
    const outline = sketchRect(x, y, w, h, rand, {
      doubleStroke: part.shape !== 'region',
    })
    return `<path class="lf-face is-frame" d="${outline}" />`
  }
  return `<rect class="lf-face is-frame" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(rx)}" />`
}

function needs_layered_rect(
  handDrawn: boolean,
  interior: string,
  overFrame: string,
): boolean {
  return handDrawn || interior.length > 0 || overFrame.length > 0
}

function render_rect_box(
  rect: Rect,
  part: PlannedPart,
  ctx: GeometryContext,
  rx: number,
  rand: () => number,
  underFrame = '',
  overFrame = '',
): string {
  const { x, y, w, h } = rect
  const geom = `x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(rx)}"`
  const chrome = hasWindowChrome(part) ? renderWindowChrome(rect, rx) : ''
  const interior = `${render_rect_fill(rect, part, ctx, rx, rand)}${chrome}${underFrame}`
  if (!needs_layered_rect(ctx.variant.handDrawn, interior, overFrame)) {
    return `<rect class="lf-face" ${geom} />`
  }
  return render_layered(
    `<rect class="lf-face is-surface" ${geom} />`,
    interior,
    render_rect_frame(rect, part, ctx, rx, rand),
    overFrame,
  )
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
    segs.push(`<path class="lf-bus-stripe" d="${d}" />`)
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
  const notch = `<circle class="lf-chip-notch" cx="${fmt(x + 6)}" cy="${fmt(y + 6)}" r="1.6" />`
  return `<path class="lf-chip-pin" d="${segs.join(' ')}" />${notch}`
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
  axis: render_axis_geometry,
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
  const rx = resolveRectRadius(part, ctx.variant)
  const accent = render_rect_accent(part, ctx.variant.handDrawn, rand)
  return render_rect_box(part.rect, part, ctx, rx, rand, accent)
}
