/**
 * Pure SVG part orchestrator for all 13 Blueprint shapes, perpendicular
 * port micro-labels, unified 2.5D isometric projection & extrusion, node
 * badges, link cues, and ANSI/custom color classes.
 */

import {
  colorStyleDeclaration,
  joinStyleDecls,
  withColorClasses,
} from '../ir/index.ts'
import type { PlannedPart, PlannedPort } from '../ir/index.ts'
import {
  classNames,
  escapeXml,
  fmt,
  formatAttrs,
  sanitizeHref,
} from './escape.ts'
import { renderShapeBody } from './geometry.ts'
import { isoPartLiftPx, renderIsoSlab, wrapIsoPlane } from './iso.ts'
import { hashSeed, mulberry32 } from './sketch.ts'
import {
  renderGlyphText,
  renderLinkCue,
  renderNodeBadge,
  renderPartWords,
  resolveLabelPartAlign,
} from './text.ts'
import type { StyleVariantConfig } from './variants.ts'

/**
 * Contextual parameters passed to shape renderers.
 */
export interface ShapeRenderContext {
  readonly prefix: string
  readonly variant: StyleVariantConfig
  readonly seed: number
  readonly index: number
  readonly iso?: boolean
  readonly portLabels?: boolean
  readonly turn?: number
  readonly lit: boolean
  readonly pinned: boolean
  readonly target?: boolean
  readonly dimmed: boolean
  readonly hiddenLayer: boolean
}

const MAX_AUTO_PORT_LABEL_LEN = 14

function resolvePortLabelText(
  port: PlannedPort,
  showLabels: boolean,
): string | undefined {
  if (!showLabels) return undefined
  if (port.label) return port.label
  return port.id.length > 0 && port.id.length <= MAX_AUTO_PORT_LABEL_LEN
    ? port.id
    : undefined
}

function portLabelOffset(port: PlannedPort): {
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

function renderSinglePort(port: PlannedPort, showLabels: boolean): string {
  const [px, py] = port.at
  const pin = `<circle class="bp-port-pin" cx="${fmt(px)}" cy="${fmt(py)}" r="2.6" data-bp-port="${escapeXml(port.id)}" />`
  const text = resolvePortLabelText(port, showLabels)
  if (!text) return pin
  const pos = portLabelOffset(port)
  const lbl = renderGlyphText({
    text,
    x: pos.x,
    y: pos.y,
    className: 'bp-port-label',
    anchor: pos.anchor,
  })
  return `<g class="bp-port">${pin}${lbl}</g>`
}

function renderPorts(part: PlannedPart, ctx: ShapeRenderContext): string {
  if (part.ports.length === 0) return ''
  const showLabels =
    ctx.portLabels !== false &&
    part.portLabels !== false &&
    part.shape !== 'record'
  return part.ports
    .map((port) => renderSinglePort(port, showLabels))
    .join('')
}

function regionBorderFlags(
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

function partClasses(part: PlannedPart, ctx: ShapeRenderContext): string {
  const base = withColorClasses(
    ['bp-part', `is-${part.shape}`, `fill-${part.fill}`],
    part.color,
    part.accent,
  )
  return classNames(base, [
    ...regionBorderFlags(part),
    ['is-state-initial', part.state === 'initial'],
    ['is-state-terminal', part.state === 'terminal'],
    ['is-lit', ctx.lit],
    ['is-pinned', ctx.pinned],
    ['is-target', Boolean(ctx.target)],
    ['is-dim', ctx.dimmed],
    ['is-hidden-layer', ctx.hiddenLayer],
  ])
}

function partStyleAttr(
  part: PlannedPart,
  ctx: ShapeRenderContext,
): string | undefined {
  return joinStyleDecls(
    `--i:${ctx.index}`,
    ctx.turn === undefined ? undefined : `--k:${ctx.turn}`,
    colorStyleDeclaration(part.color, part.accent),
  )
}

function partAriaLabel(part: PlannedPart): string {
  const name = part.label ?? part.shortId ?? part.scopedId
  return part.note ? `${name} — ${part.note}` : name
}

function labelAnchorX(
  part: PlannedPart,
  anchor: 'start' | 'middle' | 'end',
): number {
  if (anchor === 'end') return part.rect.x + part.rect.w
  if (anchor === 'middle') return part.rect.x + part.rect.w / 2
  return part.rect.x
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
    'style': partStyleAttr(part, ctx),
  })
  const anchor = resolveLabelPartAlign(part)
  const body = renderGlyphText({
    text: part.label ?? '',
    x: labelAnchorX(part, anchor),
    y: part.rect.y + part.rect.h / 2,
    className: 'bp-lane',
    anchor,
  })
  return `<g${attrs}>${wrapIsoPlane(body, part.plane)}</g>`
}

function wrapHref(body: string, safeHref: string | undefined): string {
  return safeHref
    ? `<a class="bp-href" href="${escapeXml(safeHref)}">${body}</a>`
    : body
}

function renderPartInner(
  part: PlannedPart,
  ctx: ShapeRenderContext,
  safeHref: string | undefined,
  rand: () => number,
): string {
  const geomCtx = {
    prefix: ctx.prefix,
    variant: ctx.variant,
  }
  const ports = renderPorts(part, ctx)
  const cue = safeHref ? renderLinkCue(part.rect, Boolean(part.badge)) : ''
  const badge = renderNodeBadge(part)
  const planeContent = `${renderShapeBody(part, geomCtx, rand)}${renderPartWords(part)}${cue}${badge}${ports}`
  const faceGroup = wrapIsoPlane(
    planeContent,
    part.plane,
    isoPartLiftPx(part),
  )
  return wrapHref(`${renderIsoSlab(part)}${faceGroup}`, safeHref)
}

/**
 * Renders a single {@link PlannedPart} (all 13 shapes) to an SVG `<g>`
 * string.
 */
export function renderPart(
  part: PlannedPart,
  ctx: ShapeRenderContext,
): string {
  if (part.shape === 'label') return renderLabelPart(part, ctx)
  const rand = mulberry32(hashSeed(ctx.seed, part.key))
  const safeHref = sanitizeHref(part.href)
  const inner = renderPartInner(part, ctx, safeHref, rand)
  const attrs = formatAttrs({
    'class': partClasses(part, ctx),
    'data-bp-id': part.scopedId,
    'data-bp-shape': part.shape,
    'data-bp-layer': part.layer,
    'tabindex': 0,
    'role': safeHref ? 'link' : 'group',
    'aria-label': partAriaLabel(part),
    'style': partStyleAttr(part, ctx),
  })
  return `<g${attrs}>${inner}</g>`
}
