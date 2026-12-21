import {
  ANSI_COLORS,
  compileBlueprint,
  createInteractionState,
  goToStep,
  isAnsiColor,
  isSafeCssColor,
  resolveTheme,
  viewportTransform,
} from '@ekesti/blueprint-core'
import type {
  BlueprintSpec,
  BlueprintTheme,
  ColorValue,
  CompileOptions,
  CompileResult,
  InspectorInfo,
  InteractionSnapshot,
  InteractionState,
  Variant,
  ViewportState,
} from '@ekesti/blueprint-core'

import type {
  BlueprintLabels,
  BlueprintProps,
  ResolvedBlueprintLabels,
} from './types'

/**
 * Interactive Blueprint SVG target identified from a DOM event.
 */
export interface BlueprintTarget {
  readonly kind: 'part' | 'wire'
  readonly id: string
}

/**
 * Minimal DOM-like interface required by {@link syncSvgClasses}, allowing
 * zero-overhead browser DOM updates and lightweight unit testing.
 */
export interface ClassListLike {
  toggle(token: string, force?: boolean): boolean
}

export interface ElementLike {
  readonly classList: ClassListLike
  getAttribute(name: string): string | null
  querySelectorAll(selector: string): Iterable<ElementLike>
}

interface _ClosestCapable {
  closest(
    selector: string,
  ): { getAttribute(name: string): string | null } | null
}

const DEFAULT_LABELS: ResolvedBlueprintLabels = {
  expand: 'Expand diagram',
  dialog: 'Blueprint full view',
  close: 'Close full view',
  copySvg: 'Copy SVG',
  copied: 'Copied',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  fit: 'Fit to view',
  prevStep: 'Previous step',
  nextStep: 'Next step',
  reset: 'Overview',
  traceDirect: 'Direct',
  traceUpstream: 'Upstream',
  traceDownstream: 'Downstream',
  traceAll: 'All',
  clearPin: 'Clear pin',
  layers: 'Layers',
  openLink: 'Open',
}

function strip_undefined<T extends object>(obj: T): Partial<T> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) out[key] = value
  }
  return out as Partial<T>
}

/**
 * Merges user-provided partial labels with sensible English defaults.
 */
export function resolveLabels(
  labels?: BlueprintLabels,
): ResolvedBlueprintLabels {
  if (!labels) return DEFAULT_LABELS
  return { ...DEFAULT_LABELS, ...strip_undefined(labels) }
}

function build_inline_spec(props: BlueprintProps): BlueprintSpec {
  const variant: Variant | undefined =
    typeof props.variant === 'string' ? props.variant : undefined
  const fields = strip_undefined({
    title: props.title,
    label: props.label,
    variant,
    theme: props.theme,
    accent: props.accent,
    projection: props.projection,
    grid: props.grid,
    origin: props.origin,
    seed: props.seed,
    wires: props.wires,
    dims: props.dims,
    notes: props.notes,
    marks: props.marks,
    steps: props.steps,
    layers: props.layers,
  })
  return { ...fields, nodes: props.nodes ?? [] }
}

function merge_compile_options(
  props: BlueprintProps,
  options?: CompileOptions,
): CompileOptions {
  return {
    ...strip_undefined({
      variant: props.variant,
      theme: props.theme,
      accent: props.accent,
      customThemes: props.customThemes,
    }),
    ...options,
  }
}

function resolve_accent_var(
  accent: ColorValue | undefined,
): string | undefined {
  if (accent === undefined || accent === 'accent') return undefined
  if (isAnsiColor(accent)) return `--_accent:var(--bp-ansi-${accent})`
  return isSafeCssColor(accent) ? `--_accent:${accent.trim()}` : undefined
}

function theme_palette_decls(
  themeName: string | undefined,
  customThemes?: Readonly<Record<string, BlueprintTheme>>,
): string[] {
  if (themeName === undefined || themeName === 'cosmofi') return []
  const theme = resolveTheme(themeName, customThemes)
  return ANSI_COLORS.map(
    (name) =>
      `--bp-ansi-${name}:light-dark(${theme.light[name]},${theme.dark[name]})`,
  )
}

/**
 * Builds inline CSS variable declarations for a non-default theme or
 * diagram-level accent so sibling UI (like `<InspectorBar>`) matches the
 * rendered SVG palette.
 */
export function resolveFigureThemeStyle(
  themeName: string | undefined,
  accent: ColorValue | undefined,
  customThemes?: Readonly<Record<string, BlueprintTheme>>,
): string | undefined {
  const decls = theme_palette_decls(themeName, customThemes)
  const accentDecl = resolve_accent_var(accent)
  if (accentDecl) decls.push(accentDecl)
  return decls.length > 0 ? decls.join(';') : undefined
}

/**
 * Compiles `<Blueprint>` props (`source`, `spec`, or inline spec fields)
 * via {@link compileBlueprint}.
 */
