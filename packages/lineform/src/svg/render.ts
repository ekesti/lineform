/**
 * Pure, framework-agnostic Lineform SVG serializer with IR-driven `<defs>`
 * pruning, 4 curated style variants, 8 ANSI color themes (Cosmofi default),
 * isometric Z-order interleaving, sequence diagrams, and SSR/static
 * interactive state.
 */

import type { InteractionSnapshot } from '../interact/state'
import { isIdentityViewport, viewportTransform } from '../interact/viewport'
import {
  colorMarkerSuffix,
  colorStyleDeclaration,
  isColorName,
  joinStyleDecls,
  resolveColor,
  withColorClasses,
} from '../ir'
import type {
  LineformScene,
  ColorValue,
  Fill,
  MarkerKind,
  PlannedDim,
  PlannedMark,
  PlannedNote,
  PlannedPart,
  PlannedWire,
  Rect,
  Variant,
} from '../ir'
import { badgeWidthPx, wirePillWidthPx } from '../route/geom'
import { isIsoSlabLabelPart } from '../route/riser'
import {
  classNames,
  escapeXml,
  fmt,
  formatAttrs,
  sanitizeIdPrefix,
} from './escape'
import { renderLifelines, renderSequenceFrames } from './sequence'
import { renderPart } from './shapes'
import {
  hashSeed,
  mulberry32,
  sketchLine,
  sketchPolyline,
  sketchRect,
} from './sketch'
import { LINEFORM_CSS } from './styles'
import { renderGlyphText } from './text'
import {
  LINEFORM_THEMES,
  renderThemeCss,
  resolveAccentStyleDecl,
  resolveTheme,
} from './themes'
import type { LineformTheme } from './themes'
import { resolveVariant } from './variants'
import type { StyleVariantConfig } from './variants'

/**
 * Options configuring {@link render} and {@link compile}.
 */
export interface RenderOptions {
  readonly prefix?: string
  readonly variant?: Variant | StyleVariantConfig
  readonly theme?: string
  readonly accent?: ColorValue
  readonly themes?: Readonly<Record<string, LineformTheme>>
  readonly inline?: boolean
  readonly state?: InteractionSnapshot
  readonly class?: string
  readonly armed?: boolean
  readonly live?: boolean
}

interface _RenderEnv {
  readonly scene: LineformScene
  readonly prefix: string
  readonly variant: StyleVariantConfig
  readonly active?: InteractionSnapshot
  readonly plateTurns: ReadonlyMap<string, number>
}

const GRID_UNIT = 20
const GROUP_PATTERNS = new Set<Fill>(['hatch', 'dots', 'grid', 'accent'])

function compute_plate_turns(
  parts: readonly PlannedPart[],
): ReadonlyMap<string, number> {
  const plates = parts.filter(
    (part) => Boolean(part.plane) && part.shape !== 'label',
  )
  const map = new Map<string, number>()
  const last = plates.length - 1
  for (let i = 0; i < plates.length; i += 1) {
    const plate = plates[i]
    if (plate) map.set(plate.scopedId, last - i)
  }
  return map
}

