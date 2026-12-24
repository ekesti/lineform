<!--
  @component
  `<Lineform>` — SSR-complete, interactive technical schematic viewer
  powered by `lineform`. Accepts Lineform DSL (`source`),
  structured `LineformSpec` (`spec`), or inline spec props.
-->
<script lang="ts">
  import { render } from 'lineform'
  import {
    clearHover,
    clearPin,
    clearStep,
    goStep,
    hoverPart,
    hoverWire,
    inspect,
    nextStep,
    pin,
    prevStep,
    snapshot as get_snapshot,
    toggleLayer,
    togglePin,
    trace,
  } from 'lineform/interact'
  import type { TraceMode } from 'lineform/interact'
  import type { Attachment } from 'svelte/attachments'

  import ControlsBar from './controls-bar.svelte'
  import DiagnosticPanel from './diagnostic-panel.svelte'
  import {
    computeInlineSvgWidth,
    createInitialInteraction,
    findLineformTarget,
    findClickablePartId,
    hasInspectorContent,
    resolveLineformInput,
    resolveFigureThemeStyle,
    resolveLabels,
    syncSvgClasses,
  } from './dom'
  import type { LineformTarget } from './dom'
  import { prefersReducedMotion } from './focus-trap'
  import FullscreenModal from './fullscreen-modal.svelte'
  import { createHoverScheduler } from './hover'
  import InspectorBar from './inspector-bar.svelte'
  import { readViewportMetrics } from './motion'
  import type { MorphRect, ViewportMetrics } from './motion'
  import type { LineformProps } from './types'

  let {
    source,
    spec,
    title,
    caption,
    variant,
    theme,
    accent,
    themes,
    icons,
    art,
    projection,
    grid,
    symbols,
    canvas,
    origin,
    seed,
    styles,
    nodes,
    wires,
    dims,
    notes,
    marks,
    steps,
    layers,
    interactive = true,
    controls = true,
    inspector = false,
    step,
    labels,
    class: className = '',
    onselect,
    onstep,
  }: LineformProps = $props()

  const uid = $props.id()
  const prefix = $derived(`lf-${uid}`)
  const uiLabels = $derived(resolveLabels(labels))

  const compiled = $derived(
    resolveLineformInput(
      {
        source,
        spec,
        title,
        caption,
        variant,
        theme,
        accent,
        themes,
        icons,
        art,
        projection,
        grid,
        symbols,
        canvas,
        origin,
        seed,
        styles,
        nodes,
        wires,
        dims,
        notes,
        marks,
        steps,
        layers,
      },
      { prefix, inline: true },
    ),
  )

  const initialSnapshot = $derived(
    step !== undefined && step >= 0
      ? get_snapshot(createInitialInteraction(compiled, step))
      : undefined,
  )

  const svgHtml = $derived(
    initialSnapshot
      ? render(compiled.scene, {
          prefix,
          variant,
          theme,
          accent,
          themes,
          icons,
          art,
          inline: true,
          state: initialSnapshot,
        })
      : compiled.svg,
  )

  let interaction = $derived(createInitialInteraction(compiled, step))
  let keyboardFocusId = $state<string | undefined>()
  let expanded = $state(false)
  let morphHidden = $state(false)
  let originRect = $state<MorphRect | undefined>()
  let expandViewport = $state<ViewportMetrics>({
    width: 1024,
    height: 768,
    isPortrait: false,
    rotateDeg: 0,
  })
  let hasEntered = $state(false)
  let stageEl = $state<HTMLDivElement | undefined>()
  let triggerBtn = $state<HTMLButtonElement | undefined>()
  let previouslyFocused: HTMLElement | null = null

  const snapshot = $derived(get_snapshot(interaction))
  const accessibleTitle = $derived(
    compiled.scene.title ??
      compiled.scene.caption ??
      caption ??
      title ??
      '',
  )
  const hasVisualContent = $derived(
    compiled.scene.parts.length > 0 ||
      compiled.scene.groups.length > 0 ||
      compiled.scene.marks.length > 0 ||
      compiled.ok,
  )
  const hasControlsContent = $derived(
    compiled.scene.steps.length > 0 || compiled.scene.layers.length > 0,
  )
  const inspectorId = $derived(snapshot.pinnedPart ?? keyboardFocusId)
  const inspectorInfo = $derived(
    inspectorId === undefined
      ? undefined
      : inspect(compiled.scene, inspectorId),
  )
  const inspectorVisible = $derived(
    interactive &&
      controls &&
      inspector &&
      inspectorInfo !== undefined &&
      (snapshot.pinnedPart !== undefined ||
        hasInspectorContent(inspectorInfo)),
  )
  const figureThemeStyle = $derived(
    resolveFigureThemeStyle(
      theme ?? compiled.scene.theme,
      accent ?? compiled.scene.accent,
      themes,
    ),
  )
  const inlineSvgWidth = $derived(
    computeInlineSvgWidth(compiled.scene.width, compiled.scene.height),
  )
  const fullscreenSvgHtml = $derived(
    expanded
      ? render(compiled.scene, {
          prefix: `${prefix}-fs`,
          variant,
          theme,
          accent,
          themes,
          icons,
          art,
          inline: true,
          live: true,
        })
      : '',
  )

  function apply_hover_target(target: LineformTarget | undefined): void {
    if (!target) {
      interaction = clearHover(interaction)
      return
    }
    interaction =
      target.kind === 'part'
        ? hoverPart(interaction, target.id)
        : hoverWire(interaction, target.id)
  }

  const hoverScheduler = createHoverScheduler({
    enterMs: 45,
    switchMs: 30,
    leaveMs: 110,
    onChange: apply_hover_target,
  })

  function emit_step(nextIndex: number): void {
    onstep?.(nextIndex >= 0 ? nextIndex : undefined)
  }

  function handle_hover_part(partId: string | undefined): void {
    hoverScheduler.hover(
      partId === undefined ? undefined : { kind: 'part', id: partId },
    )
  }

  function handle_hover_wire(wireId: string | undefined): void {
    hoverScheduler.hover(
      wireId === undefined ? undefined : { kind: 'wire', id: wireId },
    )
  }

  function handle_clear_hover(): void {
    hoverScheduler.leave()
  }

  function handle_toggle_pin(partId: string): void {
    hoverScheduler.cancel()
    const wasPinned = interaction.pinnedPart === partId
    interaction = togglePin(interaction, partId)
    if (wasPinned) {
      interaction = clearHover(interaction)
      hoverScheduler.reset()
    }
    onselect?.(interaction.pinnedPart)
  }

  function handle_jump_part(partId: string): void {
    hoverScheduler.cancel()
    interaction = pin(interaction, partId)
    onselect?.(interaction.pinnedPart)
  }

  function handle_clear_pin(): void {
    hoverScheduler.reset()
    interaction = clearHover(clearPin(interaction))
    keyboardFocusId = undefined
    onselect?.(undefined)
  }

  function handle_trace_mode(mode: TraceMode): void {
    interaction = trace(interaction, mode)
  }

  function handle_prev_step(): void {
    interaction = prevStep(interaction)
    emit_step(interaction.activeStepIndex)
  }

  function handle_next_step(): void {
    interaction = nextStep(interaction)
    emit_step(interaction.activeStepIndex)
  }

  function handle_go_to_step(index: number): void {
    interaction = goStep(interaction, index)
    emit_step(interaction.activeStepIndex)
  }

  function handle_reset_step(): void {
    interaction = clearStep(interaction)
    emit_step(interaction.activeStepIndex)
  }

  function handle_toggle_layer(layerId: string): void {
    interaction = toggleLayer(interaction, layerId)
  }

  function handle_stage_pointer_over(event: PointerEvent): void {
    if (!interactive) return
    hoverScheduler.hover(findLineformTarget(event.target))
  }

  function handle_stage_click(event: MouseEvent): void {
    if (!interactive || !inspector) return
    const partId = findClickablePartId(event.target)
    if (partId !== undefined) {
      handle_toggle_pin(partId)
    } else if (interaction.pinnedPart !== undefined) {
      handle_clear_pin()
    }
  }

  function handle_stage_dbl_click(event: MouseEvent): void {
    if (!interactive || findLineformTarget(event.target)) return
    open_fullscreen()
  }

  function handle_stage_focus_in(event: FocusEvent): void {
    if (!interactive) return
    const found = findLineformTarget(event.target)
    if (found?.kind === 'part') {
      keyboardFocusId = found.id
      hoverScheduler.flush(found)
    }
  }

  function handle_stage_focus_out(event: FocusEvent): void {
    if (!interactive) return
    const next = event.relatedTarget as Node | null
    if (stageEl && next && stageEl.contains(next)) return
    keyboardFocusId = undefined
    hoverScheduler.flush(undefined)
  }

  function handle_part_key_activation(event: KeyboardEvent): void {
    if (!inspector || (event.key !== 'Enter' && event.key !== ' ')) {
      return
    }
    const partId = findClickablePartId(event.target)
    if (partId === undefined) return
    event.preventDefault()
    handle_toggle_pin(partId)
  }

  function handle_step_key(event: KeyboardEvent): boolean {
    if (compiled.scene.steps.length === 0) return false
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      handle_next_step()
      return true
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      handle_prev_step()
      return true
    }
    return false
  }

  function handle_escape_key(event: KeyboardEvent): boolean {
    if (event.key !== 'Escape') return false
    hoverScheduler.cancel()
    if (interaction.pinnedPart === undefined) return false
    event.preventDefault()
    handle_clear_pin()
    return true
  }

  function handle_figure_keydown(event: KeyboardEvent): void {
    if (!interactive || expanded) return
    if (handle_escape_key(event) || handle_step_key(event)) return
    handle_part_key_activation(event)
  }

  function to_morph_rect(rect: DOMRect | undefined): MorphRect | undefined {
    if (!rect || rect.width <= 0 || rect.height <= 0) return undefined
    return {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    }
  }

  function measure_origin_rect(): MorphRect | undefined {
    const el =
      stageEl?.querySelector<SVGSVGElement>('svg.lf-svg') ?? stageEl
    return to_morph_rect(el?.getBoundingClientRect())
  }

  function open_fullscreen(): void {
    hoverScheduler.cancel()
    previouslyFocused =
      typeof document !== 'undefined' &&
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    originRect = measure_origin_rect()
    expandViewport = readViewportMetrics()
    morphHidden = true
    expanded = true
  }

  function close_fullscreen(): void {
    originRect = measure_origin_rect() ?? originRect
    expanded = false
    if (prefersReducedMotion()) morphHidden = false
    if (triggerBtn) triggerBtn.focus({ preventScroll: true })
    else previouslyFocused?.focus({ preventScroll: true })
    previouslyFocused = null
  }

  function handle_fullscreen_outro_end(): void {
    if (!expanded) morphHidden = false
  }

  const observe_visibility: Attachment<HTMLElement> = (node) => {
    if (
      prefersReducedMotion() ||
      typeof IntersectionObserver === 'undefined'
    ) {
      hasEntered = true
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          hasEntered = true
          observer.disconnect()
        }
      },
      { threshold: 0.2 },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }

  $effect(() => () => hoverScheduler.cancel())

  $effect(() => {
    const _markup = svgHtml
    void _markup
    const svg = stageEl?.querySelector<SVGSVGElement>('svg.lf-svg')
    if (!svg) return
    if (!prefersReducedMotion()) {
      svg.classList.add('is-armed')
    }
    svg.classList.toggle('is-live', hasEntered)
    syncSvgClasses(svg, snapshot)
  })
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<figure
  class={[
    'lf-figure',
    className,
    {
      'is-iso': compiled.scene.iso,
      'has-focus': snapshot.dimmed,
      'is-inspectable': interactive && inspector,
    },
  ]}
  style={figureThemeStyle}
  data-wide=""
  onkeydown={handle_figure_keydown}
