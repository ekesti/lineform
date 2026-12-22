/**
 * Calibrated 1D `axis` rail geometry, tick/stop generation, `#<key>` point
 * resolution (including numeric interpolation and wrapped explicit ticks),
 * and axis tick/unit label obstacle rectangles.
 */

import type {
  ArrowKind,
  AxisDir,
  AxisTickValue,
  PlannedAxis,
  PlannedAxisTick,
  PlannedPart,
  Point,
  Rect,
  ResolvedShapeNode,
} from '#src/ir'

import { estimateTextWidthPx, lerp, optional, round } from './geom'

/**
 * Vertical offset (px) of a horizontal (`dir=lr`) axis rail below `rect.y`.
 */
export const AXIS_LR_RAIL_Y = 8

/**
 * Horizontal offset (px) of a vertical (`dir=tb`) axis rail right of
 * `rect.x`.
 */
export const AXIS_TB_RAIL_X = 10

const AXIS_ARROW_INSET_PX = 14
const MAX_GENERATED_TICKS = 64

/**
 * Normalized tick/stop layout entry along `[0, 1]` before pixel projection.
 */
export interface AxisTickLayout {
  readonly key: string
  readonly along: number
  readonly value?: number
  readonly label?: string
}

/**
 * Rail endpoints and calibrated tick span endpoints in SVG pixels.
 */
export interface AxisRailGeometry {
  readonly dir: AxisDir
  readonly arrow: ArrowKind
  readonly discrete: boolean
  readonly start: Point
  readonly end: Point
  readonly tickStart: Point
  readonly tickEnd: Point
}

/**
 * Normalizes a discrete `axis` stop label into a lowercase URL-style slug
 * matching `analyze/axis.ts`.
 */
export function slugifyAxisKey(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
}

function parse_finite(text: string): number | undefined {
  if (text.trim().length === 0) return undefined
  const num = Number(text)
  return Number.isFinite(num) ? num : undefined
}

function build_stop_ticks(stops: readonly string[]): AxisTickLayout[] {
  const n = stops.length
  return stops.map((stop, i) => ({
    key: slugifyAxisKey(stop) || String(i),
    along: n <= 1 ? 0.5 : (i + 0.5) / n,
    label: stop,
  }))
}

function build_explicit_ticks(
  ticks: readonly AxisTickValue[],
  labels: readonly string[] | undefined,
): AxisTickLayout[] {
  const n = ticks.length
  return ticks.map((tick, i) => {
    const label = labels?.[i] ?? String(tick)
    const value = typeof tick === 'number' ? tick : undefined
    return {
      key: String(tick),
      along: n <= 1 ? 0.5 : i / (n - 1),
      ...optional('value', value),
      label,
    }
  })
}

function default_range_step(span: number): number {
  const absSpan = Math.abs(span)
  if (absSpan <= 1e-9) return 1
  return absSpan / 4
}

function is_past_end(val: number, to: number, dir: number): boolean {
  return dir > 0 ? val > to + 1e-6 : val < to - 1e-6
}

function ensure_end_value(values: number[], to: number): void {
  const last = values.at(-1)
  if (last === undefined || Math.abs(last - to) > 1e-6) {
    values.push(round(to))
  }
}

function step_values(from: number, to: number, step: number): number[] {
  const dir = to >= from ? 1 : -1
  const inc = Math.abs(step) * dir
  const values: number[] = []
  for (let i = 0; i < MAX_GENERATED_TICKS; i += 1) {
    const val = from + i * inc
    if (is_past_end(val, to, dir)) break
    values.push(round(val))
  }
  ensure_end_value(values, to)
  return values
}

function build_range_ticks(
  from: number,
  to: number,
  step: number | undefined,
  labels: readonly string[] | undefined,
): AxisTickLayout[] {
  const span = to - from
  const effStep =
    step !== undefined && step > 0 ? step : default_range_step(span)
  const values = step_values(from, to, effStep)
  return values.map((val, i) => ({
    key: String(val),
    along: Math.abs(span) <= 1e-9 ? 0.5 : (val - from) / span,
    value: val,
    label: labels?.[i] ?? String(val),
  }))
}