function is_layer_hidden(
  layer: string | undefined,
  active: InteractionSnapshot | undefined,
): boolean {
  return Boolean(layer && active?.hiddenLayers.has(layer))
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

function build_accessible_desc(scene: LineformScene): string {
  const kind = scene.iso ? 'Isometric lineform' : 'Lineform'
  const groups =
    scene.groups.length > 0
      ? `, ${plural(scene.groups.length, 'group')}`
      : ''
  return `${kind} diagram with ${plural(scene.parts.length, 'part')}, ${plural(scene.wires.length, 'connection')}${groups}.`
}

/* ---------- <defs> (Paper, Patterns, Pruned & Color-Matched Markers) ----- */

function render_paper_defs(field: Rect, prefix: string): string {
  const fx = fmt(field.x)
  const fy = fmt(field.y)
  const fw = fmt(field.w)
  const fh = fmt(field.h)
  return [
    `<pattern id="${prefix}-minor" width="20" height="20" patternUnits="userSpaceOnUse" x="${fx}" y="${fy}"><path d="M 20 0 V 20 M 0 20 H 20" class="lf-minor" /></pattern>`,
    `<pattern id="${prefix}-major" width="80" height="80" patternUnits="userSpaceOnUse" x="${fx}" y="${fy}"><path d="M 80 0 V 80 M 0 80 H 80" class="lf-major" /></pattern>`,
    `<radialGradient id="${prefix}-glow" cx="50%" cy="50%" r="62%"><stop offset="0.45" stop-color="#fff" /><stop offset="1" stop-color="#fff" stop-opacity="0" /></radialGradient>`,
    `<mask id="${prefix}-fade" maskContentUnits="userSpaceOnUse"><rect x="${fx}" y="${fy}" width="${fw}" height="${fh}" fill="url(#${prefix}-glow)" /></mask>`,
  ].join('')
}

function render_hatch_pattern(
  prefix: string,
  handDrawn: boolean,
  accent: boolean,
): string {
  if (accent) {
    const stroke = handDrawn ? 'M 0 0 Q -0.3 2.5 0.2 5' : 'M 0 0 V 5'
    return `<pattern id="${prefix}-accent" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><path d="${stroke}" class="lf-hatch is-accent" /></pattern>`
  }
  const stroke = handDrawn ? 'M 0 0 Q 0.4 3 -0.2 6' : 'M 0 0 V 6'
  return `<pattern id="${prefix}-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(${handDrawn ? 42 : 45})"><path d="${stroke}" class="lf-hatch" /></pattern>`
}

function render_pattern_def(
  fill: Fill,
  prefix: string,
  handDrawn: boolean,
): string {
  if (fill === 'hatch') {
    return render_hatch_pattern(prefix, handDrawn, false)
  }
  if (fill === 'accent') {
    return render_hatch_pattern(prefix, handDrawn, true)
  }
  if (fill === 'dots') {
    return `<pattern id="${prefix}-dots" width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="2.5" cy="2.5" r="0.9" class="lf-dot" /></pattern>`
  }
  if (fill === 'grid') {
    return `<pattern id="${prefix}-grid" width="8" height="8" patternUnits="userSpaceOnUse"><path d="M 8 0 V 8 M 0 8 H 8" class="lf-grid" /></pattern>`
  }
  return ''
}

function render_arrow_marker(
  id: string,
  cls: string,
  style?: string,
): string {
  const styleAttr = style ? ` style="${escapeXml(style)}"` : ''
  return `<marker id="${id}" viewBox="0 0 9 9" refX="8" refY="4.5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M 1 1.5 L 8 4.5 L 1 7.5" class="${cls}"${styleAttr} /></marker>`
}

function render_marker_def(kind: MarkerKind, prefix: string): string {
  if (kind === 'arrow') {
    return render_arrow_marker(`${prefix}-arrow`, 'lf-arrow')
  }
  if (kind === 'arrow-accent') {
    return render_arrow_marker(
      `${prefix}-arrow-accent`,
      'lf-arrow is-accent has-color color-accent',
    )
  }
  return `<marker id="${prefix}-dot" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="6" markerHeight="6" markerUnits="userSpaceOnUse"><circle cx="4" cy="4" r="2.5" class="lf-marker-dot" /></marker>`
}

function collect_pattern_defs(env: _RenderEnv): string[] {
  const out: string[] = []
  for (const fill of new Set(env.scene.analysis.usedPatterns)) {
    const def = render_pattern_def(fill, env.prefix, env.variant.handDrawn)
    if (def) out.push(def)
  }
  return out
}

function render_color_arrow_marker(
  color: ColorValue,
  prefix: string,
): string {
  const id = `${prefix}-${colorMarkerSuffix(color)}`
  if (isColorName(color)) {
    return render_arrow_marker(id, `lf-arrow has-color color-${color}`)
  }
  return render_arrow_marker(
    id,
    'lf-arrow has-color',
    colorStyleDeclaration(color, false),
  )
}

function collect_color_marker_defs(
  usedColors: readonly ColorValue[],
  baseMarkers: ReadonlySet<MarkerKind>,
  prefix: string,
): string[] {
  const out: string[] = []
  for (const color of new Set(usedColors)) {
    if (color === 'accent') {
      if (!baseMarkers.has('arrow-accent')) {
        out.push(render_marker_def('arrow-accent', prefix))
      }
      continue
    }
    out.push(render_color_arrow_marker(color, prefix))
  }
  return out
}

function collect_marker_defs(env: _RenderEnv): string[] {
  const baseMarkers = new Set(env.scene.analysis.usedMarkers)
  const base = [...baseMarkers].map((m) => render_marker_def(m, env.prefix))
  const colorDefs = collect_color_marker_defs(
    env.scene.analysis.usedColors,
    baseMarkers,
    env.prefix,
  )
  return [...base, ...colorDefs]
}

function render_defs(env: _RenderEnv): string {
  const items: string[] = []
  if (env.variant.showGridPaper) {
    items.push(render_paper_defs(env.scene.field, env.prefix))
  }
  items.push(...collect_pattern_defs(env), ...collect_marker_defs(env))
  return items.length === 0 ? '' : `<defs>${items.join('')}</defs>`
}

/* ---------- Grid Paper & Precision Technical CAD Ruler ------------------- */

function render_grid_paper(env: _RenderEnv): string {
  if (!env.variant.showGridPaper) return ''
  const { x, y, w, h } = env.scene.field
  const attrs = `x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}"`
  return [
    `<g class="lf-paper" mask="url(#${env.prefix}-fade)" aria-hidden="true">`,
    `<rect ${attrs} fill="url(#${env.prefix}-minor)" />`,
    `<rect ${attrs} fill="url(#${env.prefix}-major)" />`,
    '</g>',
  ].join('')
}

function demote_crowded_last_major(
  major: number[],
  minor: number[],
  gap: number,
): void {
  if (gap >= 14 || major.length <= 1) return
  const prev = major.pop()
  if (prev !== undefined) minor.push(prev)
}

function ensure_end_major_stop(
  major: number[],
  minor: number[],
  span: number,
): void {
  const lastMajor = major.at(-1) ?? 0
  const gap = span - lastMajor
  if (span <= 0 || gap <= 0.01) return
  demote_crowded_last_major(major, minor, gap)
  major.push(span)
}

function build_ruler_stops(span: number): {
  readonly major: number[]
  readonly minor: number[]
} {
  const majorStep = span >= 200 ? GRID_UNIT * 4 : GRID_UNIT * 2
  const major: number[] = []
  const minor: number[] = []
  for (let d = 0; d < span - 0.01; d += GRID_UNIT) {
    if (d % majorStep === 0) major.push(d)
    else minor.push(d)
  }
  ensure_end_major_stop(major, minor, span)
  return { major, minor }
}

function render_horizontal_ruler(
  field: Rect,
  majorTicks: string[],
  minorTicks: string[],
  labels: string[],
): void {
  const { major, minor } = build_ruler_stops(field.w)
  for (const offset of minor) {
    minorTicks.push(
      `M ${fmt(field.x + offset)} ${fmt(field.y)} V ${fmt(field.y - 4)}`,
    )
  }
  for (const offset of major) {
    const tx = fmt(field.x + offset)
    majorTicks.push(`M ${tx} ${fmt(field.y)} V ${fmt(field.y - 8)}`)
    labels.push(
      `<text class="lf-ruler-label" x="${tx}" y="${fmt(field.y - 11)}" text-anchor="middle">${fmt(offset / GRID_UNIT)}</text>`,
    )
  }
}

function render_vertical_ruler(
  field: Rect,
  majorTicks: string[],
  minorTicks: string[],
  labels: string[],
): void {
  const { major, minor } = build_ruler_stops(field.h)
  for (const offset of minor) {
    minorTicks.push(
      `M ${fmt(field.x)} ${fmt(field.y + offset)} H ${fmt(field.x - 4)}`,
    )
  }
  for (const offset of major) {
    const ty = fmt(field.y + offset)
    majorTicks.push(`M ${fmt(field.x)} ${ty} H ${fmt(field.x - 8)}`)
    labels.push(
      `<text class="lf-ruler-label is-y" x="${fmt(field.x - 11)}" y="${ty}" text-anchor="end">${fmt(offset / GRID_UNIT)}</text>`,
    )
  }
}

function render_margin_ticks(env: _RenderEnv): string {
  if (!env.variant.showMarginTicks) return ''
  const { field } = env.scene
  const majorTicks: string[] = []
  const minorTicks: string[] = []
  const labels: string[] = []
  render_horizontal_ruler(field, majorTicks, minorTicks, labels)
  render_vertical_ruler(field, majorTicks, minorTicks, labels)
  const frame = `<rect class="lf-ruler-frame" x="${fmt(field.x)}" y="${fmt(field.y)}" width="${fmt(field.w)}" height="${fmt(field.h)}" />`
  const minorEl =
    minorTicks.length > 0
      ? `<path class="lf-ruler-minor" d="${minorTicks.join(' ')}" />`
      : ''
  const majorEl = `<path class="lf-ruler-tick" d="${majorTicks.join(' ')}" />`
  return `<g class="lf-margin-ticks" aria-hidden="true">${frame}${minorEl}${majorEl}${labels.join('')}</g>`
}

/* ---------- Groups (Clean Pill Header & Top-Border Badge) ---------------- */

function group_classes(
  group: PlannedPart,
  active: InteractionSnapshot | undefined,
): string {
  const border = group.border ?? 'dashed'
  const base = withColorClasses(['lf-group'], group.color, group.accent)
  return classNames(base, [
    ['is-dashed', border === 'dashed'],
    ['is-borderless', border === 'none'],
    ['is-hidden-layer', is_layer_hidden(group.layer, active)],
  ])
}

function render_group_badge(group: PlannedPart): string {
  if (!group.badge) return ''
  const badgeW = badgeWidthPx(group.badge)
  const bx = group.rect.x + group.rect.w - badgeW - 8
  const by = group.rect.y - 8
  const cx = bx + badgeW / 2
  const cy = group.rect.y
  return [
    `<rect class="lf-group-badge-bg" x="${fmt(bx)}" y="${fmt(by)}" width="${fmt(badgeW)}" height="16" rx="3" />`,
    `<text class="lf-group-badge" x="${fmt(cx)}" y="${fmt(cy)}">${escapeXml(group.badge)}</text>`,
  ].join('')
}

function render_group_header(group: PlannedPart): string {
  if (!group.label) return ''
  return renderGlyphText({
    text: group.label,
    x: group.rect.x + 12,
    y: group.rect.y,
    className: 'lf-group-label',
  })
}

function render_group_fill(
  group: PlannedPart,
  rx: number,
  prefix: string,
): string {
  if (!GROUP_PATTERNS.has(group.fill)) return ''
  const { x, y, w, h } = group.rect
  return `<rect class="lf-fill" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(rx)}" fill="url(#${prefix}-${group.fill})" />`
}

function render_group_frame(group: PlannedPart, env: _RenderEnv): string {
  const { x, y, w, h } = group.rect
  const rx = Math.min(4, Math.max(0, env.variant.cornerRadius))
  const fillEl = render_group_fill(group, rx, env.prefix)
  if (env.variant.handDrawn && group.border !== 'none') {
    const rand = mulberry32(hashSeed(env.scene.seed, `grp:${group.key}`))
    const d = sketchRect(x, y, w, h, rand, { doubleStroke: false })
    return `${fillEl}<path class="lf-group-frame" d="${d}" />`
  }
  return `${fillEl}<rect class="lf-group-frame" x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}" rx="${fmt(rx)}" />`
}

function render_group(group: PlannedPart, env: _RenderEnv): string {
  const attrs = formatAttrs({
    'class': group_classes(group, env.active),
    'data-lf-group': group.scopedId,
    'data-lf-layer': group.layer,
    'style': colorStyleDeclaration(group.color, group.accent),
  })
  return `<g${attrs}>${render_group_frame(group, env)}${render_group_header(group)}${render_group_badge(group)}</g>`
}

/* ---------- Marks (Vertical Axis + Subtle Lane Guide Hairlines) ---------- */

function is_lane_part_above_axis(
  part: PlannedPart,
  minX: number,
  maxX: number,
  axisY: number,
): boolean {
  if (part.shape !== 'bar' && part.shape !== 'region') return false
  return (
    part.rect.x + part.rect.w >= minX &&
    part.rect.x <= maxX &&
    part.rect.y + part.rect.h <= axisY + 2
  )
}

function find_lane_guide_top_y(
  mark: PlannedMark,
  parts: readonly PlannedPart[],
): number | undefined {
  if (!mark.to) return undefined
  const [atX, axisY] = mark.at
  const [toX] = mark.to
  const minX = Math.min(atX, toX) - 2
  const maxX = Math.max(atX, toX) + 2
  const ys = parts
    .filter((p) => is_lane_part_above_axis(p, minX, maxX, axisY))
    .map((p) => p.rect.y)
  if (ys.length === 0) return undefined
  const topY = Math.min(...ys)
  return topY < axisY - 8 ? topY : undefined
}

function render_vertical_axis_ticks(
  mark: PlannedMark,
  sceneW: number,
): string[] {
  const out: string[] = []
  for (const tick of mark.ticks) {
    const [px, py] = tick.at
    out.push(`<path d="M ${fmt(px - 4)} ${fmt(py)} H ${fmt(px + 4)}" />`)
    if (!tick.label) continue
    const leftSide = px > sceneW - 52
    out.push(
      renderGlyphText({
        text: tick.label,
        x: leftSide ? px - 8 : px + 8,
        y: py,
        className: 'lf-tick is-vertical',
        anchor: leftSide ? 'end' : 'start',
      }),
    )
  }
  return out
}

function render_horizontal_axis_ticks(
  mark: PlannedMark,
  guideTopY: number | undefined,
): string[] {
  const out: string[] = []
  for (const tick of mark.ticks) {
    const [px, py] = tick.at
    if (guideTopY !== undefined) {
      out.push(
        `<path class="lf-lane-guide" d="M ${fmt(px)} ${fmt(guideTopY)} V ${fmt(py)}" />`,
      )
    }
    out.push(`<path d="M ${fmt(px)} ${fmt(py - 4)} V ${fmt(py + 4)}" />`)
    if (tick.label) {
      out.push(
        renderGlyphText({
          text: tick.label,
          x: px,
          y: py + 16,
          className: 'lf-tick',
        }),
      )
    }
  }
  return out
}

function render_axis_mark(mark: PlannedMark, env: _RenderEnv): string {
  if (!mark.to) return ''
  const [ax, ay] = mark.at
  const [tx, ty] = mark.to
  const vertical = Math.abs(ty - ay) > Math.abs(tx - ax)
  const main = `<path class="lf-draw" d="M ${fmt(ax)} ${fmt(ay)} L ${fmt(tx)} ${fmt(ty)}" pathLength="1" />`
  const ticks = vertical
    ? render_vertical_axis_ticks(mark, env.scene.width)
    : render_horizontal_axis_ticks(
        mark,
        find_lane_guide_top_y(mark, env.scene.parts),
      )
  return `${main}${ticks.join('')}`
}

function render_mark_body(mark: PlannedMark, env: _RenderEnv): string {
  const [ax, ay] = mark.at
  if (mark.kind === 'orbit') {
    const sx = ax + mark.r * Math.SQRT1_2
    const sy = ay - mark.r * Math.SQRT1_2
    return `<circle class="lf-draw" cx="${fmt(ax)}" cy="${fmt(ay)}" r="${fmt(mark.r)}" pathLength="1" /><circle class="lf-satellite" cx="${fmt(sx)}" cy="${fmt(sy)}" r="3" style="transform-origin:${fmt(ax)}px ${fmt(ay)}px" />`
  }
  if (mark.kind === 'target') {
    const cross = `M ${fmt(ax - mark.r)} ${fmt(ay)} H ${fmt(ax + mark.r)} M ${fmt(ax)} ${fmt(ay - mark.r)} V ${fmt(ay + mark.r)}`
    return `<circle cx="${fmt(ax)}" cy="${fmt(ay)}" r="${fmt(mark.r / 2)}" /><path d="${cross}" />`
  }
  if (mark.kind === 'cross') {
    const d = `M ${fmt(ax - 5)} ${fmt(ay)} H ${fmt(ax + 5)} M ${fmt(ax)} ${fmt(ay - 5)} V ${fmt(ay + 5)}`
    return `<path d="${d}" />`
  }
  return render_axis_mark(mark, env)
}

function render_mark(
  mark: PlannedMark,
  index: number,
  env: _RenderEnv,
): string {
  const base = withColorClasses(
    ['lf-mark', `is-${mark.kind}`],
    mark.color,
    mark.accent,
  )
  const cls = classNames(base, [
    ['is-hidden-layer', is_layer_hidden(mark.layer, env.active)],
  ])
  const attrs = formatAttrs({
    'class': cls,
    'data-lf-layer': mark.layer,
    'style': joinStyleDecls(
      `--i:${index}`,
      colorStyleDeclaration(mark.color, mark.accent),
    ),
  })
  return `<g${attrs}>${render_mark_body(mark, env)}</g>`
}

/* ---------- Wires & Wire Labels ------------------------------------------ */

function has_accent_arrow(env: _RenderEnv): boolean {
  const { usedMarkers, usedColors } = env.scene.analysis
  return (
    usedMarkers.includes('arrow-accent') || usedColors.includes('accent')
  )
}

function resolve_arrow_suffix(
  color: ColorValue | undefined,
  env: _RenderEnv,
): string {
  if (!color) return 'arrow'
  if (color === 'accent') {
    return has_accent_arrow(env) ? 'arrow-accent' : 'arrow'
  }
  return env.scene.analysis.usedColors.includes(color)
    ? colorMarkerSuffix(color)
    : 'arrow'
}

function resolve_arrow_ref(wire: PlannedWire, env: _RenderEnv): string {
  const color = resolveColor(wire.color, wire.accent)
  return `url(#${env.prefix}-${resolve_arrow_suffix(color, env)})`
}

function wire_markers(
  wire: PlannedWire,
  env: _RenderEnv,
): { readonly start?: string; readonly end?: string } {
  if (wire.arrow === 'none') return {}
  const ref = resolve_arrow_ref(wire, env)
  if (wire.arrow === 'start') return { start: ref }
  if (wire.arrow === 'both') return { start: ref, end: ref }
  return { end: ref }
}

const RISER_ARROW_TRIM = 3.5

function shift_along(
  pt: readonly [number, number],
  ux: number,
  uy: number,
  delta: number,
): readonly [number, number] {
  return [pt[0] + ux * delta, pt[1] + uy * delta]
}

function trim_riser_endpoint(
  from: readonly [number, number],
  to: readonly [number, number],
  startDelta: number,
  endDelta: number,
): string {
  const dx = to[0] - from[0]
  const dy = to[1] - from[1]
  const len = Math.hypot(dx, dy)
  if (len <= RISER_ARROW_TRIM * 3) {
    return `M ${fmt(from[0])} ${fmt(from[1])} L ${fmt(to[0])} ${fmt(to[1])}`
  }
  const ux = dx / len
  const uy = dy / len
  const s = shift_along(from, ux, uy, startDelta)
  const e = shift_along(to, ux, uy, endDelta)
  return `M ${fmt(s[0])} ${fmt(s[1])} L ${fmt(e[0])} ${fmt(e[1])}`
}

const RISER_DELTAS: Readonly<
  Record<PlannedWire['arrow'], readonly [number, number] | undefined>
> = {
  none: undefined,
  end: [0, -RISER_ARROW_TRIM],
  start: [RISER_ARROW_TRIM, 0],
  both: [RISER_ARROW_TRIM, -RISER_ARROW_TRIM],
}

function riser_path_d(wire: PlannedWire): string | undefined {
  if (!wire.under || wire.points.length !== 2) return undefined
  const deltas = RISER_DELTAS[wire.arrow]
  if (!deltas) return undefined
  return trim_riser_endpoint(
    wire.points[0] as readonly [number, number],
    wire.points[1] as readonly [number, number],
    deltas[0],
    deltas[1],
  )
}

function wire_path_d(wire: PlannedWire, env: _RenderEnv): string {
  const riserD = riser_path_d(wire)
  if (riserD !== undefined) return riserD
  if (
    env.variant.handDrawn &&
    wire.curve !== 'smooth' &&
    wire.points.length >= 2
  ) {
    const rand = mulberry32(hashSeed(env.scene.seed, `wire:${wire.id}`))
    return sketchPolyline(wire.points, rand)
  }
  return wire.d
}

function render_wire_label(wire: PlannedWire, mono: boolean): string {
  if (!wire.label || !wire.labelAt) return ''
  const [lx, ly] = wire.labelAt
  const pillW = wirePillWidthPx(wire.label, mono)
  const pillH = 16
  const rx = lx - pillW / 2
  const ry = ly - pillH / 2
  return [
    `<rect class="lf-wire-pill" x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(pillW)}" height="${pillH}" rx="8" />`,
    `<text class="lf-wire-label" x="${fmt(lx)}" y="${fmt(ly)}">${escapeXml(wire.label)}</text>`,
  ].join('')
}

function wire_classes(
  wire: PlannedWire,
  active: InteractionSnapshot | undefined,
): string {
  const lit = active?.activeWires.has(wire.id) ?? false
  const base = withColorClasses(
    ['lf-wire', 'lf-link', `is-${wire.style}`],
    wire.color,
    wire.accent,
  )
  return classNames(base, [
    ['is-smooth', wire.curve === 'smooth'],
    ['is-lit', lit],
    ['is-dim', Boolean(active?.dimmed) && !lit],
    ['is-hidden-layer', is_layer_hidden(wire.layer, active)],
  ])
}

function render_riser_collars(wire: PlannedWire): string {
  if (!wire.under || wire.points.length < 2) return ''
  const [start] = wire.points
  const end = wire.points.at(-1)
  if (!start || !end) return ''
  return [
    `<circle class="lf-riser-pin" cx="${fmt(start[0])}" cy="${fmt(start[1])}" r="2.5" />`,
    `<circle class="lf-riser-pin" cx="${fmt(end[0])}" cy="${fmt(end[1])}" r="2.5" />`,
  ].join('')
}

function wire_label_group_classes(
  wire: PlannedWire,
  active: InteractionSnapshot | undefined,
): string {
  const lit = active?.activeWires.has(wire.id) ?? false
  const base = withColorClasses(
    ['lf-wire-label-group'],
    wire.color,
    wire.accent,
  )
  return classNames(base, [
    ['is-lit', lit],
    ['is-dim', Boolean(active?.dimmed) && !lit],
    ['is-hidden-layer', is_layer_hidden(wire.layer, active)],
  ])
}

function render_wire_label_group(
  wire: PlannedWire,
  env: _RenderEnv,
): string {
  const inner = render_wire_label(wire, env.variant.name === 'technical')
  if (!inner) return ''
  const attrs = formatAttrs({
    'class': wire_label_group_classes(wire, env.active),
    'data-lf-wire': wire.id,
    'data-lf-layer': wire.layer,
    'style': colorStyleDeclaration(wire.color, wire.accent),
  })
  return `<g${attrs}>${inner}</g>`
}

function render_wire_label_layer(env: _RenderEnv): string {
  const items: string[] = []
  for (const wire of env.scene.wires) {
    const group = render_wire_label_group(wire, env)
    if (group) items.push(group)
  }
  return items.length === 0
    ? ''
    : `<g class="lf-wire-labels">${items.join('')}</g>`
}

function render_wire(
  wire: PlannedWire,
  index: number,
  env: _RenderEnv,
): string {
  const d = wire_path_d(wire, env)
  const markers = wire_markers(wire, env)
  const [from, to] = wire.ends
  const groupAttrs = formatAttrs({
    'class': wire_classes(wire, env.active),
    'data-lf-wire': wire.id,
    'data-lf-ends': `${from} ${to}`,
    'data-lf-layer': wire.layer,
    'style': joinStyleDecls(
      `--i:${index}`,
      colorStyleDeclaration(wire.color, wire.accent),
    ),
  })
  const pathAttrs = formatAttrs({
    'class': 'lf-draw',
    d,
    'pathLength': 1,
    'marker-start': markers.start,
    'marker-end': markers.end,
  })
  const pulse =
    wire.style === 'signal'
      ? `<path class="lf-pulse" d="${escapeXml(d)}" pathLength="1" />`
      : ''
  return `<g${groupAttrs}>${render_riser_collars(wire)}<path${pathAttrs} />${pulse}</g>`
}

/* ---------- Parts & Isometric Z-Order Interleaving ----------------------- */

function render_matching_under_wires(
  part: PlannedPart,
  partIndex: number,
  underWires: readonly PlannedWire[],
  rendered: Set<string>,
  env: _RenderEnv,
): string {
  const out: string[] = []
  for (let j = 0; j < underWires.length; j += 1) {
    const wire = underWires[j] as PlannedWire
    if (wire.under === part.scopedId || wire.under === part.key) {
      rendered.add(wire.id)
      out.push(render_wire(wire, partIndex + j, env))
    }
  }
  return out.join('')
}

function part_highlight_flags(
  partId: string,
  active: InteractionSnapshot | undefined,
): {
  readonly lit: boolean
  readonly pinned: boolean
  readonly target: boolean
  readonly dimmed: boolean
} {
  if (!active) {
    return { lit: false, pinned: false, target: false, dimmed: false }
  }
  const lit = active.activeParts.has(partId)
  const pinned = active.pinnedPart === partId
  const target =
    pinned ||
    (active.pinnedPart === undefined && active.hoveredPart === partId)
  return {
    lit,
    pinned,
    target,
    dimmed: active.dimmed && !lit,
  }
}

function render_single_part(
  part: PlannedPart,
  index: number,
  env: _RenderEnv,
): string {
  const flags = part_highlight_flags(part.scopedId, env.active)
  return renderPart(part, {
    prefix: env.prefix,
    variant: env.variant,
    seed: env.scene.seed,
    index,
    iso: env.scene.iso,
    isoSlabLabel: isIsoSlabLabelPart(part, env.scene.parts),
    portLabels: env.scene.portLabels,
    turn: env.plateTurns.get(part.scopedId),
    ...flags,
    hiddenLayer: is_layer_hidden(part.layer, env.active),
  })
}

function index_iso_plane_layers(parts: readonly PlannedPart[]): {
  readonly zByPart: ReadonlyMap<string, number>
  readonly lastPartByZ: ReadonlyMap<number, number>
} {
  const zByPart = new Map<string, number>()
  const lastPartByZ = new Map<number, number>()
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i] as PlannedPart
    if (part.z !== undefined) {
      zByPart.set(part.scopedId, part.z)
      lastPartByZ.set(part.z, i)
    }
  }
  return { zByPart, lastPartByZ }
}