export function resolveBlueprintInput(
  props: BlueprintProps,
  options?: CompileOptions,
): CompileResult {
  const compileOpts = merge_compile_options(props, options)
  if (props.source !== undefined) {
    return compileBlueprint(props.source, compileOpts)
  }
  const spec = props.spec ?? build_inline_spec(props)
  return compileBlueprint(spec, compileOpts)
}

/**
 * Creates the initial {@link InteractionState} for a compiled scene,
 * honoring an optional `initialStep`.
 */
export function createInitialInteraction(
  result: CompileResult,
  initialStep: number | undefined,
): InteractionState {
  const base = createInteractionState(result.scene)
  if (initialStep === undefined || initialStep < 0) return base
  return goToStep(base, initialStep)
}

function has_closest(value: unknown): value is _ClosestCapable {
  return (
    typeof value === 'object' &&
    value !== null &&
    'closest' in value &&
    typeof (value as { closest?: unknown }).closest === 'function'
  )
}

function read_closest_attr(
  node: _ClosestCapable,
  selector: string,
  attr: string,
): string | undefined {
  const found = node.closest(selector)
  const val = found?.getAttribute(attr)
  return val && val.length > 0 ? val : undefined
}

/**
 * Finds the nearest Blueprint part (`[data-bp-id]`) or wire
 * (`[data-bp-wire]`) from a DOM event target.
 */
export function findBlueprintTarget(
  target: EventTarget | null,
): BlueprintTarget | undefined {
  if (!has_closest(target)) return undefined
  const partId = read_closest_attr(target, '[data-bp-id]', 'data-bp-id')
  if (partId !== undefined) return { kind: 'part', id: partId }
  const wireId = read_closest_attr(target, '[data-bp-wire]', 'data-bp-wire')
  if (wireId !== undefined) return { kind: 'wire', id: wireId }
  return undefined
}

/**
 * Returns `true` when `target` is inside an interactive link (`a[href]`).
 */
export function isInsideLink(target: EventTarget | null): boolean {
  if (!has_closest(target)) return false
  return target.closest('a[href]') !== null
}

/**
 * Finds the part ID if `target` is inside a Blueprint part and not inside a
 * link.
 */
export function findClickablePartId(
  target: EventTarget | null,
): string | undefined {
  if (isInsideLink(target)) return undefined
  const found = findBlueprintTarget(target)
  return found?.kind === 'part' ? found.id : undefined
}

function sync_layer_flag(
  el: ElementLike,
  hiddenLayers: ReadonlySet<string>,
): void {
  const layer = el.getAttribute('data-bp-layer')
  const hidden = layer !== null && hiddenLayers.has(layer)
  el.classList.toggle('is-hidden-layer', hidden)
}

function is_target_part(
  id: string,
  snapshot: InteractionSnapshot,
): boolean {
  if (snapshot.pinnedPart !== undefined) return snapshot.pinnedPart === id
  return snapshot.hoveredPart === id
}

function sync_parts(
  svgEl: ElementLike,
  snapshot: InteractionSnapshot,
): void {
  for (const el of svgEl.querySelectorAll('[data-bp-id]')) {
    const id = el.getAttribute('data-bp-id') ?? ''
    const lit = snapshot.activeParts.has(id)
    el.classList.toggle('is-lit', lit)
    el.classList.toggle('is-pinned', snapshot.pinnedPart === id)
    el.classList.toggle('is-target', is_target_part(id, snapshot))
    el.classList.toggle('is-dim', snapshot.dimmed && !lit)
    sync_layer_flag(el, snapshot.hiddenLayers)
  }
}

function sync_wires(
  svgEl: ElementLike,
  snapshot: InteractionSnapshot,
): void {
  for (const el of svgEl.querySelectorAll('[data-bp-wire]')) {
    const id = el.getAttribute('data-bp-wire') ?? ''
    const lit = snapshot.activeWires.has(id)
    el.classList.toggle('is-lit', lit)
    el.classList.toggle('is-dim', snapshot.dimmed && !lit)
    sync_layer_flag(el, snapshot.hiddenLayers)
  }
}

function group_has_active_part(
  groupId: string,
  activeParts: ReadonlySet<string>,
): boolean {
  if (activeParts.has(groupId)) return true
  const prefix = `${groupId}.`
  for (const id of activeParts) {
    if (id.startsWith(prefix)) return true
  }
  return false
}

function sync_groups(
  svgEl: ElementLike,
  snapshot: InteractionSnapshot,
): void {
  for (const el of svgEl.querySelectorAll('[data-bp-group]')) {
    const id = el.getAttribute('data-bp-group') ?? ''
    const lit = group_has_active_part(id, snapshot.activeParts)
    el.classList.toggle('is-lit', lit)
    el.classList.toggle('is-dim', snapshot.dimmed && !lit)
    sync_layer_flag(el, snapshot.hiddenLayers)
  }
}