>
  {#if !compiled.ok}
    <DiagnosticPanel diagnostics={compiled.diagnostics} {source} />
  {/if}

  {#if hasVisualContent}
    <div class={['lf-canvas', { 'is-morphed': morphHidden }]}>
      <div
        bind:this={stageEl}
        class="lf-stage-host"
        style:--lf-inline-w="{inlineSvgWidth}px"
        role="presentation"
        {@attach observe_visibility}
        onpointerover={handle_stage_pointer_over}
        onpointerleave={handle_clear_hover}
        onfocusin={handle_stage_focus_in}
        onfocusout={handle_stage_focus_out}
        onclick={handle_stage_click}
        ondblclick={handle_stage_dbl_click}
      >
        {@html svgHtml}
      </div>

      {#if interactive && controls}
        <button
          bind:this={triggerBtn}
          type="button"
          class="lf-expand"
          aria-label={
            accessibleTitle
              ? `${uiLabels.expand}: ${accessibleTitle}`
              : uiLabels.expand
          }
          onclick={open_fullscreen}
        >
          <span class="lf-expand-chip" aria-hidden="true">
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M15 3h6v6" />
              <path d="m21 3-7 7" />
              <path d="m3 21 7-7" />
              <path d="M9 21H3v-6" />
            </svg>
          </span>
        </button>
      {/if}
    </div>
  {/if}

  {#if interactive && controls && hasControlsContent}
    <ControlsBar
      steps={compiled.scene.steps}
      layers={compiled.scene.layers}
      activeStepIndex={snapshot.activeStepIndex}
      activeStep={snapshot.activeStep}
      hiddenLayers={snapshot.hiddenLayers}
      labels={uiLabels}
      onPrevStep={handle_prev_step}
      onNextStep={handle_next_step}
      onGoToStep={handle_go_to_step}
      onResetStep={handle_reset_step}
      onToggleLayer={handle_toggle_layer}
    />
  {/if}

  {#if inspectorVisible && inspectorInfo}
    <InspectorBar
      info={inspectorInfo}
      pinned={snapshot.pinnedPart === inspectorInfo.id}
      traceMode={snapshot.traceMode}
      labels={uiLabels}
      onTraceMode={handle_trace_mode}
      onJumpPart={handle_jump_part}
      onClearPin={handle_clear_pin}
    />
  {/if}
</figure>

{#if expanded}
  <FullscreenModal
    scene={compiled.scene}
    svgHtml={fullscreenSvgHtml}
    title={accessibleTitle}
    {variant}
    {theme}
    {accent}
    {themes}
    {icons}
    {art}
    themeStyle={figureThemeStyle}
    {snapshot}
    {interactive}
    inspectable={inspector}
    labels={uiLabels}
    rotateDeg={expandViewport.rotateDeg}
    initialWidth={expandViewport.width}
    initialHeight={expandViewport.height}
    {originRect}
    getOriginRect={measure_origin_rect}
    onClose={close_fullscreen}
    onOutroEnd={handle_fullscreen_outro_end}
    onHoverPart={handle_hover_part}
    onHoverWire={handle_hover_wire}
    onClearHover={handle_clear_hover}
    onTogglePin={handle_toggle_pin}
  />
{/if}

<style>
  .lf-figure {
    --_ink: var(--lf-ink, light-dark(#1e1e1e, #e4e4e4));
    --_paper: var(--lf-paper, light-dark(#ffffff, #181818));
    --lf-ansi-black: light-dark(#6e6d68, #92918b);
    --lf-ansi-red: light-dark(#9a5255, #dc8789);
    --lf-ansi-green: light-dark(#6a7038, #a0a77b);
    --lf-ansi-yellow: light-dark(#8d6135, #bd9976);
    --lf-ansi-blue: light-dark(#696685, #a19ec2);
    --lf-ansi-magenta: light-dark(#975172, #c88da5);
    --lf-ansi-cyan: light-dark(#4c7663, #7dad96);
    --lf-ansi-white: light-dark(#535248, #c1bfb3);
    --_accent: var(--lf-accent, var(--lf-ansi-magenta));
    --_border: var(
      --lf-border,
      color-mix(in oklab, var(--_ink) 22%, transparent)
    );
    --_muted: var(
      --lf-muted,
      color-mix(in oklab, var(--_ink) 58%, var(--_paper))
    );
    --_font: var(--lf-font, ui-sans-serif, system-ui, sans-serif);
    --_mono: var(--lf-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
    --_dur: var(--lf-dur, 220ms);
    --_ease: var(--lf-ease, cubic-bezier(0.22, 1, 0.36, 1));
    container-type: inline-size;
    position: relative;
    width: 100%;
    margin: 0;
    min-width: 0;
    color: var(--_ink);
    font-family: var(--_font);
  }

  .lf-canvas {
    position: relative;
    width: 100%;
  }

  .lf-canvas.is-morphed {
    pointer-events: none;
  }

  .lf-canvas.is-morphed :global(.lf-svg > g:not(.lf-paper)) {
    visibility: hidden;
  }

  .lf-canvas.is-morphed .lf-expand {
    opacity: 0;
  }

  .lf-stage-host {
    width: 100%;
  }

  .lf-stage-host :global(.lf-svg) {
    width: 100%;
    max-width: min(100%, var(--lf-inline-w, var(--lf-w, 720px)));
    max-height: var(--lf-max-h, none);
    height: auto;
    margin-inline: auto;
  }

  .lf-figure:not(.is-inspectable) :global(.lf-part) {
    cursor: default;
  }

  .lf-figure:not(.is-inspectable) :global(.lf-part .lf-href) {
    cursor: pointer;
  }

  .lf-expand {
    display: inline-flex;
    position: absolute;
    top: -0.25rem;
    right: 0;
    z-index: 2;
    align-items: center;
    justify-content: center;
    min-width: 1.625rem;
    min-height: 1.625rem;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--_muted);
    cursor: zoom-in;
    opacity: 0.48;
    transition:
      opacity var(--_dur) var(--_ease),
      color var(--_dur) var(--_ease);
  }

  .lf-expand-chip {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.625rem;
    height: 1.625rem;
    border: 1px solid color-mix(in oklab, var(--_border) 82%, transparent);
    border-radius: 5px;
    background: var(--_paper);
    transition: border-color var(--_dur) var(--_ease);
  }

  .lf-canvas:hover .lf-expand {
    opacity: 0.85;
  }

  .lf-expand:is(:hover, :focus-visible) {
    opacity: 1;
    color: var(--_accent);
    outline: none;
  }

  .lf-expand:is(:hover, :focus-visible) .lf-expand-chip {
    border-color: var(--_accent);
  }

  @media (width < 1024px), (pointer: coarse) {
    .lf-expand {
      top: -0.5rem;
      right: -0.375rem;
      min-width: 2.75rem;
      min-height: 2.75rem;
      opacity: 0.72;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .lf-expand,
    .lf-expand-chip {
      transition: none;
    }
  }
</style>