function resolve_iso_wire_layer_index(
  wire: PlannedWire,
  zByPart: ReadonlyMap<string, number>,
  lastPartByZ: ReadonlyMap<number, number>,
): number | undefined {
  const z = zByPart.get(wire.ends[0]) ?? zByPart.get(wire.ends[1])
  return z === undefined ? undefined : lastPartByZ.get(z)
}

function bucket_iso_plane_wires(
  scene: LineformScene,
  planeWires: readonly PlannedWire[],
): {
  readonly afterPart: ReadonlyMap<number, PlannedWire[]>
  readonly trailing: readonly PlannedWire[]
} {
  const { zByPart, lastPartByZ } = index_iso_plane_layers(scene.parts)
  const afterPart = new Map<number, PlannedWire[]>()
  const trailing: PlannedWire[] = []
  for (const wire of planeWires) {
    const idx = resolve_iso_wire_layer_index(wire, zByPart, lastPartByZ)
    if (idx === undefined) {
      trailing.push(wire)
    } else {
      const list = afterPart.get(idx) ?? []
      list.push(wire)
      afterPart.set(idx, list)
    }
  }
  return { afterPart, trailing }
}

function render_wire_batch(
  wires: readonly PlannedWire[] | undefined,
  baseIndex: number,
  env: _RenderEnv,
): string {
  if (!wires || wires.length === 0) return ''
  return wires
    .map((w, idx) => render_wire(w, baseIndex + idx, env))
    .join('')
}