function has_items<T>(
  list: readonly T[] | undefined,
): list is readonly T[] {
  return Boolean(list && list.length > 0)
}

function has_range(node: ResolvedShapeNode): boolean {
  return node.from !== undefined && node.to !== undefined
}

/**
 * Generates the normalized tick/stop layout table for an `axis` node.
 */
export function collectAxisTickLayouts(node: ResolvedShapeNode): {
  readonly ticks: readonly AxisTickLayout[]
  readonly discrete: boolean
} {
  if (has_items(node.stops)) {
    return { ticks: build_stop_ticks(node.stops), discrete: true }
  }
  if (has_items(node.ticks)) {
    return {
      ticks: build_explicit_ticks(node.ticks, node.labels),
      discrete: false,
    }
  }
  if (has_range(node)) {
    return {
      ticks: build_range_ticks(
        node.from!,
        node.to!,
        node.step,
        node.labels,
      ),
      discrete: false,
    }
  }
  return { ticks: [], discrete: false }
}

function has_start_arrow(arrow: ArrowKind): boolean {
  return arrow === 'start' || arrow === 'both'
}

function has_end_arrow(arrow: ArrowKind): boolean {
  return arrow === 'end' || arrow === 'both'
}

function compute_arrow_inset(
  active: boolean,
  discrete: boolean,
  spanPx: number,
): number {
  if (!active || discrete) return 0
  return Math.min(AXIS_ARROW_INSET_PX, spanPx * 0.15)
}

function lr_rail_geometry(
  node: ResolvedShapeNode,
  rect: Rect,
  arrow: ArrowKind,
  discrete: boolean,
): AxisRailGeometry {
  const railY = rect.y + AXIS_LR_RAIL_Y
  const padL = has_start_arrow(arrow) ? 10 : 8
  const unitW = node.unit
    ? Math.ceil(estimateTextWidthPx(node.unit, 10.5, true) + 18)
    : 0
  const padR = unitW > 0 ? unitW : has_end_arrow(arrow) ? 10 : 8
  const x0 = rect.x + Math.min(padL, rect.w * 0.25)
  const x1 = Math.max(
    x0 + 1,
    rect.x + rect.w - Math.min(padR, rect.w * 0.4),
  )
  const span = x1 - x0
  const inL = compute_arrow_inset(has_start_arrow(arrow), discrete, span)
  const inR = compute_arrow_inset(has_end_arrow(arrow), discrete, span)
  return {
    dir: 'lr',
    arrow,
    discrete,
    start: [x0, railY],
    end: [x1, railY],
    tickStart: [x0 + inL, railY],
    tickEnd: [x1 - inR, railY],
  }
}

function tb_rail_geometry(
  node: ResolvedShapeNode,
  rect: Rect,
  arrow: ArrowKind,
  discrete: boolean,
): AxisRailGeometry {
  const railX = rect.x + AXIS_TB_RAIL_X
  const padT = has_start_arrow(arrow) ? 10 : 8
  const padB = node.unit ? 22 : has_end_arrow(arrow) ? 10 : 8
  const y0 = rect.y + Math.min(padT, rect.h * 0.25)
  const y1 = Math.max(
    y0 + 1,
    rect.y + rect.h - Math.min(padB, rect.h * 0.4),
  )
  const span = y1 - y0
  const inT = compute_arrow_inset(has_start_arrow(arrow), discrete, span)
  const inB = compute_arrow_inset(has_end_arrow(arrow), discrete, span)
  return {
    dir: 'tb',
    arrow,
    discrete,
    start: [railX, y0],
    end: [railX, y1],
    tickStart: [railX, y0 + inT],
    tickEnd: [railX, y1 - inB],
  }
}

/**
 * Computes the pixel-space rail endpoints and calibrated tick span for an
 * `axis` part rectangle.
 */