function sync_lifelines(
  svgEl: ElementLike,
  snapshot: InteractionSnapshot,
): void {
  for (const el of svgEl.querySelectorAll('[data-bp-lifeline]')) {
    const id = el.getAttribute('data-bp-lifeline') ?? ''
    const lit = snapshot.activeParts.has(id)
    el.classList.toggle('is-lit', lit)
    el.classList.toggle('is-dim', snapshot.dimmed && !lit)
    sync_layer_flag(el, snapshot.hiddenLayers)
  }
}

function sync_frames(
  svgEl: ElementLike,
  snapshot: InteractionSnapshot,
): void {
  for (const el of svgEl.querySelectorAll('[data-bp-frame]')) {
    const id = el.getAttribute('data-bp-frame') ?? ''
    const lit = snapshot.activeParts.has(id)
    el.classList.toggle('is-lit', lit)
    el.classList.toggle('is-dim', snapshot.dimmed && !lit)
    sync_layer_flag(el, snapshot.hiddenLayers)
  }
}

function sync_other_layers(
  svgEl: ElementLike,
  snapshot: InteractionSnapshot,
): void {
  for (const el of svgEl.querySelectorAll('[data-bp-layer]')) {
    sync_layer_flag(el, snapshot.hiddenLayers)
  }
}

/**
 * Synchronizes interactive CSS classes (`.is-lit`, `.is-dim`, `.is-pinned`,
 * `.is-hidden-layer`, `.has-focus`) directly on rendered SVG DOM nodes
 * without re-serializing SVG markup.
 */
export function syncSvgClasses(
  svgEl: ElementLike | null | undefined,
  snapshot: InteractionSnapshot,
): void {
  if (!svgEl) return
  svgEl.classList.toggle('has-focus', snapshot.dimmed)
  sync_parts(svgEl, snapshot)
  sync_wires(svgEl, snapshot)
  sync_groups(svgEl, snapshot)
  sync_lifelines(svgEl, snapshot)
  sync_frames(svgEl, snapshot)
  sync_other_layers(svgEl, snapshot)
}

function has_inspector_text(info: InspectorInfo): boolean {
  return Boolean(info.detail ?? info.note ?? info.href)
}

function has_inspector_meta(info: InspectorInfo): boolean {
  if (info.fields && info.fields.length > 0) return true
  return Boolean(info.color ?? info.badge ?? info.state)
}

function has_inspector_relations(info: InspectorInfo): boolean {
  return (
    info.ports.length > 0 ||
    info.incoming.length > 0 ||
    info.outgoing.length > 0
  )
}

/**
 * Returns `true` when an {@link InspectorInfo} payload carries metadata
 * worth displaying in the detail inspector bar.
 */
export function hasInspectorContent(
  info: InspectorInfo | undefined,
): info is InspectorInfo {
  if (!info) return false
  return (
    has_inspector_text(info) ||
    has_inspector_meta(info) ||
    has_inspector_relations(info)
  )
}

const SKIP_STAGE_TAGS = new Set(['title', 'desc', 'style', 'defs'])

/**
 * Ensures the SVG element has a `<g class="bp-stage">` wrapping all visual
 * body elements so pan/zoom transforms update cleanly in place.
 */
export function ensureStageGroup(svgEl: SVGSVGElement): SVGGElement {
  const existing = svgEl.querySelector<SVGGElement>(':scope > g.bp-stage')
  if (existing) return existing
  const stage = document.createElementNS('http://www.w3.org/2000/svg', 'g')
  stage.setAttribute('class', 'bp-stage')
  const children = [...svgEl.children]
  for (const child of children) {
    if (!SKIP_STAGE_TAGS.has(child.tagName.toLowerCase())) {
      stage.append(child)
    }
  }
  svgEl.append(stage)
  return stage
}

/**
 * Applies {@link viewportTransform} to the `<g class="bp-stage">` inside
 * `svgEl`.
 */
export function syncStageViewport(
  svgEl: SVGSVGElement | null | undefined,
  viewport: ViewportState,
): void {
  if (!svgEl) return
  const stage = ensureStageGroup(svgEl)
  stage.setAttribute('transform', viewportTransform(viewport))
}

/**
 * Maps screen-space drag deltas into stage-space deltas, accounting for
 * mobile portrait 90-degree rotation.
 */
export function rotateDragDelta(
  dx: number,
  dy: number,
  rotateDeg: number,
): readonly [number, number] {
  if (rotateDeg === 90) return [dy, -dx]
  return [dx, dy]
}

/**
 * Default identity pan/zoom viewport state matching
 * `@ekesti/blueprint-core`.
 */
export const INITIAL_VIEWPORT: ViewportState = {
  scale: 1,
  tx: 0,
  ty: 0,
  minScale: 0.25,
  maxScale: 4,
}

/**
 * Formats a viewport scale factor as a rounded percentage string.
 */
export function formatZoomPercent(scale: number): string {
  return `${Math.round(scale * 100)}%`
}
