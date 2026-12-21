/**
 * SVG renderers for `sequence` diagram vertical dashed lifelines and
 * combined fragment frames (`alt`, `else`, `loop`, `opt`) with pentagon
 * keyword tabs and horizontal dashed `else` branch dividers.
 */

import type { InteractionSnapshot } from '../interact/state'
import { colorStyleDeclaration, withColorClasses } from '../ir'
import type {
  BlueprintScene,
  PlannedLifeline,
  PlannedPart,
  PlannedSequenceFrame,
} from '../ir'
import { estimateTextWidthPx } from '../route/geom'
import { classNames, escapeXml, fmt, formatAttrs } from './escape'
import { hashSeed, mulberry32, sketchRect } from './sketch'
import { renderGlyphText } from './text'
import type { StyleVariantConfig } from './variants'

export interface SequenceRenderEnv {
  readonly scene: BlueprintScene
  readonly variant: StyleVariantConfig
  readonly active?: InteractionSnapshot
}

function is_hidden(
  layer: string | undefined,
  active: InteractionSnapshot | undefined,
): boolean {
  return Boolean(layer && active?.hiddenLayers.has(layer))
}

function lifeline_classes(
  lifeline: PlannedLifeline,
  active: InteractionSnapshot | undefined,
): string {
  const lit = active?.activeParts.has(lifeline.partId) ?? false
  const base = withColorClasses(['bp-lifeline'], lifeline.color, false)
  return classNames(base, [
    ['is-lit', lit],
    ['is-dim', Boolean(active?.dimmed) && !lit],
    ['is-hidden-layer', is_hidden(lifeline.layer, active)],
  ])
}

function render_lifeline(
  lifeline: PlannedLifeline,
  active: InteractionSnapshot | undefined,
): string {
  const attrs = formatAttrs({
    'class': lifeline_classes(lifeline, active),
    'data-bp-lifeline': lifeline.partId,
    'data-bp-layer': lifeline.layer,
    'style': colorStyleDeclaration(lifeline.color, false),
  })
  const sx = fmt(lifeline.x)
  const y1 = fmt(lifeline.y1)
  const y2 = fmt(lifeline.y2)
  return `<g${attrs}><line class="bp-lifeline-rail" x1="${sx}" y1="${y1}" x2="${sx}" y2="${y2}" /></g>`
}

/**
 * Renders all vertical dashed lifelines for a `sequence` scene.
 */
export function renderLifelines(env: SequenceRenderEnv): string {
  const { lifelines } = env.scene
  if (!lifelines || lifelines.length === 0) return ''
  const inner = lifelines
    .map((line) => render_lifeline(line, env.active))
    .join('')
  return `<g class="bp-lifelines">${inner}</g>`
}

function format_condition(label: string): string {
  const trimmed = label.trim()
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) return trimmed
  return `[${trimmed}]`
}

function frame_contains_active_part(
  frame: PlannedSequenceFrame,
  parts: readonly PlannedPart[],
  active: InteractionSnapshot | undefined,
): boolean {
  if (!active || active.activeParts.size === 0) return false
  const left = frame.rect.x
  const right = frame.rect.x + frame.rect.w
  return parts.some((part) => {
    if (!active.activeParts.has(part.scopedId)) return false
    const cx = part.rect.x + part.rect.w / 2
    return cx >= left && cx <= right
  })
}

function frame_classes(
  frame: PlannedSequenceFrame,
  env: SequenceRenderEnv,
): string {
  const lit = frame_contains_active_part(frame, env.scene.parts, env.active)
  const base = withColorClasses(
    ['bp-seq-frame', `is-${frame.kind}`],
    frame.color,
    false,
  )
  return classNames(base, [
    ['is-lit', lit],
    ['is-dim', Boolean(env.active?.dimmed) && !lit],
    ['is-hidden-layer', is_hidden(frame.layer, env.active)],
  ])
}

function render_frame_outline(
  frame: PlannedSequenceFrame,
  env: SequenceRenderEnv,
): string {
  const { x, y, w, h } = frame.rect
  const rx = Math.min(4, Math.max(0, env.variant.cornerRadius))
  if (env.variant.handDrawn) {
    const rand = mulberry32(hashSeed(env.scene.seed, `seqf:${frame.key}`))
    const d = sketchRect(x, y, w, h, rand, { doubleStroke: false })
    return `<path class="bp-seq-frame-box" d="${d}" />`
  }
  return `<rect class="bp-seq-frame-box" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(rx)}" />`
}

function render_frame_header(frame: PlannedSequenceFrame): string {
  const { x, y } = frame.rect
  const tabW = Math.max(32, estimateTextWidthPx(frame.kind, 9.5, true) + 16)
  const tabH = 18
  const chamfer = 6
  const d = [
    `M ${fmt(x)} ${fmt(y)}`,
    `H ${fmt(x + tabW)}`,
    `V ${fmt(y + tabH - chamfer)}`,
    `L ${fmt(x + tabW - chamfer)} ${fmt(y + tabH)}`,
    `H ${fmt(x)}`,
    'Z',
  ].join(' ')
  const kx = fmt(x + (tabW - chamfer * 0.4) / 2)
  const ky = y + tabH / 2
  const tab = `<path class="bp-seq-frame-tab" d="${d}" /><text class="bp-seq-frame-kind" x="${kx}" y="${fmt(ky)}">${escapeXml(frame.kind)}</text>`
  if (!frame.label) return tab
  const cond = renderGlyphText({
    text: format_condition(frame.label),
    x: x + tabW + 8,
    y: ky,
    className: 'bp-seq-frame-cond',
  })
  return `${tab}${cond}`
}

function render_frame_divider(
  frame: PlannedSequenceFrame,
  dy: number,
  label: string | undefined,
): string {
  const { x, w } = frame.rect
  const sy = fmt(dy)
  const line = `<line class="bp-seq-frame-div" x1="${fmt(x)}" y1="${sy}" x2="${fmt(x + w)}" y2="${sy}" />`
  if (!label) return line
  const cond = renderGlyphText({
    text: format_condition(label),
    x: x + 10,
    y: dy + 11,
    className: 'bp-seq-frame-cond',
  })
  return `${line}${cond}`
}

function render_frame_dividers(frame: PlannedSequenceFrame): string {
  const { dividerYs, dividerLabels } = frame
  if (!dividerYs || dividerYs.length === 0) return ''
  return dividerYs
    .map((dy, idx) => render_frame_divider(frame, dy, dividerLabels?.[idx]))
    .join('')
}

function render_sequence_frame(
  frame: PlannedSequenceFrame,
  env: SequenceRenderEnv,
): string {
  const attrs = formatAttrs({
    'class': frame_classes(frame, env),
    'data-bp-frame': frame.key,
    'data-bp-kind': frame.kind,
    'data-bp-layer': frame.layer,
    'style': colorStyleDeclaration(frame.color, false),
  })
  return `<g${attrs}>${render_frame_outline(frame, env)}${render_frame_header(frame)}${render_frame_dividers(frame)}</g>`
}

/**
 * Renders all combined fragment frames (`alt`, `else`, `loop`, `opt`) for a
 * `sequence` scene.
 */
export function renderSequenceFrames(env: SequenceRenderEnv): string {
  const { frames } = env.scene
  if (!frames || frames.length === 0) return ''
  const inner = frames
    .map((frame) => render_sequence_frame(frame, env))
    .join('')
  return `<g class="bp-seq-frames">${inner}</g>`
}