export function axisRailGeometry(
  node: ResolvedShapeNode,
  rect: Rect,
): AxisRailGeometry {
  const dir: AxisDir = node.dir ?? 'lr'
  const arrow: ArrowKind = node.arrow ?? 'none'
  const discrete = Boolean(node.stops && node.stops.length > 0)
  return dir === 'tb'
    ? tb_rail_geometry(node, rect, arrow, discrete)
    : lr_rail_geometry(node, rect, arrow, discrete)
}

function rail_fraction(
  pt: Point,
  start: Point,
  end: Point,
  dir: AxisDir,
): number {
  const a = dir === 'tb' ? start[1] : start[0]
  const b = dir === 'tb' ? end[1] : end[0]
  const v = dir === 'tb' ? pt[1] : pt[0]
  const span = b - a
  return Math.abs(span) <= 1e-6 ? 0.5 : (v - a) / span
}

/**
 * Builds the complete render-ready {@link PlannedAxis} metadata for an
 * `axis` part at `rect`.
 */
export function buildPlannedAxis(
  node: ResolvedShapeNode,
  rect: Rect,
): PlannedAxis {
  const geom = axisRailGeometry(node, rect)
  const { ticks: rawTicks, discrete } = collectAxisTickLayouts(node)
  const ticks: PlannedAxisTick[] = rawTicks.map((t) => {
    const at = lerp(geom.tickStart, geom.tickEnd, t.along)
    return {
      key: t.key,
      at,
      along: round(rail_fraction(at, geom.start, geom.end, geom.dir)),
      ...optional('value', t.value),
      ...optional('label', t.label),
    }
  })
  return {
    dir: geom.dir,
    start: geom.start,
    end: geom.end,
    arrow: geom.arrow,
    ticks,
    ...optional('unit', node.unit),
    ...(discrete ? { discrete: true } : {}),
  }
}

/* ---------- Semantic `#<key>` Resolution --------------------------------- */

function match_label_index(
  labels: readonly string[] | undefined,
  key: string,
): number {
  if (!labels?.length) return -1
  const lower = key.trim().toLowerCase()
  const slug = slugifyAxisKey(key)
  return labels.findIndex(
    (label) =>
      label.trim().toLowerCase() === lower ||
      slugifyAxisKey(label) === slug,
  )
}

function stop_index_along(index: number, count: number): number {
  return count <= 1 ? 0.5 : (index + 0.5) / count
}

function valid_stop_index(idx: number | undefined, count: number): boolean {
  return (
    idx !== undefined && Number.isInteger(idx) && idx >= 0 && idx < count
  )
}

function resolve_stop_along(
  stops: readonly string[],
  key: string,
): number | undefined {
  const byLabel = match_label_index(stops, key)
  if (byLabel >= 0) return stop_index_along(byLabel, stops.length)
  const idx = parse_finite(key)
  return valid_stop_index(idx, stops.length)
    ? stop_index_along(idx!, stops.length)
    : undefined
}

function in_numeric_span(a: number, b: number, num: number): boolean {
  return (
    num >= Math.min(a, b) && num <= Math.max(a, b) && Math.abs(b - a) > 1e-9
  )
}

function matches_direction(
  a: number,
  b: number,
  ascending: boolean,
): boolean {
  return ascending ? b > a : b < a
}

function interp_directed_pair(
  a: AxisTickValue | undefined,
  b: AxisTickValue | undefined,
  num: number,
  ascending: boolean,
): number | undefined {
  if (typeof a !== 'number' || typeof b !== 'number') return undefined
  if (!matches_direction(a, b, ascending)) return undefined
  return in_numeric_span(a, b, num) ? (num - a) / (b - a) : undefined
}

function scan_numeric_ticks(
  ticks: readonly AxisTickValue[],
  num: number,
  ascending: boolean,
): number | undefined {
  const n = ticks.length
  for (let i = 0; i < n - 1; i += 1) {
    const frac = interp_directed_pair(
      ticks[i],
      ticks[i + 1],
      num,
      ascending,
    )
    if (frac !== undefined) return (i + frac) / (n - 1)
  }
  return undefined
}