function render_parts_and_under_wires(env: _RenderEnv): string {
  const out: string[] = []
  const rendered = new Set<string>()
  const underWires = env.scene.wires.filter((wire) => Boolean(wire.under))
  const isoPlane = env.scene.iso
    ? bucket_iso_plane_wires(
        env.scene,
        env.scene.wires.filter((wire) => !wire.under),
      )
    : undefined

  for (let i = 0; i < env.scene.parts.length; i += 1) {
    const part = env.scene.parts[i] as PlannedPart
    out.push(
      render_matching_under_wires(part, i, underWires, rendered, env),
    )
    out.push(render_single_part(part, i, env))
    out.push(render_wire_batch(isoPlane?.afterPart.get(i), i, env))
  }

  const remaining = underWires.filter((wire) => !rendered.has(wire.id))
  out.push(render_wire_batch(remaining, env.scene.parts.length, env))
  out.push(
    render_wire_batch(
      isoPlane?.trailing,
      env.scene.parts.length + remaining.length,
      env,
    ),
  )
  return out.join('')
}

/* ---------- Dimensions (Background Extensions + Foreground Bars) --------- */

function dim_classes(
  baseCls: string,
  dim: PlannedDim,
  active: InteractionSnapshot | undefined,
): string {
  const base = withColorClasses([baseCls], dim.color, dim.accent)
  return classNames(base, [
    ['is-hidden-layer', is_layer_hidden(dim.layer, active)],
  ])
}

