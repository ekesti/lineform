/**
 * Pure SVG geometry renderers for all 8 Blueprint part shapes (`box`,
 * `plate`, `store`, `bus`, `chip`, `circle`, `bar`, `label`), plus ports,
 * link cues, text halos, and isometric slabs.
 */

import type {
  Fill,
  PlannedPart,
  PlannedPort,
  Point,
  Rect,
} from '../ir/index.ts'
import {
  classNames,
  escapeXml,
  fmt,
  formatAttrs,
  sanitizeHref,
} from './escape.ts'
import {
  hashSeed,
  mulberry32,
  sketchCircle,
  sketchHatch,
  sketchLine,
  sketchRect,
} from './sketch.ts'
import type { StyleVariantConfig } from './variants.ts'

/**
 * Contextual parameters passed to shape renderers.
 */
export interface ShapeRenderContext {
  readonly prefix: string
  readonly variant: StyleVariantConfig
  readonly seed: number
  readonly index: number
  readonly turn?: number
  readonly lit: boolean
  readonly pinned: boolean
  readonly dimmed: boolean
  readonly hiddenLayer: boolean
}

const PATTERN_FILLS = new Set<Fill>(['hatch', 'dots', 'grid', 'accent'])

function patternUrl(fill: Fill, prefix: string): string | undefined {
  return PATTERN_FILLS.has(fill) ? `url(#${prefix}-${fill})` : undefined
}

function storeOutlinePath(rect: Rect): {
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

function sanitizeClipKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9_-]/g, '-')
}

function renderClippedSketchFill(
  clipId: string,
  clipShape: string,
  part: PlannedPart,
  rand: () => number,
): string {
  const hatch = renderSketchFill(part.rect, part.accent, rand, clipId)
  if (!hatch) return ''
  return `<clipPath id="${clipId}">${clipShape}</clipPath>${hatch}`
}

function renderStoreGeometry(
  part: PlannedPart,
  ctx: ShapeRenderContext,
  rand: () => number,
): string {
  const { body, cap } = storeOutlinePath(part.rect)
  const pat = patternUrl(part.fill, ctx.prefix)
  const fillEl = pat
    ? `<path class="bp-fill" d="${body}" fill="${pat}" />`
    : ''
  const clipId = `${ctx.prefix}-clip-${sanitizeClipKey(part.key)}`
  const hatchOverlay =
    ctx.variant.handDrawn && part.fill === 'hatch'
      ? renderClippedSketchFill(clipId, `<path d="${body}" />`, part, rand)
      : fillEl
  return [
    `<path class="bp-face" d="${body}" />`,
    hatchOverlay,
    `<path class="bp-store-cap" d="${cap}" />`,
  ].join('')
}