function bracket_numeric_ticks(
  ticks: readonly AxisTickValue[],
  num: number,
): number | undefined {
  return (
    scan_numeric_ticks(ticks, num, true) ??
    scan_numeric_ticks(ticks, num, false)
  )
}

function linear_numeric_ticks_fallback(
  ticks: readonly AxisTickValue[],
  num: number,
): number | undefined {
  const nums = ticks.filter((t): t is number => typeof t === 'number')
  if (nums.length < 2) return undefined
  const lo = Math.min(...nums)
  const hi = Math.max(...nums)
  if (hi - lo <= 1e-9) return 0.5
  return Math.max(0, Math.min(1, (num - lo) / (hi - lo)))
}

function match_explicit_tick_index(
  ticks: readonly AxisTickValue[],
  labels: readonly string[] | undefined,
  key: string,
): number {
  const exact = ticks.findIndex((t) => String(t) === key)
  if (exact >= 0) return exact
  const byLabel = match_label_index(labels, key)
  if (byLabel >= 0) return byLabel
  const num = parse_finite(key)
  if (num === undefined) return -1
  return ticks.findIndex(
    (t) => typeof t === 'number' && Math.abs(t - num) < 1e-9,
  )
}

function resolve_explicit_ticks_along(
  ticks: readonly AxisTickValue[],
  labels: readonly string[] | undefined,
  key: string,
): number | undefined {
  const idx = match_explicit_tick_index(ticks, labels, key)
  if (idx >= 0) return ticks.length <= 1 ? 0.5 : idx / (ticks.length - 1)
  const num = parse_finite(key)
  if (num === undefined) return undefined
  return (
    bracket_numeric_ticks(ticks, num) ??
    linear_numeric_ticks_fallback(ticks, num)
  )
}

function resolve_range_along(
  node: ResolvedShapeNode,
  key: string,
): number | undefined {
  const from = node.from!
  const to = node.to!
  const num = parse_finite(key)
  if (num !== undefined) {
    const span = to - from
    return Math.abs(span) <= 1e-9
      ? 0.5
      : Math.max(0, Math.min(1, (num - from) / span))
  }
  const { ticks } = collectAxisTickLayouts(node)
  const labels = ticks.map((t) => t.label ?? t.key)
  const idx = match_label_index(labels, key)
  return idx >= 0 ? ticks[idx]?.along : undefined
}

/**
 * Resolves an `axis` attachment key (`#00`, `#17`, `#dsl`, `#0`) to a
 * normalized fraction `t` (`0..1`) along the axis's calibrated tick span.
 */
export function resolveAxisKeyAlong(
  node: ResolvedShapeNode,
  key: string,
): number | undefined {
  if (has_items(node.stops)) return resolve_stop_along(node.stops, key)
  if (has_items(node.ticks)) {
    return resolve_explicit_ticks_along(node.ticks, node.labels, key)
  }
  if (has_range(node)) return resolve_range_along(node, key)
  const num = parse_finite(key)
  return num !== undefined ? Math.max(0, Math.min(1, num)) : undefined
}

/**
 * Resolves an `axis` `#<key>` reference to its exact SVG pixel point `at`
 * on the rail and normalized fraction `along` along `rect`.
 */
export function resolveAxisPoint(
  node: ResolvedShapeNode,
  rect: Rect,
  key: string,
): { readonly at: Point; readonly along: number } | undefined {
  const t = resolveAxisKeyAlong(node, key)
  if (t === undefined) return undefined
  const geom = axisRailGeometry(node, rect)
  const at = lerp(geom.tickStart, geom.tickEnd, t)
  const along = rail_fraction(at, geom.start, geom.end, geom.dir)
  return { at, along }
}

function label_matches_key(
  label: string | undefined,
  lower: string,
  slug: string,
): boolean {
  if (label === undefined) return false
  return (
    label.trim().toLowerCase() === lower || slugifyAxisKey(label) === slug
  )
}