function render_dim_extension_group(
  dim: PlannedDim,
  index: number,
  env: _RenderEnv,
): string {
  if (dim.extensions.length === 0) return ''
  const attrs = formatAttrs({
    'class': dim_classes('lf-dim-ext-group', dim, env.active),
    'data-lf-layer': dim.layer,
    'style': joinStyleDecls(
      `--i:${index}`,
      colorStyleDeclaration(dim.color, dim.accent),
    ),
  })
  const paths = dim.extensions
    .map(
      ([from, to]) =>
        `<path class="lf-ext" d="M ${fmt(from[0])} ${fmt(from[1])} L ${fmt(to[0])} ${fmt(to[1])}" />`,
    )
    .join('')
  return `<g${attrs}>${paths}</g>`
}

function render_dim_extensions_layer(env: _RenderEnv): string {
  const groups = env.scene.dims
    .map((dim, idx) => render_dim_extension_group(dim, idx, env))
    .filter((s) => s.length > 0)
  return groups.length === 0
    ? ''
    : `<g class="lf-dim-extensions">${groups.join('')}</g>`
}

function render_dim_label(dim: PlannedDim): string {
  if (!dim.label) return ''
  const [lx, ly] = dim.labelAt
  const transform = dim.vertical
    ? `rotate(-90 ${fmt(lx)} ${fmt(ly)})`
    : undefined
  return renderGlyphText({
    text: dim.label,
    x: lx,
    y: ly,
    className: 'lf-dim-label',
    transform,
  })
}

