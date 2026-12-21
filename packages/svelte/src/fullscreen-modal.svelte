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
    InteractionSnapshot,
    StyleVariantConfig,
    Variant,
    ViewportState,
  } from '@ekesti/blueprint-core'
  import { cubicOut } from 'svelte/easing'
  import { fade } from 'svelte/transition'

  import {
    INITIAL_VIEWPORT,
    findBlueprintTarget,
    findClickablePartId,
    formatZoomPercent,
    isInsideLink,
    rotateDragDelta,
    syncStageViewport,
    syncSvgClasses,
  } from './dom.ts'
  import {
    lockDocumentScroll,
    portalToBody,
    prefersReducedMotion,
    trapFocusInDialog,
  } from './focus-trap.ts'
  import type { ResolvedBlueprintLabels } from './types.ts'

  interface Props {
    readonly scene: BlueprintScene
    readonly svgHtml: string
    readonly title: string
    readonly variant?: Variant | StyleVariantConfig
    readonly snapshot: InteractionSnapshot
    readonly interactive: boolean
    readonly labels: ResolvedBlueprintLabels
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
    snapshot,
    interactive,
    labels,
    onClose,
    onHoverPart,
    onHoverWire,
    onClearHover,
    onTogglePin,
  }: Props = $props()

  let dialogEl = $state<HTMLDivElement | undefined>()
  let closeBtn = $state<HTMLButtonElement | undefined>()
  let stageHost = $state<HTMLDivElement | undefined>()
  let vpW = $state(1024)
  let vpH = $state(768)
  let viewport = $state<ViewportState>(INITIAL_VIEWPORT)
  let dragging = $state(false)
  let copied = $state(false)

  let dragLastX = 0
  let dragLastY = 0
  let dragMoved = false
  let copyTimer: ReturnType<typeof setTimeout> | undefined

  const isPortrait = $derived(vpH > vpW)
  const rotateDeg = $derived(isPortrait ? 90 : 0)
  const zoomText = $derived(formatZoomPercent(viewport.scale))

  const fsBox = $derived.by(() => {
    const padLong = isPortrait ? 64 : 112
    const padShort = isPortrait ? 40 : 128
    const maxW = Math.max(240, (isPortrait ? vpH : vpW) - padLong)
    const maxH = Math.max(180, (isPortrait ? vpW : vpH) - padShort)
    const scale = Math.min(maxW / scene.width, maxH / scene.height)
    return {
      w: Math.round(scene.width * scale),
      h: Math.round(scene.height * scale),
    }
  })

  function readWindowViewport(): void {
    const host = globalThis as unknown as {
      innerWidth?: number
      innerHeight?: number
    }
    vpW = host.innerWidth ?? 1024
    vpH = host.innerHeight ?? 768
  }

  function bindWindowResize(): () => void {
    const host = globalThis as unknown as {
      addEventListener?: (t: string, fn: () => void) => void
      removeEventListener?: (t: string, fn: () => void) => void
    }
    host.addEventListener?.('resize', readWindowViewport)
    host.addEventListener?.('orientationchange', readWindowViewport)
    return () => {
      host.removeEventListener?.('resize', readWindowViewport)
      host.removeEventListener?.('orientationchange', readWindowViewport)
    }
  }

  function handleWindowKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    } else if (event.key === 'Tab') {
      trapFocusInDialog(event, dialogEl)
    }
  }

  function stageCenter(): readonly [number, number] {
    return [scene.width / 2, scene.height / 2]
  }

  function handleZoomIn(): void {
    viewport = zoomIn(viewport, undefined, stageCenter())
  }

  function handleZoomOut(): void {
    viewport = zoomOut(viewport, undefined, stageCenter())
  }

  function handleFit(): void {
    viewport = resetViewport(viewport)
  }

  function toSvgScaleFactor(): number {
    if (fsBox.w <= 0) return 1
    return scene.width / fsBox.w
  }

  function handlePointerDown(event: PointerEvent): void {
    if (event.button !== 0 || isInsideLink(event.target)) return
    dragging = true
    dragMoved = false
    dragLastX = event.clientX
    dragLastY = event.clientY
    const target = event.currentTarget as HTMLElement | null
    target?.setPointerCapture(event.pointerId)
  }

  function handlePointerMove(event: PointerEvent): void {
    if (!dragging) return
    const rawDx = event.clientX - dragLastX
    const rawDy = event.clientY - dragLastY
    if (Math.abs(rawDx) > 2 || Math.abs(rawDy) > 2) {
      dragMoved = true
    }
    dragLastX = event.clientX
    dragLastY = event.clientY
    const [rdx, rdy] = rotateDragDelta(rawDx, rawDy, rotateDeg)
    const k = toSvgScaleFactor()
    viewport = panBy(viewport, rdx * k, rdy * k)
  }

  function handlePointerUp(event: PointerEvent): void {
    if (!dragging) return
    dragging = false
    const target = event.currentTarget as HTMLElement | null
    if (target?.hasPointerCapture(event.pointerId)) {
      target.releasePointerCapture(event.pointerId)
    }
  }

  function handleWheel(event: WheelEvent): void {
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15
    const [cx, cy] = stageCenter()
    viewport = zoomAt(viewport, viewport.scale * factor, cx, cy)
  }

  function handleStagePointerOver(event: PointerEvent): void {
    if (!interactive || dragging) return
    const found = findBlueprintTarget(event.target)
    if (!found) {
      onClearHover()
      return
    }
    if (found.kind === 'part') onHoverPart(found.id)
    else onHoverWire(found.id)
  }

  function handleStageClick(event: MouseEvent): void {
    if (!interactive || dragMoved) return
    const partId = findClickablePartId(event.target)
    if (partId !== undefined) onTogglePin(partId)
  }

  function copyStandaloneSvg(): void {
    const standalone = renderSvg(scene, {
      inlineStyles: true,
      variant,
      activeState: snapshot,
    })
    void writeClipboard(standalone)
  }

  async function writeClipboard(text: string): Promise<void> {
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

  function fullscreenStageTransition(_node: HTMLElement, deg: number) {
    if (prefersReducedMotion()) return { duration: 0 }
    const startScale = deg === 0 ? 0.88 : 0.65
    return {
      duration: 280,
      easing: cubicOut,
      css: (t: number) =>
        `opacity: ${t}; transform: translate(-50%, -50%) rotate(${t * deg}deg) scale(${startScale + (1 - startScale) * t});`,
    }
  }

  function scrimFadeTransition(node: HTMLElement) {
    if (prefersReducedMotion()) return { duration: 0 }
    return fade(node, { duration: 200, easing: cubicOut })
  }

  $effect(() => {
    const unlockScroll = lockDocumentScroll()
    const unbind = bindWindowResize()
    readWindowViewport()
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
    syncStageViewport(svg, viewport)
  })
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div
  bind:this={dialogEl}
  class="bp-fs-root"
  {@attach portalToBody}
  role="dialog"
  aria-modal="true"
  aria-label={title || labels.dialog}
  tabindex="-1"
>
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
  <div
    class="bp-fs-backdrop"
    aria-hidden="true"
    transition:scrimFadeTransition
    onclick={onClose}
  ></div>

  <div class="bp-fs-toolbar" role="toolbar" aria-label="Diagram controls">
    <button
      type="button"
      class="bp-fs-btn"
      aria-label={labels.zoomOut}
      onclick={handleZoomOut}
    >
      −
    </button>
    <span class="bp-fs-zoom">{zoomText}</span>
    <button
      type="button"
      class="bp-fs-btn"
      aria-label={labels.zoomIn}
      onclick={handleZoomIn}
    >
      +
    </button>
    <button type="button" class="bp-fs-btn is-text" onclick={handleFit}>
      {labels.fit}
    </button>
    <span class="bp-fs-divider" aria-hidden="true"></span>
    <button
      type="button"
      class="bp-fs-btn is-text"
      onclick={copyStandaloneSvg}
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
        width="16"
        height="16"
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
    bind:this={stageHost}
    class={[
      'bp-fs-stage',
      'is-live',
      { 'is-iso': scene.iso, 'is-dragging': dragging },
    ]}
    role="presentation"
    style:width="{fsBox.w}px"
    style:height="{fsBox.h}px"
    style:transform="translate(-50%, -50%) rotate({rotateDeg}deg)"
    transition:fullscreenStageTransition={rotateDeg}
    onpointerdown={handlePointerDown}
    onpointermove={handlePointerMove}
    onpointerup={handlePointerUp}
    onpointercancel={handlePointerUp}
    onpointerover={handleStagePointerOver}
    onpointerleave={onClearHover}
    onwheel={handleWheel}
    onclick={handleStageClick}
  >
    {@html svgHtml}
  </div>
</div>

<style>
  .bp-fs-root {
    --_ink: var(--bp-ink, light-dark(#1e1e1e, #e4e4e4));
    --_paper: var(--bp-paper, light-dark(#ffffff, #181818));
    --_accent: var(--bp-accent, light-dark(#2563eb, #60a5fa));
    --_border: var(
      --bp-border,
      color-mix(in oklab, var(--_ink) 22%, transparent)
    );
    --_overlay: var(--bp-overlay, #0f1115);
    --_overlay-fg: var(--bp-overlay-fg, #f4f4f5);
    --_mono: var(--bp-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
    --_dur: var(--bp-dur, 180ms);
    --_ease: var(--bp-ease, cubic-bezier(0.2, 0.9, 0.3, 1));
    position: fixed;
    inset: 0;
    z-index: 120;
    color: var(--_ink);
  }

  .bp-fs-backdrop {
    position: fixed;
    inset: 0;
    z-index: 0;
    background: color-mix(in oklab, var(--_overlay) 86%, transparent);
    backdrop-filter: blur(8px);
  }

  .bp-fs-toolbar {
    position: fixed;
    top: max(0.875rem, env(safe-area-inset-top));
    right: max(0.875rem, env(safe-area-inset-right));
    z-index: 2;
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.25rem 0.35rem;
    border: 1px solid
      color-mix(in oklab, var(--_overlay-fg) 22%, transparent);
    border-radius: 8px;
    background: color-mix(in oklab, var(--_overlay) 88%, transparent);
    backdrop-filter: blur(10px);
    color: var(--_overlay-fg);
    box-shadow: 0 8px 28px rgb(0 0 0 / 0.38);
  }

  .bp-fs-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 1.85rem;
    height: 1.85rem;
    padding: 0 0.4rem;
    border: 1px solid transparent;
    border-radius: 5px;
    background: transparent;
    color: var(--_overlay-fg);
    font-family: var(--_mono);
    font-size: 0.78rem;
    cursor: pointer;
    transition:
      border-color var(--_dur) var(--_ease),
      background-color var(--_dur) var(--_ease);
  }

  .bp-fs-btn.is-text {
    font-size: 0.72rem;
    padding: 0 0.55rem;
  }

  .bp-fs-btn:is(:hover, :focus-visible) {
    border-color: var(--_accent);
    background: color-mix(in oklab, var(--_overlay-fg) 10%, transparent);
    outline: none;
  }

  .bp-fs-zoom {
    min-width: 3.1rem;
    text-align: center;
    font-family: var(--_mono);
    font-size: 0.72rem;
    font-variant-numeric: tabular-nums;
    opacity: 0.85;
  }

  .bp-fs-divider {
    width: 1px;
    height: 1.1rem;
    margin: 0 0.15rem;
    background: color-mix(in oklab, var(--_overlay-fg) 22%, transparent);
  }

  .bp-fs-stage {
    position: fixed;
    top: 50%;
    left: 50%;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0.75rem 1rem;
    border: 1px solid color-mix(in oklab, var(--_ink) 14%, transparent);
    border-radius: 10px;
    background: var(--_paper);
    box-shadow: 0 24px 72px rgb(0 0 0 / 0.52);
    transform-origin: center center;
    box-sizing: border-box;
    overflow: hidden;
    cursor: grab;
    touch-action: none;
    user-select: none;
    will-change: transform, opacity;
  }

  .bp-fs-stage.is-dragging {
    cursor: grabbing;
  }

  .bp-fs-stage :global(.bp-svg) {
    width: 100%;
    height: 100%;
    max-width: none;
    max-height: none;
    overflow: visible;
  }

  @media (prefers-reduced-motion: reduce) {
    .bp-fs-btn {
      transition: none;
    }
    .bp-fs-stage :global(.bp-pulse),
    .bp-fs-stage :global(.bp-ping),
    .bp-fs-stage :global(.bp-satellite) {
      animation: none;
    }
  }
</style>