function renderSketchFill(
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

function renderCircleFill(
  part: PlannedPart,
  ctx: ShapeRenderContext,
  cx: number,
  cy: number,
  r: number,
  rand: () => number,
): string {
  if (ctx.variant.handDrawn && part.fill === 'hatch') {
    const clipId = `${ctx.prefix}-clip-${sanitizeClipKey(part.key)}`
    const shape = `<circle cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" />`
    return renderClippedSketchFill(clipId, shape, part, rand)
  }
  const pat = patternUrl(part.fill, ctx.prefix)
  return pat
    ? `<circle class="bp-fill" cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" fill="${pat}" />`
    : ''
}

function renderCircleGeometry(
  part: PlannedPart,
  ctx: ShapeRenderContext,
  rand: () => number,
): string {
  const { x, y, w, h } = part.rect
  const cx = x + w / 2
  const cy = y + h / 2
  const r = Math.min(w, h) / 2
  const fillEl = renderCircleFill(part, ctx, cx, cy, r, rand)

  if (ctx.variant.handDrawn) {
    const d = sketchCircle(cx, cy, r, rand)
    return `<circle class="bp-face" cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" stroke="none" />${fillEl}<path class="bp-face" d="${d}" fill="none" />`
  }

  return `<circle class="bp-face" cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(r)}" />${fillEl}`
}

function rectRadius(
  part: PlannedPart,
  variant: StyleVariantConfig,
): number {
  if (part.plane) return 6
  if (part.shape === 'bar') return Math.min(2, variant.cornerRadius)
  return variant.cornerRadius
}

function renderRectBase(
  part: PlannedPart,
  ctx: ShapeRenderContext,
  rand: () => number,
): string {
  const { x, y, w, h } = part.rect
  const rx = rectRadius(part, ctx.variant)
  const pat = patternUrl(part.fill, ctx.prefix)
  const fillOverlay =
    ctx.variant.handDrawn && part.fill === 'hatch'
      ? renderSketchFill(part.rect, part.accent, rand)
      : pat
        ? `<rect class="bp-fill" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(rx)}" fill="${pat}" />`
        : ''

  if (ctx.variant.handDrawn) {
    const outline = sketchRect(x, y, w, h, rand)
    return [
      `<rect class="bp-face" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(rx)}" stroke="none" />`,
      fillOverlay,
      `<path class="bp-face" d="${outline}" fill="none" />`,
    ].join('')
  }

  return `<rect class="bp-face" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(rx)}" />${fillOverlay}`
}

function renderBusStripes(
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

function renderChipPins(rect: Rect): string {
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

function renderBarTicks(rect: Rect): string {
  const { x, y, w, h } = rect
  const d = `M ${fmt(x)} ${fmt(y - 2)} V ${fmt(y + h + 2)} M ${fmt(x + w)} ${fmt(y - 2)} V ${fmt(y + h + 2)}`
  return `<path class="bp-bus-stripe" d="${d}" />`
}

function renderRectAccent(
  part: PlannedPart,
  handDrawn: boolean,
  rand: () => number,
): string {
  if (part.shape === 'bus') {
    return renderBusStripes(part.rect, handDrawn, rand)
  }
  if (part.shape === 'chip') return renderChipPins(part.rect)
  if (part.shape === 'bar') return renderBarTicks(part.rect)
  return ''
}

function renderShapeBody(
  part: PlannedPart,
  ctx: ShapeRenderContext,
  rand: () => number,
): string {
  if (part.shape === 'circle') return renderCircleGeometry(part, ctx, rand)
  if (part.shape === 'store') return renderStoreGeometry(part, ctx, rand)
  const base = renderRectBase(part, ctx, rand)
  return `${base}${renderRectAccent(part, ctx.variant.handDrawn, rand)}`
}

function renderIsoSlab(part: PlannedPart): string {
  if (!part.plane || !part.drop) return ''
  const { x, y, w, h } = part.rect
  return [
    `<g transform="translate(0 ${fmt(part.drop)})">`,
    `<g transform="${escapeXml(part.plane)}">`,
    `<rect class="bp-slab" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="6" />`,
    '</g></g>',
  ].join('')
}

function planTextPlacement(
  part: PlannedPart,
  noted: boolean,
): {
  readonly label: Point
  readonly note: Point
  readonly center: boolean
} {
  const { x, y, w, h } = part.rect
  const center = part.shape === 'circle'
  const left = center ? x + w / 2 : x + 10
  const midY = part.shape === 'store' ? y + h * 0.54 : y + h / 2
  return {
    label: [left, noted ? midY - 2 : midY + 4.5],
    note: [left, midY + 12],
    center,
  }
}

function textPlacement(part: PlannedPart): {
  readonly label: Point
  readonly note: Point
  readonly center: boolean
} {
  const noted = Boolean(part.note)
  if (!part.plane) return planTextPlacement(part, noted)
  const { x, y, h } = part.rect
  return {
    label: [x + 12, y + h - (noted ? 22 : 12)],
    note: [x + 12, y + h - 9],
    center: false,
  }
}

function renderHaloText(
  text: string,
  pos: Point,
  cls: string,
  withHalo: boolean,
): string {
  const escaped = escapeXml(text)
  const x = fmt(pos[0])
  const y = fmt(pos[1])
  const halo = withHalo
    ? `<text class="${cls} bp-halo" x="${x}" y="${y}" aria-hidden="true">${escaped}</text>`
    : ''
  return `${halo}<text class="${cls}" x="${x}" y="${y}">${escaped}</text>`
}

function renderPartWords(part: PlannedPart): string {
  const spot = textPlacement(part)
  const withHalo = part.fill !== 'solid'
  const suffix = spot.center ? ' is-center' : ''
  const out: string[] = []
  if (part.label) {
    out.push(
      renderHaloText(part.label, spot.label, `bp-label${suffix}`, withHalo),
    )
  }
  if (part.note) {
    out.push(
      renderHaloText(part.note, spot.note, `bp-note${suffix}`, withHalo),
    )
  }
  return out.join('')
}

function portLabelOffset(port: PlannedPort): {
  readonly x: number
  readonly y: number
  readonly anchor: string
} {
  const [px, py] = port.at
  if (port.side === 'n') return { x: px, y: py - 6, anchor: 'middle' }
  if (port.side === 's') return { x: px, y: py + 12, anchor: 'middle' }
  if (port.side === 'w') return { x: px - 6, y: py + 3, anchor: 'end' }
  return { x: px + 6, y: py + 3, anchor: 'start' }
}

function renderPorts(ports: readonly PlannedPort[]): string {
  if (ports.length === 0) return ''
  const out: string[] = []
  for (const port of ports) {
    const [px, py] = port.at
    const pin = `<circle class="bp-port-pin" cx="${fmt(px)}" cy="${fmt(py)}" r="2.6" data-bp-port="${escapeXml(port.id)}" />`
    if (!port.label) {
      out.push(pin)
      continue
    }
    const offset = portLabelOffset(port)
    const lbl = `<text class="bp-port-label" x="${fmt(offset.x)}" y="${fmt(offset.y)}" text-anchor="${offset.anchor}">${escapeXml(port.label)}</text>`
    out.push(`<g class="bp-port">${pin}${lbl}</g>`)
  }
  return out.join('')
}

function renderLinkCue(rect: Rect): string {
  const x = rect.x + rect.w - 12
  const y = rect.y + 5
  const d = `M ${fmt(x + 2)} ${fmt(y)} H ${fmt(x + 7)} V ${fmt(y + 5)} M ${fmt(x + 7)} ${fmt(y)} L ${fmt(x + 1)} ${fmt(y + 6)}`
  return `<path class="bp-link-cue" d="${d}" aria-hidden="true" />`
}

function partClasses(part: PlannedPart, ctx: ShapeRenderContext): string {
  return classNames(
    ['bp-part', `is-${part.shape}`, `fill-${part.fill}`],
    [
      ['is-accent', part.accent],
      ['is-lit', ctx.lit],
      ['is-pinned', ctx.pinned],
      ['is-dim', ctx.dimmed],
      ['is-hidden-layer', ctx.hiddenLayer],
    ],
  )
}

function partStyleAttr(ctx: ShapeRenderContext): string {
  const base = `--i:${ctx.index}`
  return ctx.turn === undefined ? base : `${base};--k:${ctx.turn}`
}

function partAriaLabel(part: PlannedPart): string {
  const name = part.label ?? part.shortId ?? part.scopedId
  return part.note ? `${name} — ${part.note}` : name
}

function renderLabelPart(
  part: PlannedPart,
  ctx: ShapeRenderContext,
): string {
  const attrs = formatAttrs({
    'class': partClasses(part, ctx),
    'data-bp-id': part.scopedId,
    'data-bp-shape': part.shape,
    'data-bp-layer': part.layer,
    'style': partStyleAttr(ctx),
  })
  const text = escapeXml(part.label ?? '')
  const x = fmt(part.rect.x)
  const y = fmt(part.rect.y + part.rect.h / 2 + 3.5)
  return `<g${attrs}><text class="bp-lane" x="${x}" y="${y}">${text}</text></g>`
}

function wrapPartBody(
  part: PlannedPart,
  planeContent: string,
  ports: string,
  safeHref: string | undefined,
): string {
  const faceGroup = part.plane
    ? `<g transform="${escapeXml(part.plane)}">${planeContent}</g>`
    : planeContent
  const body = `${renderIsoSlab(part)}${faceGroup}${ports}`
  return safeHref
    ? `<a class="bp-href" href="${escapeXml(safeHref)}">${body}</a>`
    : body
}

/**
 * Renders a single {@link PlannedPart} (all 8 shapes) to an SVG `<g>`
 * string.
 */
export function renderPart(
  part: PlannedPart,
  ctx: ShapeRenderContext,
): string {
  if (part.shape === 'label') return renderLabelPart(part, ctx)

  const rand = mulberry32(hashSeed(ctx.seed, part.key))
  const safeHref = sanitizeHref(part.href)
  const planeContent = `${renderShapeBody(part, ctx, rand)}${renderPartWords(part)}${safeHref ? renderLinkCue(part.rect) : ''}`
  const wrapped = wrapPartBody(
    part,
    planeContent,
    renderPorts(part.ports),
    safeHref,
  )

  const attrs = formatAttrs({
    'class': partClasses(part, ctx),
    'data-bp-id': part.scopedId,
    'data-bp-shape': part.shape,
    'data-bp-layer': part.layer,
    'tabindex': 0,
    'role': safeHref ? 'link' : 'group',
    'aria-label': partAriaLabel(part),
    'style': partStyleAttr(ctx),
  })

  return `<g${attrs}>${wrapped}</g>`
}