function render_dim(
  dim: PlannedDim,
  index: number,
  env: _RenderEnv,
): string {
  const attrs = formatAttrs({
    'class': dim_classes('lf-dim', dim, env.active),
    'data-lf-layer': dim.layer,
    'style': joinStyleDecls(
      `--i:${index}`,
      colorStyleDeclaration(dim.color, dim.accent),
    ),
  })
  const [p0, p1] = dim.line
  const main = `<path class="lf-draw" d="M ${fmt(p0[0])} ${fmt(p0[1])} L ${fmt(p1[0])} ${fmt(p1[1])}" pathLength="1" />`
  const ticks = `<path d="M ${fmt(p0[0] - 4)} ${fmt(p0[1] + 4)} L ${fmt(p0[0] + 4)} ${fmt(p0[1] - 4)} M ${fmt(p1[0] - 4)} ${fmt(p1[1] + 4)} L ${fmt(p1[0] + 4)} ${fmt(p1[1] - 4)}" />`
  return `<g${attrs}>${main}${ticks}${render_dim_label(dim)}</g>`
}

function render_dims_layer(env: _RenderEnv): string {
  if (env.scene.dims.length === 0) return ''
  const inner = env.scene.dims
    .map((dim, idx) => render_dim(dim, idx, env))
    .join('')
  return `<g class="lf-dims">${inner}</g>`
}

