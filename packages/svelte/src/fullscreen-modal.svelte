<script lang="ts">
  import {
    panBy,
    renderSvg,
    resetViewport,
    zoomAt,
    zoomIn,
    zoomOut,
  } from '@ekesti/blueprint-core'
  import type {
    BlueprintScene,
    BlueprintTheme,
    ColorValue,
    InteractionSnapshot,
    StyleVariantConfig,
    Variant,
    ViewportState,
  } from '@ekesti/blueprint-core'

  import {
    INITIAL_VIEWPORT,
    findBlueprintTarget,
    findClickablePartId,
    formatZoomPercent,
    isInsideLink,
    rotateDragDelta,
    syncSvgClasses,
  } from './dom'
  import {
    lockDocumentScroll,
    portalToBody,
    trapFocusInDialog,
  } from './focus-trap'
  import {
    backdropFade,
    expandAndRotate,
    hudSlide,
    readViewportMetrics,
    wheelZoomFactor,
  } from './motion'
  import type { ViewportMetrics } from './motion'
  import type { ResolvedBlueprintLabels } from './types'

  interface _Props {
    readonly scene: BlueprintScene
    readonly svgHtml: string
    readonly title: string
    readonly variant?: Variant | StyleVariantConfig
    readonly theme?: string
    readonly accent?: ColorValue
    readonly customThemes?: Readonly<Record<string, BlueprintTheme>>
    readonly snapshot: InteractionSnapshot
    readonly interactive: boolean
    readonly inspectable?: boolean
    readonly labels: ResolvedBlueprintLabels
    readonly rotateDeg?: number
    readonly initialWidth?: number
    readonly initialHeight?: number
    readonly onClose: () => void
    readonly onHoverPart: (partId: string | undefined) => void
    readonly onHoverWire: (wireId: string | undefined) => void
    readonly onClearHover: () => void
    readonly onTogglePin: (partId: string) => void
  }

  let {
    scene,
    svgHtml,
    title,
    variant,
    theme,
    accent,
    customThemes,
    snapshot,
    interactive,
    inspectable = false,
    labels,
    rotateDeg: initialRotateDeg = 0,
    initialWidth = 1024,
    initialHeight = 768,
    onClose,
    onHoverPart,
    onHoverWire,
    onClearHover,
    onTogglePin,
  }: _Props = $props()

  let dialogEl = $state<HTMLDivElement | undefined>()
  let closeBtn = $state<HTMLButtonElement | undefined>()
  let canvasEl = $state<HTMLDivElement | undefined>()
  let stageHost = $state<HTMLDivElement | undefined>()
  let resizedViewport = $state<ViewportMetrics | undefined>()
  let viewport = $state<ViewportState>(INITIAL_VIEWPORT)
  let dragging = $state(false)
  let copied = $state(false)

  let dragLastX = 0
  let dragLastY = 0
  let dragMoved = false
  let copyTimer: ReturnType<typeof setTimeout> | undefined

  const currentViewport = $derived(
    resizedViewport ?? {
      width: initialWidth,
      height: initialHeight,
      isPortrait: initialRotateDeg === 90,
      rotateDeg: initialRotateDeg,
    },
  )
  const vpW = $derived(currentViewport.width)
  const vpH = $derived(currentViewport.height)
  const isPortrait = $derived(currentViewport.isPortrait)
  const activeRotateDeg = $derived(currentViewport.rotateDeg)
  const zoomText = $derived(formatZoomPercent(viewport.scale))
  const stepBadge = $derived(
    snapshot.activeStep
      ? `${snapshot.activeStepIndex + 1}/${scene.steps.length} · ${snapshot.activeStep.title}`
      : '',
  )

  const fsBox = $derived.by(() => {
    const padLong = isPortrait ? 56 : 96
    const padShort = isPortrait ? 36 : 112
    const maxW = Math.max(240, (isPortrait ? vpH : vpW) - padLong)
    const maxH = Math.max(180, (isPortrait ? vpW : vpH) - padShort)
    const scale = Math.min(maxW / scene.width, maxH / scene.height)
    return {
      w: Math.round(scene.width * scale),
      h: Math.round(scene.height * scale),
    }
  })

  function handle_window_resize(): void {
    resizedViewport = readViewportMetrics()
  }

  function bind_window_resize(): () => void {
    const host = globalThis as unknown as {
      addEventListener?: (t: string, fn: () => void) => void
      removeEventListener?: (t: string, fn: () => void) => void
    }
    host.addEventListener?.('resize', handle_window_resize)
    host.addEventListener?.('orientationchange', handle_window_resize)
    return () => {
      host.removeEventListener?.('resize', handle_window_resize)
      host.removeEventListener?.('orientationchange', handle_window_resize)
    }
  }

  function handle_window_keydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    } else if (event.key === 'Tab') {
      trapFocusInDialog(event, dialogEl)
    }
  }

  function stage_center(): readonly [number, number] {
    return [fsBox.w / 2, fsBox.h / 2]
  }

  function handle_zoom_in(): void {
    viewport = zoomIn(viewport, undefined, stage_center())
  }

  function handle_zoom_out(): void {
    viewport = zoomOut(viewport, undefined, stage_center())
  }

  function handle_fit(): void {
    viewport = resetViewport(viewport)
  }

  function handle_pointer_down(event: PointerEvent): void {
    if (event.button !== 0 || isInsideLink(event.target)) return
    dragging = true
    dragMoved = false
    dragLastX = event.clientX
    dragLastY = event.clientY
    const target = event.currentTarget as HTMLElement | null
    target?.setPointerCapture(event.pointerId)
  }

  function handle_pointer_move(event: PointerEvent): void {
    if (!dragging) return
    const rawDx = event.clientX - dragLastX
    const rawDy = event.clientY - dragLastY
    if (Math.abs(rawDx) > 2 || Math.abs(rawDy) > 2) {
      dragMoved = true
    }
    dragLastX = event.clientX
    dragLastY = event.clientY
    const [rdx, rdy] = rotateDragDelta(rawDx, rawDy, activeRotateDeg)
    viewport = panBy(viewport, rdx, rdy)
  }

  function handle_pointer_up(event: PointerEvent): void {
    if (!dragging) return
    dragging = false
    const target = event.currentTarget as HTMLElement | null
    if (target?.hasPointerCapture(event.pointerId)) {
      target.releasePointerCapture(event.pointerId)
    }
  }

  function pointer_anchor(event: WheelEvent): readonly [number, number] {
    const rect = canvasEl?.getBoundingClientRect()
    if (!rect) return stage_center()
    const dx = event.clientX - (rect.left + rect.width / 2)
    const dy = event.clientY - (rect.top + rect.height / 2)
    const [ux, uy] = rotateDragDelta(dx, dy, activeRotateDeg)
    return [fsBox.w / 2 + ux, fsBox.h / 2 + uy]
  }

  function handle_wheel(event: WheelEvent): void {
    event.preventDefault()
    const deltaY = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY
    const factor = wheelZoomFactor(deltaY, event.ctrlKey)
    if (factor === 1) return
    const [ax, ay] = pointer_anchor(event)
    viewport = zoomAt(viewport, viewport.scale * factor, ax, ay)
  }

  function handle_stage_pointer_over(event: PointerEvent): void {
    if (!interactive || dragging) return
    const found = findBlueprintTarget(event.target)
    if (!found) {
      onClearHover()
      return
    }
    if (found.kind === 'part') onHoverPart(found.id)
    else onHoverWire(found.id)
  }

  function handle_stage_click(event: MouseEvent): void {
    if (!interactive || !inspectable || dragMoved) return
    const partId = findClickablePartId(event.target)
    if (partId !== undefined) onTogglePin(partId)
  }

  function handle_viewport_click(event: MouseEvent): void {
    if (dragMoved) return
    if (event.target === event.currentTarget) {
      onClose()
    }
  }

  function copy_standalone_svg(): void {
    const standalone = renderSvg(scene, {
      inlineStyles: true,
      variant,
      theme,
      accent,
      customThemes,
      activeState: snapshot,
    })
    void write_clipboard(standalone)
  }

  async function write_clipboard(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text)
      copied = true
      if (copyTimer) clearTimeout(copyTimer)
      copyTimer = setTimeout(() => {
        copied = false
      }, 1800)
    } catch {
      copied = false
    }
  }

  $effect(() => {
    const unlockScroll = lockDocumentScroll()
    const unbind = bind_window_resize()
    ;(closeBtn ?? dialogEl)?.focus()
    return () => {
      unlockScroll()
      unbind()
      if (copyTimer) clearTimeout(copyTimer)
    }
  })

  $effect(() => {
    const svg = stageHost?.querySelector<SVGSVGElement>('svg.bp-svg')
    syncSvgClasses(svg, snapshot)
  })
