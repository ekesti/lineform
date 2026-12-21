<!--
  @component
  `<Blueprint>` — SSR-complete, interactive technical schematic viewer
  powered by `@ekesti/blueprint-core`. Accepts Blueprint DSL (`source`),
  structured `BlueprintSpec` (`spec`), or inline spec props.
-->
<script lang="ts">
  import {
    clearHover,
    clearPin,
    clearStep,
    getInspectorInfo,
    getInteractionSnapshot,
    goToStep,
    hoverPart,
    hoverWire,
    nextStep,
    pinPart,
    prevStep,
    renderSvg,
    setTraceMode,
    toggleLayer,
    togglePinPart,
  } from '@ekesti/blueprint-core'
  import type { TraceMode } from '@ekesti/blueprint-core'
  import type { Attachment } from 'svelte/attachments'

  import ControlsBar from './controls-bar.svelte'
  import DiagnosticPanel from './diagnostic-panel.svelte'
  import {
    createInitialInteraction,
    findBlueprintTarget,
    findClickablePartId,
    hasInspectorContent,
    resolveBlueprintInput,
    resolveFigureThemeStyle,
    resolveLabels,
    syncSvgClasses,
  } from './dom.ts'
  import type { BlueprintTarget } from './dom.ts'
  import { prefersReducedMotion } from './focus-trap.ts'
  import FullscreenModal from './fullscreen-modal.svelte'
  import { createHoverScheduler } from './hover.ts'
  import InspectorBar from './inspector-bar.svelte'
  import { readViewportMetrics } from './motion.ts'
  import type { ViewportMetrics } from './motion.ts'
  import type { BlueprintProps } from './types.ts'

  let {
    source,
    spec,
    title,
    label,
    variant,
    theme,
    accent,
    customThemes,
    projection,
    grid,
    origin,
    seed,
    nodes,
    wires,
    dims,
    notes,
    marks,
    steps,
    layers,
    interactive = true,
    showControls = true,
    initialStep,
    labels,
    class: className = '',
    onSelect,
    onStepChange,
  }: BlueprintProps = $props()

  const uid = $props.id()
  const prefix = $derived(`bp-${uid}`)
  const uiLabels = $derived(resolveLabels(labels))

  const compiled = $derived(
    resolveBlueprintInput(
      {
        source,
        spec,
        title,
        label,
        variant,
        theme,
        accent,
        customThemes,
        projection,
        grid,
        origin,
        seed,
        nodes,
        wires,
        dims,
        notes,
        marks,
        steps,
        layers,
      },
      { idPrefix: prefix, inlineStyles: true },
    ),
  )

  const initialSnapshot = $derived(
    initialStep !== undefined && initialStep >= 0
      ? getInteractionSnapshot(
          createInitialInteraction(compiled, initialStep),
        )
      : undefined,
  )

  const svgHtml = $derived(
    initialSnapshot
      ? renderSvg(compiled.scene, {
          idPrefix: prefix,
          variant,
          theme,
          accent,
          customThemes,
          inlineStyles: true,
          activeState: initialSnapshot,
        })
      : compiled.svg,
  )

  let interaction = $derived(
    createInitialInteraction(compiled, initialStep),
  )
  let keyboardFocusId = $state<string | undefined>()
  let expanded = $state(false)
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

  const snapshot = $derived(getInteractionSnapshot(interaction))
  const accessibleTitle = $derived(
    compiled.scene.title ?? compiled.scene.label ?? label ?? title ?? '',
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
      : getInspectorInfo(compiled.scene, inspectorId),
  )
  const showInspector = $derived(
    interactive &&
      showControls &&
      inspectorInfo !== undefined &&
      (snapshot.pinnedPart !== undefined ||
        hasInspectorContent(inspectorInfo)),
  )
  const figureThemeStyle = $derived(
    resolveFigureThemeStyle(
      theme ?? compiled.scene.theme,
      accent ?? compiled.scene.accent,
      customThemes,
    ),
  )
  const fullscreenSvgHtml = $derived(
    expanded
      ? renderSvg(compiled.scene, {
          idPrefix: `${prefix}-fs`,
          variant,
          theme,
          accent,
          customThemes,
          inlineStyles: true,
          live: true,
        })
      : '',
  )

  function applyHoverTarget(target: BlueprintTarget | undefined): void {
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
    onChange: applyHoverTarget,
  })

  function emitStep(nextIndex: number): void {
    onStepChange?.(nextIndex >= 0 ? nextIndex : undefined)
  }

  function handleHoverPart(partId: string | undefined): void {
    hoverScheduler.hover(
      partId === undefined ? undefined : { kind: 'part', id: partId },
    )
  }

  function handleHoverWire(wireId: string | undefined): void {
    hoverScheduler.hover(
      wireId === undefined ? undefined : { kind: 'wire', id: wireId },
    )
  }

  function handleClearHover(): void {
    hoverScheduler.leave()
  }

  function handleTogglePin(partId: string): void {
    hoverScheduler.cancel()
    const wasPinned = interaction.pinnedPart === partId
    interaction = togglePinPart(interaction, partId)
    if (wasPinned) {
      interaction = clearHover(interaction)
      hoverScheduler.reset()
    }
    onSelect?.(interaction.pinnedPart)
  }

  function handleJumpPart(partId: string): void {
    hoverScheduler.cancel()
    interaction = pinPart(interaction, partId)
    onSelect?.(interaction.pinnedPart)
  }

  function handleClearPin(): void {
    hoverScheduler.reset()
    interaction = clearHover(clearPin(interaction))
    keyboardFocusId = undefined
    onSelect?.(undefined)
  }

  function handleTraceMode(mode: TraceMode): void {
    interaction = setTraceMode(interaction, mode)
  }

  function handlePrevStep(): void {
    interaction = prevStep(interaction)
    emitStep(interaction.activeStepIndex)
  }

  function handleNextStep(): void {
    interaction = nextStep(interaction)
    emitStep(interaction.activeStepIndex)
  }

  function handleGoToStep(index: number): void {
    interaction = goToStep(interaction, index)
    emitStep(interaction.activeStepIndex)
  }

  function handleResetStep(): void {
    interaction = clearStep(interaction)
    emitStep(interaction.activeStepIndex)
  }

  function handleToggleLayer(layerId: string): void {
    interaction = toggleLayer(interaction, layerId)
  }

  function handleStagePointerOver(event: PointerEvent): void {
    if (!interactive) return
    hoverScheduler.hover(findBlueprintTarget(event.target))
  }

  function handleStageClick(event: MouseEvent): void {
    if (!interactive) return
    const partId = findClickablePartId(event.target)
    if (partId !== undefined) {
      handleTogglePin(partId)
    } else if (interaction.pinnedPart !== undefined) {
      handleClearPin()
    }
  }

  function handleStageDblClick(event: MouseEvent): void {
    if (!interactive || findBlueprintTarget(event.target)) return
    openFullscreen()
  }

  function handleStageFocusIn(event: FocusEvent): void {
    if (!interactive) return
    const found = findBlueprintTarget(event.target)
    if (found?.kind === 'part') {
      keyboardFocusId = found.id
      hoverScheduler.flush(found)
    }
  }

  function handleStageFocusOut(event: FocusEvent): void {
    if (!interactive) return
    const next = event.relatedTarget as Node | null
    if (stageEl && next && stageEl.contains(next)) return
    keyboardFocusId = undefined
    hoverScheduler.flush(undefined)
  }

  function handlePartKeyActivation(event: KeyboardEvent): void {
    if (event.key !== 'Enter' && event.key !== ' ') return
    const partId = findClickablePartId(event.target)
    if (partId === undefined) return
    event.preventDefault()
    handleTogglePin(partId)
  }

  function handleStepKey(event: KeyboardEvent): boolean {
    if (compiled.scene.steps.length === 0) return false
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      handleNextStep()
      return true
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      handlePrevStep()
      return true
    }
    return false
  }

  function handleEscapeKey(event: KeyboardEvent): boolean {
    if (event.key !== 'Escape') return false
    hoverScheduler.cancel()
    if (interaction.pinnedPart === undefined) return false
    event.preventDefault()
    handleClearPin()
    return true
  }

  function handleFigureKeydown(event: KeyboardEvent): void {
    if (!interactive || expanded) return
    if (handleEscapeKey(event) || handleStepKey(event)) return
    handlePartKeyActivation(event)
  }

  function openFullscreen(): void {
    hoverScheduler.cancel()
    previouslyFocused =
      typeof document !== 'undefined' &&
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    expandViewport = readViewportMetrics()
    expanded = true
  }

  function closeFullscreen(): void {
    expanded = false
    if (triggerBtn) triggerBtn.focus()
    else previouslyFocused?.focus()
    previouslyFocused = null
  }

  const observeVisibility: Attachment<HTMLElement> = (node) => {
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
    const svg = stageEl?.querySelector<SVGSVGElement>('svg.bp-svg')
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
    'bp-figure',
    className,
    { 'is-iso': compiled.scene.iso, 'has-focus': snapshot.dimmed },
  ]}
  style={figureThemeStyle}
  data-wide=""
  onkeydown={handleFigureKeydown}