/* ---------- Notes / Callouts --------------------------------------------- */

function is_note_lit(
  note: PlannedNote,
  active: InteractionSnapshot | undefined,
): boolean {
  return Boolean(
    active && note.part !== undefined && active.activeParts.has(note.part),
  )
}

function note_classes(
  note: PlannedNote,
  active: InteractionSnapshot | undefined,
): string {
  const lit = is_note_lit(note, active)
  const dimmed = active ? active.dimmed && !lit : false
  return classNames(
    ['lf-callout'],
    [
      ['is-flip', note.flip],
      ['is-lit', lit],
      ['is-dim', dimmed],
      ['is-hidden-layer', is_layer_hidden(note.layer, active)],
    ],
  )
}

const NOTE_BADGE_RADIUS = 6
const NOTE_BADGE_TEXT_LEAD = 12

function render_note_badge(note: PlannedNote): string {
  if (!note.n) return ''
  const [ax, ay] = note.anchor
  return `<circle class="lf-badge" cx="${fmt(ax)}" cy="${fmt(ay)}" r="${NOTE_BADGE_RADIUS}" /><text class="lf-badge-n" x="${fmt(ax)}" y="${fmt(ay)}">${escapeXml(note.n)}</text>`
}

function note_leader_path(note: PlannedNote, env: _RenderEnv): string {
  const [tx, ty] = note.target
  const [ax, ay] = note.anchor
  if (!env.variant.handDrawn) {
    return `M ${fmt(tx)} ${fmt(ty)} L ${fmt(ax)} ${fmt(ay)}`
  }
  const rand = mulberry32(hashSeed(env.scene.seed, `note:${note.key}`))
  return sketchLine(tx, ty, ax, ay, rand, {
    overshoot: 0,
    doubleStroke: false,
  })
}

