/**
 * Pure SVG part orchestrator for all 14 Lineform shapes, perpendicular port
 * micro-labels, unified 2.5D isometric projection & extrusion, pluggable
 * `icon=` / `art=` SVG assets, node badges, link cues, and ANSI/custom
 * color classes.
 */

import {
  colorStyleDeclaration,
  joinStyleDecls,
  withColorClasses,
} from '../ir'
import type {
  AssetResolver,
  PlannedPart,
  PlannedPort,
  Rect,
  SymbolDef,
} from '../ir'
import {
  computeArtRect,
  computeIconSlot,
  renderSvgAsset,
  resolveSvgAsset,
} from './assets'
import {
  classNames,
  escapeXml,
  fmt,
  formatAttrs,
  sanitizeHref,
} from './escape'
import { renderShapeBody } from './geometry'
import { isoPartLiftPx, renderIsoSlab, wrapIsoPlane } from './iso'
import { hashSeed, mulberry32 } from './sketch'
import {
  renderGlyphText,
  renderLinkCue,
  renderNodeBadge,
  renderPartWords,
  resolveLabelPartAlign,
} from './text'
import type { StyleVariantConfig } from './variants'

/**
 * Contextual parameters passed to shape renderers.
 */
export interface ShapeRenderContext {
  readonly prefix: string
  readonly variant: StyleVariantConfig
  readonly seed: number
  readonly index: number
  readonly iso?: boolean
  readonly isoSlabLabel?: boolean
  readonly portLabels?: boolean
  readonly turn?: number
  readonly icons?: AssetResolver
  readonly art?: AssetResolver
  readonly symbols?: Readonly<Record<string, SymbolDef>>
  readonly arrowRef?: string
  readonly lit: boolean
  readonly pinned: boolean
  readonly target?: boolean
  readonly dimmed: boolean
  readonly hiddenLayer: boolean
}

const MAX_AUTO_PORT_LABEL_LEN = 14

function resolve_port_label_text(
  port: PlannedPort,
  showLabels: boolean,
): string | undefined {
  if (!showLabels) return undefined
  if (port.label) return port.label
  return port.id.length > 0 && port.id.length <= MAX_AUTO_PORT_LABEL_LEN
    ? port.id
    : undefined
}

function port_label_offset(port: PlannedPort): {
  readonly x: number
  readonly y: number
  readonly anchor: 'start' | 'end'
} {
  const [px, py] = port.at
  if (port.side === 'e') return { x: px + 4, y: py - 7, anchor: 'start' }
  if (port.side === 'w') return { x: px - 4, y: py - 7, anchor: 'end' }
  if (port.side === 'n') return { x: px + 5, y: py - 5, anchor: 'start' }
  return { x: px + 5, y: py + 7, anchor: 'start' }
}

function render_single_port(
  port: PlannedPort,
  showLabels: boolean,
): string {
  const [px, py] = port.at
  const pin = `<circle class="lf-port-pin" cx="${fmt(px)}" cy="${fmt(py)}" r="2.6" data-lf-port="${escapeXml(port.id)}" />`
  const text = resolve_port_label_text(port, showLabels)
  if (!text) return pin
  const pos = port_label_offset(port)
  const lbl = renderGlyphText({
    text,
    x: pos.x,
    y: pos.y,
    className: 'lf-port-label',
    anchor: pos.anchor,
  })
  return `<g class="lf-port">${pin}${lbl}</g>`
}

function render_ports(part: PlannedPart, ctx: ShapeRenderContext): string {
  if (part.ports.length === 0 || part.shape === 'axis') return ''
  const showLabels =
    ctx.portLabels !== false &&
    part.portLabels !== false &&
    part.shape !== 'record'
  return part.ports
    .map((port) => render_single_port(port, showLabels))
    .join('')
}

function region_border_flags(
  part: PlannedPart,
): readonly (readonly [string, boolean])[] {
  if (part.shape !== 'region') return []
  const border = part.border ?? 'dashed'
  return [
    ['is-dashed', border === 'dashed'],
    ['is-solid-border', border === 'solid'],
    ['is-borderless', border === 'none'],
  ]
}

function part_classes(part: PlannedPart, ctx: ShapeRenderContext): string {
  const base = withColorClasses(
    ['lf-part', `is-${part.shape}`, `fill-${part.fill}`],
    part.color,
    part.accent,
  )
  return classNames(base, [
    ...region_border_flags(part),
    ['is-mono', Boolean(part.mono)],
    ['is-state-initial', part.state === 'initial'],
    ['is-state-terminal', part.state === 'terminal'],
    ['is-lit', ctx.lit],
    ['is-pinned', ctx.pinned],
    ['is-target', Boolean(ctx.target)],
    ['is-dim', ctx.dimmed],
    ['is-hidden-layer', ctx.hiddenLayer],
  ])
}

function part_style_attr(
  part: PlannedPart,
  ctx: ShapeRenderContext,
): string | undefined {
  return joinStyleDecls(
    `--i:${ctx.index}`,
    ctx.turn === undefined ? undefined : `--k:${ctx.turn}`,
    colorStyleDeclaration(part.color, part.accent),
  )
}

function part_aria_label(part: PlannedPart): string {
  const name = part.label ?? part.shortId ?? part.scopedId
  return part.sub ? `${name} — ${part.sub}` : name
}

function label_anchor_x(
  part: PlannedPart,
  anchor: 'start' | 'middle' | 'end',
): number {
  if (anchor === 'end') return part.rect.x + part.rect.w
  if (anchor === 'middle') return part.rect.x + part.rect.w / 2
  return part.rect.x
}

