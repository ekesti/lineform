<script lang="ts">
  import { render } from 'lineform'
  import type {
    AssetResolver,
    Color,
    InteractionSnapshot,
    Scene,
    Theme,
    Variant,
    VariantConfig,
  } from 'lineform'
  import {
    pan,
    resetViewport,
    zoom,
    zoomIn,
    zoomOut,
  } from 'lineform/interact'
  import type { ViewportState } from 'lineform/interact'

  import {
    INITIAL_VIEWPORT,
    findLineformTarget,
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
    readViewportMetrics,
    wheelZoomFactor,
  } from './motion'
  import type { MorphRect, ViewportMetrics } from './motion'
  import type { ResolvedLineformLabels } from './types'

  interface _Props {
    readonly scene: Scene
    readonly svgHtml: string
    readonly title: string
    readonly variant?: Variant | VariantConfig
    readonly theme?: string
    readonly accent?: Color
    readonly themes?: Readonly<Record<string, Theme>>
    readonly icons?: AssetResolver
    readonly art?: AssetResolver
    readonly themeStyle?: string
    readonly snapshot: InteractionSnapshot
    readonly interactive: boolean
    readonly inspectable?: boolean
    readonly labels: ResolvedLineformLabels
    readonly rotateDeg?: number
    readonly initialWidth?: number
    readonly initialHeight?: number
    readonly originRect?: MorphRect
    readonly getOriginRect?: () => MorphRect | undefined
    readonly onClose: () => void
    readonly onOutroEnd?: () => void
    readonly onHoverPart: (partId: string | undefined) => void
    readonly onHoverWire: (wireId: string | undefined) => void
    readonly onClearHover: () => void
    readonly onTogglePin: (partId: string) => void
  }

  const HEADER_H = 44
  const MAX_FIT_SCALE = 1.65

  let {
    scene,
    svgHtml,
    title,
    variant,
    theme,
    accent,
    themes,
    icons,
    art,
    themeStyle,
    snapshot,
    interactive,
    inspectable = false,
    labels,
    rotateDeg: initialRotateDeg = 0,
    initialWidth = 1024,
    initialHeight = 768,
    originRect,
    getOriginRect,
    onClose,
    onOutroEnd,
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

  function card_padding(width: number, height: number) {
    if (width < 640) return { padX: 16, padY: 16, stagePad: 16 }
    return {
      padX: Math.max(48, Math.round(width * 0.08)),
      padY: Math.max(40, Math.round(height * 0.08)),
      stagePad: 36,
    }
  }

  function compute_card_box(
    width: number,
    height: number,
    portrait: boolean,
    sceneW: number,
    sceneH: number,
  ) {
    const { padX, padY, stagePad } = card_padding(width, height)
    const maxCardW = Math.max(280, Math.min(width - padX * 2, 1180))
    const maxCardH = Math.max(240, Math.min(height - padY * 2, 780))
    const maxStageW = Math.max(220, maxCardW - stagePad * 2)
    const maxStageH = Math.max(160, maxCardH - HEADER_H - stagePad * 2)
    const [fitW, fitH] = portrait
      ? [maxStageH, maxStageW]
      : [maxStageW, maxStageH]
    const scale = Math.min(MAX_FIT_SCALE, fitW / sceneW, fitH / sceneH)
    const diagramW = Math.round(sceneW * scale)
    const diagramH = Math.round(sceneH * scale)
    const [visualW, visualH] = portrait
      ? [diagramH, diagramW]
      : [diagramW, diagramH]
    return {
      cardW: Math.max(
        Math.min(maxCardW, 640),
        Math.min(maxCardW, visualW + stagePad * 2),
      ),
      cardH: Math.max(
        Math.min(maxCardH, 380),
        Math.min(maxCardH, visualH + stagePad * 2 + HEADER_H),
      ),
      diagramW,
      diagramH,
    }
  }

  const cardBox = $derived(
    compute_card_box(vpW, vpH, isPortrait, scene.width, scene.height),
  )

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

  function request_close(): void {
    viewport = resetViewport(viewport)
    onClose()
  }

  function handle_window_keydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault()
      request_close()
    } else if (event.key === 'Tab') {
      trapFocusInDialog(event, dialogEl)
    }
  }

  function stage_center(): readonly [number, number] {
    return [cardBox.diagramW / 2, cardBox.diagramH / 2]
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
    viewport = pan(viewport, rdx, rdy)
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
    return [cardBox.diagramW / 2 + ux, cardBox.diagramH / 2 + uy]
  }

  function handle_wheel(event: WheelEvent): void {
    event.preventDefault()
    const deltaY = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY
    const factor = wheelZoomFactor(deltaY, event.ctrlKey)
    if (factor === 1) return
    const [ax, ay] = pointer_anchor(event)
    viewport = zoom(viewport, viewport.scale * factor, ax, ay)
  }

  function handle_stage_pointer_over(event: PointerEvent): void {
    if (!interactive || dragging) return
    const found = findLineformTarget(event.target)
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
    if (event.target === event.currentTarget) {
      request_close()
    }
  }

  function copy_standalone_svg(): void {
    const standalone = render(scene, {
      inline: true,
      variant,
      theme,
      accent,
      themes,
      icons,
      art,
      state: snapshot,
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
    ;(closeBtn ?? dialogEl)?.focus({ preventScroll: true })
    return () => {
      unlockScroll()
      unbind()
      if (copyTimer) clearTimeout(copyTimer)
    }
  })

  $effect(() => {
    const svg = stageHost?.querySelector<SVGSVGElement>('svg.lf-svg')
    syncSvgClasses(svg, snapshot)
  })
</script>

<svelte:window onkeydown={handle_window_keydown} />

<div
  bind:this={dialogEl}
  class={['lf-fs-root', { 'is-inspectable': interactive && inspectable }]}
  style={themeStyle}
  {@attach portalToBody}
  role="dialog"
  aria-modal="true"
  aria-label={title || labels.dialog}
  tabindex="-1"
>
  <div
    class="lf-fs-backdrop"
    aria-hidden="true"
    transition:backdropFade|global={{ duration: 220 }}
  ></div>

  <div
    class="lf-fs-viewport"
    role="presentation"
    onclick={handle_viewport_click}
  >
    <div
      class="lf-fs-card"
      style:width="{cardBox.cardW}px"
      style:height="{cardBox.cardH}px"
      transition:expandAndRotate|global={{
        originRect,
        getOriginRect,
        diagramWidth: cardBox.diagramW,
        diagramHeight: cardBox.diagramH,
        headerHeight: HEADER_H,
        duration: 300,
      }}
      onoutroend={onOutroEnd}
    >
      <div
        class="lf-fs-card-chrome"
        aria-hidden="true"
        transition:backdropFade|global={{ duration: 200 }}
      ></div>

      <div class="lf-fs-card-inner">
        <div
          class="lf-fs-header"
          transition:backdropFade|global={{ duration: 180 }}
        >
          <div class="lf-fs-badge">
            {#if title}
              <span class="lf-fs-title">{title}</span>
            {/if}
            {#if title && stepBadge}
              <span class="lf-fs-badge-sep" aria-hidden="true">·</span>
            {/if}
            {#if stepBadge}
              <span class="lf-fs-step">{stepBadge}</span>
            {/if}
          </div>

          <div
            class="lf-fs-toolbar"
            role="toolbar"
            aria-label="Diagram controls"
          >
            <button
              type="button"
              class="lf-fs-btn"
              aria-label={labels.zoomOut}
              onclick={handle_zoom_out}
            >
              −
            </button>
            <span class="lf-fs-zoom">{zoomText}</span>
            <button
              type="button"
              class="lf-fs-btn"
              aria-label={labels.zoomIn}
              onclick={handle_zoom_in}
            >
              +
            </button>
            <button
              type="button"
              class="lf-fs-btn is-text"
              onclick={handle_fit}
            >
              {labels.fit}
            </button>
            <span class="lf-fs-divider" aria-hidden="true"></span>
            <button
              type="button"
              class="lf-fs-btn is-text"
              onclick={copy_standalone_svg}
            >
              {copied ? labels.copied : labels.copySvg}
            </button>
            <button
              bind:this={closeBtn}
              type="button"
              class="lf-fs-btn is-close"
              aria-label={labels.close}
              onclick={request_close}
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
        </div>

        <div
          class={['lf-fs-stage-area', { 'is-dragging': dragging }]}
          role="presentation"
          onpointerdown={handle_pointer_down}
          onpointermove={handle_pointer_move}
          onpointerup={handle_pointer_up}
          onpointercancel={handle_pointer_up}
          onwheel={handle_wheel}
        >
          <div
            class="lf-fs-stage-grid"
            aria-hidden="true"
            transition:backdropFade|global={{ duration: 180 }}
          ></div>

          <div
            bind:this={canvasEl}
            class={['lf-fs-canvas', { 'is-iso': scene.iso }]}
            style:width="{cardBox.diagramW}px"
            style:height="{cardBox.diagramH}px"
            style:transform="rotate({activeRotateDeg}deg)"
          >
            <div
              bind:this={stageHost}
              class={['lf-fs-pan', 'is-live', { 'is-dragging': dragging }]}
              role="presentation"
              style:transform="translate3d({viewport.tx}px, {viewport.ty}px,
              0) scale({viewport.scale})"
              onpointerover={handle_stage_pointer_over}
              onpointerleave={onClearHover}
              onclick={handle_stage_click}
            >
              {@html svgHtml}
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</div>

<style>
  .lf-fs-root {
    --_ink: var(--lf-ink, light-dark(#1e1e1e, #e4e4e4));
    --_paper: var(--lf-paper, light-dark(#ffffff, #181818));
    --_surface: var(
      --lf-surface,
      color-mix(in oklab, var(--_ink) 3.5%, var(--_paper))
    );
    --_scrim: var(
      --lf-scrim,
      light-dark(rgb(18 17 15 / 0.42), rgb(0 0 0 / 0.6))
    );
    --_shadow: var(
      --lf-shadow,
      0 18px 42px -18px rgb(0 0 0 / 0.42),
      0 2px 8px -2px rgb(0 0 0 / 0.18)
    );
    --_accent: var(--lf-accent, light-dark(#975172, #c88da5));
    --_border: var(
      --lf-border,
      color-mix(in oklab, var(--_ink) 18%, transparent)
    );
    --_muted: var(
      --lf-muted,
      color-mix(in oklab, var(--_ink) 60%, var(--_paper))
    );
    --_grid-minor: color-mix(in oklab, var(--_ink) 4.5%, transparent);
    --_grid-major: color-mix(in oklab, var(--_ink) 9.5%, transparent);
    --_font: var(--lf-font, ui-sans-serif, system-ui, sans-serif);
    --_mono: var(--lf-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
    --_dur: var(--lf-dur, 200ms);
    --_ease: var(--lf-ease, cubic-bezier(0.22, 1, 0.36, 1));
    --_radius: var(--lf-radius, 10px);
    --_radius-inner: max(0px, calc(var(--_radius) - 4px));
    position: fixed;
    inset: 0;
    z-index: 120;
    color: var(--_ink);
    font-family: var(--_font);
  }

  .lf-fs-backdrop {
    position: fixed;
    inset: 0;
    z-index: 0;
    background: var(--_scrim);
    will-change: opacity;
  }

  .lf-fs-viewport {
    position: fixed;
    inset: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: clamp(0.75rem, 2.5vw, 1.75rem);
    overscroll-behavior: contain;
  }

  .lf-fs-card {
    position: relative;
    max-width: 100%;
    max-height: 100%;
    border-radius: var(--_radius);
    transform-origin: center center;
    will-change: transform;
  }

  .lf-fs-card-chrome {
    position: absolute;
    inset: 0;
    z-index: 0;
    border: 1px solid var(--_border);
    border-radius: inherit;
    background: var(--_paper);
    box-shadow: var(--_shadow);
    pointer-events: none;
    will-change: opacity;
  }

  .lf-fs-card-inner {
    position: absolute;
    inset: 1px;
    z-index: 1;
    display: flex;
    flex-direction: column;
    border-radius: max(0px, calc(var(--_radius) - 1px));
    overflow: hidden;
  }

  .lf-fs-header {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    height: 2.75rem;
    padding: 0 0.45rem 0 0.875rem;
    border-bottom: 1px solid var(--_border);
    background: var(--_surface);
  }

  .lf-fs-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
    font-size: 0.8rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .lf-fs-title {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .lf-fs-badge-sep {
    color: var(--_muted);
    flex: none;
  }

  .lf-fs-step {
    color: var(--_accent);
    font-family: var(--_mono);
    font-size: 0.72rem;
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .lf-fs-toolbar {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
  }

  .lf-fs-btn {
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

  .lf-fs-btn.is-text {
    font-size: 0.72rem;
    padding: 0 0.55rem;
  }

  .lf-fs-btn:is(:hover, :focus-visible) {
    border-color: color-mix(in oklab, var(--_accent) 55%, var(--_border));
    background: color-mix(in oklab, var(--_accent) 10%, transparent);
    color: var(--_accent);
    outline: none;
  }

  .lf-fs-btn:active {
    transform: scale(0.95);
  }

  .lf-fs-zoom {
    min-width: 3rem;
    text-align: center;
    color: var(--_muted);
    font-family: var(--_mono);
    font-size: 0.72rem;
    font-variant-numeric: tabular-nums;
  }

  .lf-fs-divider {
    width: 1px;
    height: 1rem;
    margin: 0 0.15rem;
    background: var(--_border);
  }

  .lf-fs-stage-area {
    position: relative;
    flex: 1 1 0;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    cursor: grab;
    touch-action: none;
    user-select: none;
  }

  .lf-fs-stage-grid {
    position: absolute;
    inset: 1px;
    z-index: 0;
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
    -webkit-mask-image:
      linear-gradient(
        to right,
        transparent 0,
        transparent 2px,
        #000 24px,
        #000 calc(100% - 24px),
        transparent calc(100% - 2px),
        transparent 100%
      ),
      linear-gradient(
        to bottom,
        transparent 0,
        transparent 2px,
        #000 20px,
        #000 calc(100% - 20px),
        transparent calc(100% - 2px),
        transparent 100%
      );
    -webkit-mask-composite: source-in;
    mask-image:
      linear-gradient(
        to right,
        transparent 0,
        transparent 2px,
        #000 24px,
        #000 calc(100% - 24px),
        transparent calc(100% - 2px),
        transparent 100%
      ),
      linear-gradient(
        to bottom,
        transparent 0,
        transparent 2px,
        #000 20px,
        #000 calc(100% - 20px),
        transparent calc(100% - 2px),
        transparent 100%
      );
    mask-composite: intersect;
    pointer-events: none;
  }

  .lf-fs-stage-area.is-dragging {
    cursor: grabbing;
  }

  .lf-fs-canvas {
    position: relative;
    z-index: 1;
    flex-shrink: 0;
    transform-origin: center center;
    overflow: visible;
  }

  .lf-fs-pan {
    width: 100%;
    height: 100%;
    transform-origin: 0 0;
    transition: transform 180ms var(--_ease);
    will-change: transform;
  }

  .lf-fs-pan.is-dragging {
    transition: none;
  }

  .lf-fs-canvas :global(.lf-svg) {
    width: 100%;
    height: 100%;
    max-width: none;
    max-height: none;
    overflow: visible;
  }

  .lf-fs-canvas :global(.lf-paper) {
    opacity: 0;
  }

  .lf-fs-root:not(.is-inspectable) :global(.lf-part) {
    cursor: inherit;
  }

  .lf-fs-root:not(.is-inspectable) :global(.lf-part .lf-href) {
    cursor: pointer;
  }

  @media (width < 640px) {
    .lf-fs-header {
      padding: 0 0.35rem 0 0.65rem;
    }
    .lf-fs-zoom {
      display: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .lf-fs-btn,
    .lf-fs-pan {
      transition: none;
    }
    .lf-fs-canvas :global(.lf-pulse),
    .lf-fs-canvas :global(.lf-ping),
    .lf-fs-canvas :global(.lf-satellite) {
      animation: none;
    }
  }
</style>
