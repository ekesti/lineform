/**
 * SVG renderers for `sequence` diagram vertical dashed lifelines and
 * combined fragment frames (`alt`, `else`, `loop`, `opt`) with pentagon
 * keyword tabs and horizontal dashed `else` branch dividers.
 */

import type { InteractionSnapshot } from '../interact/state.ts'
import type {
  BlueprintScene,
  PlannedLifeline,
  PlannedPart,
  PlannedSequenceFrame,
} from '../ir/index.ts'
import { classNames, escapeXml, fmt, formatAttrs } from './escape.ts'
import { hashSeed, mulberry32, sketchRect } from './sketch.ts'
import { withToneClasses } from './tone.ts'
import type { StyleVariantConfig } from './variants.ts'

export interface SequenceRenderEnv {
  readonly scene: BlueprintScene
  readonly variant: StyleVariantConfig
  readonly active?: InteractionSnapshot
}

function isHidden(
  layer: string | undefined,
  active: InteractionSnapshot | undefined,
): boolean {
  return Boolean(layer && active?.hiddenLayers.has(layer))
}

function lifelineClasses(
  lifeline: PlannedLifeline,
  active: InteractionSnapshot | undefined,
): string {
  const lit = active?.activeParts.has(lifeline.partId) ?? false
  const base = withToneClasses(['bp-lifeline'], lifeline.tone, false)
  return classNames(base, [
    ['is-lit', lit],
    ['is-dim', Boolean(active?.dimmed) && !lit],
    ['is-hidden-layer', isHidden(lifeline.layer, active)],
  ])
}

function renderLifeline(
  lifeline: PlannedLifeline,
  active: InteractionSnapshot | undefined,
): string {
  const attrs = formatAttrs({
    'class': lifelineClasses(lifeline, active),
    'data-bp-lifeline': lifeline.partId,
    'data-bp-layer': lifeline.layer,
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
    .map((line) => renderLifeline(line, env.active))
    .join('')
  return `<g class="bp-lifelines">${inner}</g>`
}

function formatCondition(label: string): string {
  const trimmed = label.trim()
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) return trimmed
  return `[${trimmed}]`
}

function frameContainsActivePart(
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

function frameClasses(
  frame: PlannedSequenceFrame,
  env: SequenceRenderEnv,
): string {
  const lit = frameContainsActivePart(frame, env.scene.parts, env.active)
  const base = withToneClasses(
    ['bp-seq-frame', `is-${frame.kind}`],
    frame.tone,
    false,
  )
  return classNames(base, [
    ['is-lit', lit],
    ['is-dim', Boolean(env.active?.dimmed) && !lit],
    ['is-hidden-layer', isHidden(frame.layer, env.active)],
  ])
}

function renderFrameOutline(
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

function renderFrameHeader(frame: PlannedSequenceFrame): string {
  const { x, y } = frame.rect
  const tabW = Math.max(34, frame.kind.length * 7.2 + 16)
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
  const ky = fmt(y + tabH / 2)
  const tab = `<path class="bp-seq-frame-tab" d="${d}" /><text class="bp-seq-frame-kind" x="${kx}" y="${ky}">${escapeXml(frame.kind)}</text>`
  if (!frame.label) return tab
  const cond = escapeXml(formatCondition(frame.label))
  const cx = fmt(x + tabW + 8)
  return `${tab}<text class="bp-seq-frame-cond bp-halo" x="${cx}" y="${ky}" aria-hidden="true">${cond}</text><text class="bp-seq-frame-cond" x="${cx}" y="${ky}">${cond}</text>`
}

function renderFrameDivider(
  frame: PlannedSequenceFrame,
  dy: number,
  label: string | undefined,
): string {
  const { x, w } = frame.rect
  const sy = fmt(dy)
  const line = `<line class="bp-seq-frame-div" x1="${fmt(x)}" y1="${sy}" x2="${fmt(x + w)}" y2="${sy}" />`
  if (!label) return line
  const cond = escapeXml(formatCondition(label))
  const lx = fmt(x + 10)
  const ly = fmt(dy + 11)
  return `${line}<text class="bp-seq-frame-cond bp-halo" x="${lx}" y="${ly}" aria-hidden="true">${cond}</text><text class="bp-seq-frame-cond" x="${lx}" y="${ly}">${cond}</text>`
}

function renderFrameDividers(frame: PlannedSequenceFrame): string {
  const { dividerYs, dividerLabels } = frame
  if (!dividerYs || dividerYs.length === 0) return ''
  return dividerYs
    .map((dy, idx) => renderFrameDivider(frame, dy, dividerLabels?.[idx]))
    .join('')
}

function renderSequenceFrame(
  frame: PlannedSequenceFrame,
  env: SequenceRenderEnv,
): string {
  const attrs = formatAttrs({
    'class': frameClasses(frame, env),
    'data-bp-frame': frame.key,
    'data-bp-kind': frame.kind,
    'data-bp-layer': frame.layer,
  })
  return `<g${attrs}>${renderFrameOutline(frame, env)}${renderFrameHeader(frame)}${renderFrameDividers(frame)}</g>`
}

/**
 * Renders all combined fragment frames (`alt`, `else`, `loop`, `opt`) for a
 * `sequence` scene.
 */
export function renderSequenceFrames(env: SequenceRenderEnv): string {
  const { frames } = env.scene
  if (!frames || frames.length === 0) return ''
  const inner = frames
    .map((frame) => renderSequenceFrame(frame, env))
    .join('')
  return `<g class="bp-seq-frames">${inner}</g>`
}