function render_label_part_with_sub(
  part: PlannedPart,
  sub: string,
  x: number,
  cy: number,
  cls: string,
  anchor: 'start' | 'middle' | 'end',
): string {
  const labelLines = part.label ? part.label.split('\n') : []
  const noteLines = sub.split('\n')
  const labelH = labelLines.length * 15
  const gap = labelLines.length > 0 ? 1 : 0
  const topY = cy - (labelH + gap + noteLines.length * 13) / 2
  const labelEl = renderGlyphText({
    text: labelLines,
    x,
    y: topY + 7.5,
    lineHeight: 15,
    className: cls,
    anchor,
  })
  const noteEl = renderGlyphText({
    text: noteLines,
    x,
    y: topY + labelH + gap + 6.5,
    lineHeight: 13,
    className: 'lf-note',
    anchor,
  })
  return `${labelEl}${noteEl}`
}

function render_label_part_words(
  part: PlannedPart,
  anchor: 'start' | 'middle' | 'end',
): string {
  const x = label_anchor_x(part, anchor)
  const cy = part.rect.y + part.rect.h / 2
  const cls = part.mono ? 'lf-lane is-mono' : 'lf-lane'
  if (part.sub) {
    return render_label_part_with_sub(part, part.sub, x, cy, cls, anchor)
  }
  return renderGlyphText({
    text: part.label ?? '',
    x,
    y: cy,
    className: cls,
    anchor,
  })
}

function render_label_part(
  part: PlannedPart,
  ctx: ShapeRenderContext,
): string {
  const attrs = formatAttrs({
    'class': part_classes(part, ctx),
    'data-lf-id': part.scopedId,
    'data-lf-shape': part.shape,
    'data-lf-layer': part.layer,
    'style': part_style_attr(part, ctx),
  })
  const anchor = resolveLabelPartAlign(part)
  const body = render_label_part_words(part, anchor)
  return `<g${attrs}>${wrapIsoPlane(body, part.plane)}</g>`
}

function wrap_href(body: string, safeHref: string | undefined): string {
  return safeHref
    ? `<a class="lf-href" href="${escapeXml(safeHref)}">${body}</a>`
    : body
}

function render_part_assets(
  part: PlannedPart,
  ctx: ShapeRenderContext,
): {
  readonly artSvg: string
  readonly iconSvg: string
  readonly textBoxOverride?: Rect
  readonly textAlignOverride?: 'start' | 'center' | 'end'
  readonly noteCentered: boolean
  readonly hasResolvedArt: boolean
} {
  const resolvers = { icons: ctx.icons, art: ctx.art }
  const isoSlabLabel = Boolean(ctx.isoSlabLabel)
  const artAsset = resolveSvgAsset(part.art, 'art', resolvers, ctx.symbols)
  const artSvg = artAsset
    ? renderSvgAsset(artAsset, computeArtRect(part, isoSlabLabel), 'lf-art')
    : ''
  const iconAsset = resolveSvgAsset(
    part.icon,
    'icon',
    resolvers,
    ctx.symbols,
  )
  if (!iconAsset) {
    return {
      artSvg,
      iconSvg: '',
      noteCentered: false,
      hasResolvedArt: Boolean(artAsset),
    }
  }
  const hasText = Boolean(part.label ?? part.sub)
  const slot = computeIconSlot(part, hasText, isoSlabLabel)
  const iconSvg = renderSvgAsset(iconAsset, slot.iconRect, 'lf-icon')
  return {
    artSvg,
    iconSvg,
    textBoxOverride: slot.textRect,
    textAlignOverride: slot.textAlign,
    noteCentered: Boolean(slot.noteCentered),
    hasResolvedArt: Boolean(artAsset),
  }
}

function render_part_inner(
  part: PlannedPart,
  ctx: ShapeRenderContext,
  safeHref: string | undefined,
  rand: () => number,
): string {
  const geomCtx = {
    prefix: ctx.prefix,
    variant: ctx.variant,
    arrowRef: ctx.arrowRef,
  }
  const assets = render_part_assets(part, ctx)
  const ports = render_ports(part, ctx)
  const cue = safeHref ? renderLinkCue(part.rect, Boolean(part.badge)) : ''
  const badge = renderNodeBadge(part)
  const words = renderPartWords(
    part,
    Boolean(ctx.isoSlabLabel),
    assets.textBoxOverride,
    assets.hasResolvedArt,
    assets.textAlignOverride,
    assets.noteCentered,
  )
  const planeContent = `${renderShapeBody(part, geomCtx, rand)}${assets.artSvg}${assets.iconSvg}${words}${cue}${badge}${ports}`
  const faceGroup = wrapIsoPlane(
    planeContent,
    part.plane,
    isoPartLiftPx(part),
  )
  return wrap_href(
    `${renderIsoSlab(part, ctx.prefix)}${faceGroup}`,
    safeHref,
  )
}

/**
 * Renders a single {@link PlannedPart} (all 14 shapes) to an SVG `<g>`
 * string.
 */
export function renderPart(
  part: PlannedPart,
  ctx: ShapeRenderContext,
): string {
  if (part.shape === 'label') return render_label_part(part, ctx)
  const rand = mulberry32(hashSeed(ctx.seed, part.key))
  const safeHref = sanitizeHref(part.href)
  const inner = render_part_inner(part, ctx, safeHref, rand)
  const attrs = formatAttrs({
    'class': part_classes(part, ctx),
    'data-lf-id': part.scopedId,
    'data-lf-shape': part.shape,
    'data-lf-layer': part.layer,
    'tabindex': 0,
    'role': safeHref ? 'link' : 'group',
    'aria-label': part_aria_label(part),
    'style': part_style_attr(part, ctx),
  })
  return `<g${attrs}>${inner}</g>`
}