</script>

<svelte:window onkeydown={handle_window_keydown} />

<div
  bind:this={dialogEl}
  class={['bp-fs-root', { 'is-inspectable': interactive && inspectable }]}
  {@attach portalToBody}
  role="dialog"
  aria-modal="true"
  aria-label={title || labels.dialog}
  tabindex="-1"
>
  <div
    class="bp-fs-backdrop"
    aria-hidden="true"
    transition:backdropFade|global={{ duration: 220 }}
  ></div>

  {#if title || stepBadge}
    <div
      class="bp-fs-badge"
      in:hudSlide|global={{ duration: 220 }}
      out:hudSlide|global={{ duration: 160 }}
    >
      {#if title}
        <span class="bp-fs-title">{title}</span>
      {/if}
      {#if title && stepBadge}
        <span class="bp-fs-badge-sep" aria-hidden="true">·</span>
      {/if}
      {#if stepBadge}
        <span class="bp-fs-step">{stepBadge}</span>
      {/if}
    </div>
  {/if}

  <div
    class="bp-fs-toolbar"
    role="toolbar"
    aria-label="Diagram controls"
    in:hudSlide|global={{ duration: 220 }}
    out:hudSlide|global={{ duration: 160 }}
  >
    <button
      type="button"
      class="bp-fs-btn"
      aria-label={labels.zoomOut}
      onclick={handle_zoom_out}
    >
      −
    </button>
    <span class="bp-fs-zoom">{zoomText}</span>
    <button
      type="button"
      class="bp-fs-btn"
      aria-label={labels.zoomIn}
      onclick={handle_zoom_in}
    >
      +
    </button>
    <button type="button" class="bp-fs-btn is-text" onclick={handle_fit}>
      {labels.fit}
    </button>
    <span class="bp-fs-divider" aria-hidden="true"></span>
    <button
      type="button"
      class="bp-fs-btn is-text"
      onclick={copy_standalone_svg}
    >
      {copied ? labels.copied : labels.copySvg}
    </button>
    <button
      bind:this={closeBtn}
      type="button"
      class="bp-fs-btn is-close"
      aria-label={labels.close}
      onclick={onClose}
    >
      <svg
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M18 6 6 18" />
        <path d="m6 6 12 12" />
      </svg>
    </button>
  </div>

  <div
    class={['bp-fs-viewport', { 'is-dragging': dragging }]}
    role="presentation"
    onpointerdown={handle_pointer_down}
    onpointermove={handle_pointer_move}
    onpointerup={handle_pointer_up}
    onpointercancel={handle_pointer_up}
    onwheel={handle_wheel}
    onclick={handle_viewport_click}
  >
    <div
      bind:this={canvasEl}
      class={['bp-fs-canvas', { 'is-iso': scene.iso }]}
      style:width="{fsBox.w}px"
      style:height="{fsBox.h}px"
      style:transform="rotate({activeRotateDeg}deg)"
      transition:expandAndRotate|global={{
        rotateDeg: activeRotateDeg,
        duration: 260,
      }}
    >
      <div
        bind:this={stageHost}
        class={['bp-fs-pan', 'is-live', { 'is-dragging': dragging }]}
        role="presentation"
        style:transform="translate3d({viewport.tx}px, {viewport.ty}px, 0)
        scale({viewport.scale})"
        onpointerover={handle_stage_pointer_over}
        onpointerleave={onClearHover}
        onclick={handle_stage_click}
      >
        {@html svgHtml}
      </div>
    </div>
  </div>
</div>

<style>
  .bp-fs-root {
    --_ink: var(--bp-ink, light-dark(#1e1e1e, #e4e4e4));
    --_paper: var(--bp-paper, light-dark(#ffffff, #181818));
    --_accent: var(--bp-accent, light-dark(#975172, #c88da5));
    --_border: var(
      --bp-border,
      color-mix(in oklab, var(--_ink) 20%, transparent)
    );
    --_muted: var(
      --bp-muted,
      color-mix(in oklab, var(--_ink) 60%, var(--_paper))
    );
    --_grid-minor: color-mix(in oklab, var(--_ink) 5.5%, transparent);
    --_grid-major: color-mix(in oklab, var(--_ink) 11.5%, transparent);
    --_font: var(--bp-font, ui-sans-serif, system-ui, sans-serif);
    --_mono: var(--bp-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
    --_dur: var(--bp-dur, 200ms);
    --_ease: var(--bp-ease, cubic-bezier(0.22, 1, 0.36, 1));
    --_radius: var(--bp-radius, 8px);
    --_radius-inner: max(0px, calc(var(--_radius) - 3px));
    position: fixed;
    inset: 0;
    z-index: 120;
    color: var(--_ink);
    font-family: var(--_font);
  }

  .bp-fs-backdrop {
    position: fixed;
    inset: 0;
    z-index: 0;
    background-color: color-mix(in oklab, var(--_paper) 78%, transparent);
    background-image:
      linear-gradient(to right, var(--_grid-major) 1px, transparent 1px),
      linear-gradient(to bottom, var(--_grid-major) 1px, transparent 1px),
      linear-gradient(to right, var(--_grid-minor) 1px, transparent 1px),
      linear-gradient(to bottom, var(--_grid-minor) 1px, transparent 1px);
    background-size:
      100px 100px,
      100px 100px,
      20px 20px,
      20px 20px;
    background-position: center center;
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
  }

  .bp-fs-badge,
  .bp-fs-toolbar {
    position: fixed;
    top: max(0.875rem, env(safe-area-inset-top));
    z-index: 2;
    display: inline-flex;
    align-items: center;
    border: 1px solid var(--_border);
    border-radius: var(--_radius);
    background: color-mix(in oklab, var(--_paper) 84%, transparent);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    color: var(--_ink);
  }

  .bp-fs-badge {
    left: max(0.875rem, env(safe-area-inset-left));
    max-width: min(50vw, 26rem);
    gap: 0.4rem;
    height: 2.35rem;
    padding: 0 0.75rem;
    font-size: 0.78rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .bp-fs-title {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .bp-fs-badge-sep {
    color: var(--_muted);
  }

  .bp-fs-step {
    color: var(--_accent);
    font-family: var(--_mono);
    font-size: 0.72rem;
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .bp-fs-toolbar {
    right: max(0.875rem, env(safe-area-inset-right));
    gap: 0.2rem;
    padding: 0.25rem;
  }

  .bp-fs-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 1.85rem;
    height: 1.85rem;
    padding: 0 0.45rem;
    border: 1px solid transparent;
    border-radius: var(--_radius-inner);
    background: transparent;
    color: var(--_ink);
    font-family: var(--_mono);
    font-size: 0.78rem;
    cursor: pointer;
    transition:
      border-color 180ms var(--_ease),
      background-color 180ms var(--_ease),
      color 180ms var(--_ease),
      transform 140ms var(--_ease);
  }

  .bp-fs-btn.is-text {
    font-size: 0.72rem;
    padding: 0 0.6rem;
  }

  .bp-fs-btn:is(:hover, :focus-visible) {
    border-color: color-mix(in oklab, var(--_accent) 55%, var(--_border));
    background: color-mix(in oklab, var(--_accent) 10%, transparent);
    color: var(--_accent);
    outline: none;
  }

  .bp-fs-btn:active {
    transform: scale(0.95);
  }

  .bp-fs-zoom {
    min-width: 3.1rem;
    text-align: center;
    color: var(--_muted);
    font-family: var(--_mono);
    font-size: 0.72rem;
    font-variant-numeric: tabular-nums;
  }

  .bp-fs-divider {
    width: 1px;
    height: 1.05rem;
    margin: 0 0.15rem;
    background: var(--_border);
  }

  .bp-fs-viewport {
    position: fixed;
    inset: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    cursor: grab;
    touch-action: none;
    user-select: none;
  }

  .bp-fs-viewport.is-dragging {
    cursor: grabbing;
  }

  .bp-fs-canvas {
    position: relative;
    flex-shrink: 0;
    transform-origin: center center;
    overflow: visible;
    will-change: transform, opacity;
  }

  .bp-fs-pan {
    width: 100%;
    height: 100%;
    transform-origin: 0 0;
    transition: transform 180ms var(--_ease);
    will-change: transform;
  }

  .bp-fs-pan.is-dragging {
    transition: none;
  }

  .bp-fs-canvas :global(.bp-svg) {
    width: 100%;
    height: 100%;
    max-width: none;
    max-height: none;
    overflow: visible;
  }

  .bp-fs-canvas :global(.bp-paper) {
    opacity: 0;
  }

  .bp-fs-root:not(.is-inspectable) :global(.bp-part) {
    cursor: inherit;
  }

  .bp-fs-root:not(.is-inspectable) :global(.bp-part .bp-href) {
    cursor: pointer;
  }

  @media (width < 640px) {
    .bp-fs-badge {
      display: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .bp-fs-btn,
    .bp-fs-pan {
      transition: none;
    }
    .bp-fs-canvas :global(.bp-pulse),
    .bp-fs-canvas :global(.bp-ping),
    .bp-fs-canvas :global(.bp-satellite) {
      animation: none;
    }
  }
</style>