>
  {#if !compiled.ok}
    <DiagnosticPanel diagnostics={compiled.diagnostics} {source} />
  {/if}

  {#if hasVisualContent}
    <div class="bp-canvas">
      <div
        bind:this={stageEl}
        class="bp-stage-host"
        role="presentation"
        {@attach observeVisibility}
        onpointerover={handleStagePointerOver}
        onpointerleave={handleClearHover}
        onfocusin={handleStageFocusIn}
        onfocusout={handleStageFocusOut}
        onclick={handleStageClick}
        ondblclick={handleStageDblClick}
      >
        {@html svgHtml}
      </div>

      {#if interactive && showControls}
        <button
          bind:this={triggerBtn}
          type="button"
          class="bp-expand"
          aria-label={accessibleTitle
            ? `${uiLabels.expand}: ${accessibleTitle}`
            : uiLabels.expand}
          onclick={openFullscreen}
        >
          <span class="bp-expand-chip" aria-hidden="true">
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

  {#if interactive && showControls && hasControlsContent}
    <ControlsBar
      steps={compiled.scene.steps}
      layers={compiled.scene.layers}
      activeStepIndex={snapshot.activeStepIndex}
      activeStep={snapshot.activeStep}
      hiddenLayers={snapshot.hiddenLayers}
      labels={uiLabels}
      onPrevStep={handlePrevStep}
      onNextStep={handleNextStep}
      onGoToStep={handleGoToStep}
      onResetStep={handleResetStep}
      onToggleLayer={handleToggleLayer}
    />
  {/if}

  {#if showInspector && inspectorInfo}
    <InspectorBar
      info={inspectorInfo}
      pinned={snapshot.pinnedPart === inspectorInfo.id}
      traceMode={snapshot.traceMode}
      labels={uiLabels}
      onTraceMode={handleTraceMode}
      onJumpPart={handleJumpPart}
      onClearPin={handleClearPin}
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
    {customThemes}
    {snapshot}
    {interactive}
    labels={uiLabels}
    rotateDeg={expandViewport.rotateDeg}
    initialWidth={expandViewport.width}
    initialHeight={expandViewport.height}
    onClose={closeFullscreen}
    onHoverPart={handleHoverPart}
    onHoverWire={handleHoverWire}
    onClearHover={handleClearHover}
    onTogglePin={handleTogglePin}
  />
{/if}

<style>
  .bp-figure {
    --_ink: var(--bp-ink, light-dark(#1e1e1e, #e4e4e4));
    --_paper: var(--bp-paper, light-dark(#ffffff, #181818));
    --bp-ansi-black: light-dark(#6e6d68, #92918b);
    --bp-ansi-red: light-dark(#9a5255, #dc8789);
    --bp-ansi-green: light-dark(#6a7038, #a0a77b);
    --bp-ansi-yellow: light-dark(#8d6135, #bd9976);
    --bp-ansi-blue: light-dark(#696685, #a19ec2);
    --bp-ansi-magenta: light-dark(#975172, #c88da5);
    --bp-ansi-cyan: light-dark(#4c7663, #7dad96);
    --bp-ansi-white: light-dark(#535248, #c1bfb3);
    --_accent: var(--bp-accent, var(--bp-ansi-magenta));
    --_border: var(
      --bp-border,
      color-mix(in oklab, var(--_ink) 22%, transparent)
    );
    --_muted: var(
      --bp-muted,
      color-mix(in oklab, var(--_ink) 58%, var(--_paper))
    );
    --_font: var(--bp-font, ui-sans-serif, system-ui, sans-serif);
    --_mono: var(--bp-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
    --_dur: var(--bp-dur, 220ms);
    --_ease: var(--bp-ease, cubic-bezier(0.22, 1, 0.36, 1));
    container-type: inline-size;
    position: relative;
    width: 100%;
    margin: 0;
    min-width: 0;
    color: var(--_ink);
    font-family: var(--_font);
  }

  .bp-canvas {
    position: relative;
    width: 100%;
  }

  .bp-stage-host {
    width: 100%;
  }

  .bp-stage-host :global(.bp-svg) {
    width: 100%;
    max-width: min(100%, calc(var(--bp-w, 720px) * 1.15));
    max-height: var(--bp-max-h, 520px);
    height: auto;
    margin-inline: auto;
  }

  .bp-expand {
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

  .bp-expand-chip {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.625rem;
    height: 1.625rem;
    border: 1px solid color-mix(in oklab, var(--_border) 82%, transparent);
    border-radius: 5px;
    background: color-mix(in oklab, var(--_paper) 88%, transparent);
    backdrop-filter: blur(4px);
    transition: border-color var(--_dur) var(--_ease);
  }

  .bp-canvas:hover .bp-expand {
    opacity: 0.85;
  }

  .bp-expand:is(:hover, :focus-visible) {
    opacity: 1;
    color: var(--_accent);
    outline: none;
  }

  .bp-expand:is(:hover, :focus-visible) .bp-expand-chip {
    border-color: var(--_accent);
  }

  @media (width < 1024px), (pointer: coarse) {
    .bp-expand {
      top: -0.5rem;
      right: -0.375rem;
      min-width: 2.75rem;
      min-height: 2.75rem;
      opacity: 0.72;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .bp-expand,
    .bp-expand-chip {
      transition: none;
    }
  }
</style>