function tick_matches_key(
  tick: PlannedAxisTick,
  lower: string,
  slug: string,
  num: number | undefined,
): boolean {
  if (tick.key.toLowerCase() === lower) return true
  if (label_matches_key(tick.label, lower, slug)) return true
  return (
    num !== undefined &&
    tick.value !== undefined &&
    Math.abs(tick.value - num) < 1e-9
  )
}

function find_planned_tick_exact(
  ticks: readonly PlannedAxisTick[],
  key: string,
): PlannedAxisTick | undefined {
  const lower = key.trim().toLowerCase()
  const slug = slugifyAxisKey(key)
  const num = parse_finite(key)
  return ticks.find((t) => tick_matches_key(t, lower, slug, num))
}

function interp_planned_pair(
  a: PlannedAxisTick | undefined,
  b: PlannedAxisTick | undefined,
  num: number,
  ascending: boolean,
): Point | undefined {
  if (!a || !b) return undefined
  const frac = interp_directed_pair(a.value, b.value, num, ascending)
  return frac !== undefined ? lerp(a.at, b.at, frac) : undefined
}

function scan_planned_ticks(
  ticks: readonly PlannedAxisTick[],
  num: number,
  ascending: boolean,
): Point | undefined {
  for (let i = 0; i < ticks.length - 1; i += 1) {
    const pt = interp_planned_pair(ticks[i], ticks[i + 1], num, ascending)
    if (pt) return pt
  }
  return undefined
}

function interpolate_planned_ticks(
  ticks: readonly PlannedAxisTick[],
  num: number,
): Point | undefined {
  return (
    scan_planned_ticks(ticks, num, true) ??
    scan_planned_ticks(ticks, num, false)
  )
}

function resolve_numeric_planned_tick(
  axis: PlannedAxis,
  num: number,
): Point | undefined {
  if (axis.discrete && Number.isInteger(num)) {
    return axis.ticks[num]?.at
  }
  return interpolate_planned_ticks(axis.ticks, num)
}

/**
 * Resolves a `#<key>` reference directly against a laid-out
 * {@link PlannedAxis} (used by `planDim`, `planNote`, and `planMark`).
 */
export function resolvePlannedAxisTickAt(
  axis: PlannedAxis,
  key: string,
): Point | undefined {
  const exact = find_planned_tick_exact(axis.ticks, key)
  if (exact) return exact.at
  const num = parse_finite(key)
  return num === undefined
    ? undefined
    : resolve_numeric_planned_tick(axis, num)
}

/* ---------- Axis Tick & Unit Label Obstacles ----------------------------- */

function axis_tick_label_rect(tick: PlannedAxisTick, dir: AxisDir): Rect {
  const label = tick.label ?? ''
  const w = Math.ceil(estimateTextWidthPx(label, 10.5, false) + 8)
  const [tx, ty] = tick.at
  return dir === 'tb'
    ? { x: tx + 8, y: ty - 7, w, h: 14 }
    : { x: tx - w / 2, y: ty + 7, w, h: 16 }
}

function axis_unit_label_rect(axis: PlannedAxis): Rect | undefined {
  if (!axis.unit) return undefined
  const w = Math.ceil(estimateTextWidthPx(axis.unit, 10.5, true) + 8)
  const [ex, ey] = axis.end
  return axis.dir === 'tb'
    ? { x: ex - w / 2, y: ey + 6, w, h: 16 }
    : { x: ex + 8, y: ey - 8, w, h: 16 }
}

function collect_axis_label_rects(axis: PlannedAxis): Rect[] {
  const out: Rect[] = []
  for (const tick of axis.ticks) {
    if (tick.label) out.push(axis_tick_label_rect(tick, axis.dir))
  }
  const unitRect = axis_unit_label_rect(axis)
  if (unitRect) out.push(unitRect)
  return out
}

/**
 * Collects bounding rectangles for every rendered tick label and unit
 * caption on a laid-out `axis` part so wire pills, notes, and dims never
 * overlap axis typography.
 */
export function axisLabelObstacles(part: PlannedPart): Rect[] {
  if (part.shape !== 'axis' || !part.axis) return []
  return collect_axis_label_rects(part.axis)
}