function render_note(
  note: PlannedNote,
  index: number,
  env: _RenderEnv,
): string {
  const [tx, ty] = note.target
  const [ax, ay] = note.anchor
  const turn = note.part ? (env.plateTurns.get(note.part) ?? index) : index
  const attrs = formatAttrs({
    'class': note_classes(note, env.active),
    'data-lf-layer': note.layer,
    'style': `--i:${index};--k:${turn}`,
  })
  const textLead = note.n ? NOTE_BADGE_TEXT_LEAD : 6
  const textX = ax + (note.flip ? -textLead : textLead)
  return [
    `<g${attrs}>`,
    `<path class="lf-draw" d="${note_leader_path(note, env)}" pathLength="1" />`,
    `<circle class="lf-ping" cx="${fmt(tx)}" cy="${fmt(ty)}" r="2.5" style="transform-origin:${fmt(tx)}px ${fmt(ty)}px" />`,
    `<circle class="lf-pin" cx="${fmt(tx)}" cy="${fmt(ty)}" r="2.5" />`,
    render_note_badge(note),
    renderGlyphText({
      text: note.text,
      x: textX,
      y: ay,
      className: 'lf-callout-text',
    }),
    '</g>',
  ].join('')
}

/* ---------- Root Assembly ------------------------------------------------ */

function root_classes(
  scene: LineformScene,
  variant: StyleVariantConfig,
  options: RenderOptions,
): string {
  const base = ['lf-svg', `lf-variant-${variant.name}`]
  if (options.class) base.push(options.class)
  return classNames(base, [
    ['is-iso', scene.iso],
    ['is-armed', Boolean(options.armed)],
    ['is-live', Boolean(options.live)],
    ['has-focus', Boolean(options.state?.dimmed)],
  ])
}

function wrap_stage(
  inner: string,
  active: InteractionSnapshot | undefined,
): string {
  if (!active || isIdentityViewport(active.viewport)) return inner
  return `<g class="lf-stage" transform="${escapeXml(viewportTransform(active.viewport))}">${inner}</g>`
}

function render_scene_body(env: _RenderEnv): string {
  const { scene } = env
  const baseWires = scene.iso
    ? ''
    : scene.wires
        .filter((wire) => !wire.under)
        .map((wire, index) => render_wire(wire, index, env))
        .join('')
  return [
    render_grid_paper(env),
    render_margin_ticks(env),
    scene.groups.map((group) => render_group(group, env)).join(''),
    renderLifelines(env),
    renderSequenceFrames(env),
    scene.marks
      .map((mark, index) => render_mark(mark, index, env))
      .join(''),
    render_dim_extensions_layer(env),
    baseWires,
    render_parts_and_under_wires(env),
    render_wire_label_layer(env),
    render_dims_layer(env),
    scene.notes
      .map((note, index) => render_note(note, index, env))
      .join(''),
  ].join('')
}

function render_inline_style_tag(
  inlineStyles: boolean | undefined,
  theme: LineformTheme,
): string {
  const parts: string[] = []
  if (inlineStyles) parts.push(LINEFORM_CSS)
  if (!Object.hasOwn(LINEFORM_THEMES, theme.name)) {
    parts.push(renderThemeCss(theme, false))
  }
  return parts.length === 0 ? '' : `<style>${parts.join('\n')}</style>`
}

function build_root_attrs(
  scene: LineformScene,
  variant: StyleVariantConfig,
  theme: LineformTheme,
  titleText: string,
  options: RenderOptions,
): string {
  const rootStyle = joinStyleDecls(
    `--lf-w:${fmt(scene.width)}px`,
    `--lf-h:${fmt(scene.height)}px`,
    resolveAccentStyleDecl(options.accent ?? scene.accent),
  )
  return formatAttrs({
    'xmlns': 'http://www.w3.org/2000/svg',
    'viewBox': `0 0 ${fmt(scene.width)} ${fmt(scene.height)}`,
    'width': fmt(scene.width),
    'height': fmt(scene.height),
    'style': rootStyle,
    'class': root_classes(scene, variant, options),
    'role': 'img',
    'aria-label': titleText,
    'data-lf-variant': variant.name,
    'data-lf-theme': theme.name,
  })
}

/**
 * Serializes a laid-out {@link LineformScene} into a complete, accessible,
 * framework-agnostic SVG string.
 */
export function renderScene(
  scene: LineformScene,
  options: RenderOptions = {},
): string {
  const prefix = sanitizeIdPrefix(options.prefix)
  const variant = resolveVariant(options.variant, scene.variant)
  const theme = resolveTheme(options.theme ?? scene.theme, options.themes)
  const env: _RenderEnv = {
    scene,
    prefix,
    variant,
    active: options.state,
    plateTurns: compute_plate_turns(scene.parts),
  }

  const titleText = scene.title ?? scene.caption ?? 'Lineform diagram'
  const styles = render_inline_style_tag(options.inline, theme)
  const rootAttrs = build_root_attrs(
    scene,
    variant,
    theme,
    titleText,
    options,
  )

  return [
    `<svg${rootAttrs}>`,
    `<title>${escapeXml(titleText)}</title>`,
    `<desc>${escapeXml(build_accessible_desc(scene))}</desc>`,
    styles,
    render_defs(env),
    wrap_stage(render_scene_body(env), env.active),
    '</svg>',
  ].join('')
}
