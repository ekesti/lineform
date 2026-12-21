import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  createInteractionState,
  getInspectorInfo,
  getInteractionSnapshot,
  goToStep,
} from '@ekesti/blueprint-core'
import { render } from 'svelte/server'

import { resolveBlueprintInput, resolveLabels } from '#src'
import ControlsBar from '#src/controls-bar.svelte'
import type { BlueprintTarget } from '#src/dom'
import FullscreenModal from '#src/fullscreen-modal.svelte'
import { createHoverScheduler } from '#src/hover'
import type { TimerHandle } from '#src/hover'
import InspectorBar from '#src/inspector-bar.svelte'
import {
  backdropFade,
  captionSwap,
  expandAndRotate,
  hudSlide,
  motionDuration,
  readViewportMetrics,
  slideFade,
  wheelZoomFactor,
} from '#src/motion'
import { computeScrollFade, scrollFade } from '#src/scroll-fade'
import type { ScrollFadeElement } from '#src/scroll-fade'

interface _FakeClockTask {
  readonly id: number
  readonly due: number
  readonly fn: () => void
  cancelled: boolean
}

function create_fake_clock() {
  let now = 0
  let nextId = 1
  const tasks: _FakeClockTask[] = []

  function schedule(fn: () => void, ms: number): TimerHandle {
    const id = nextId
    nextId += 1
    tasks.push({ id, due: now + ms, fn, cancelled: false })
    return id as unknown as TimerHandle
  }

  function clear(handle: TimerHandle): void {
    const id = handle as unknown as number
    const found = tasks.find((task) => task.id === id)
    if (found) found.cancelled = true
  }

  function next_ready_task(targetTime: number): _FakeClockTask | undefined {
    return tasks
      .filter((task) => !task.cancelled && task.due <= targetTime)
      .toSorted((a, b) => a.due - b.due)[0]
  }

  function advance(ms: number): void {
    const targetTime = now + ms
    let task = next_ready_task(targetTime)
    while (task) {
      task.cancelled = true
      now = task.due
      task.fn()
      task = next_ready_task(targetTime)
    }
    now = targetTime
  }

  return { schedule, clear, advance }
}

function with_match_media(reduced: boolean, run: () => void): void {
  const host = globalThis as unknown as {
    matchMedia?: (query: string) => { matches: boolean }
  }
  const prev = host.matchMedia
  host.matchMedia = () => ({ matches: reduced })
  try {
    run()
  } finally {
    host.matchMedia = prev
  }
}

function with_window_size(
  width: number,
  height: number,
  run: () => void,
): void {
  const host = globalThis as unknown as {
    innerWidth?: number
    innerHeight?: number
  }
  const prevW = host.innerWidth
  const prevH = host.innerHeight
  host.innerWidth = width
  host.innerHeight = height
  try {
    run()
  } finally {
    host.innerWidth = prevW
    host.innerHeight = prevH
  }
}

describe('createHoverScheduler', () => {
  test('enter debounce ignores quick mouse sweeps across a diagram', () => {
    const clock = create_fake_clock()
    const seen: (BlueprintTarget | undefined)[] = []
    const scheduler = createHoverScheduler({
      enterMs: 45,
      switchMs: 30,
      leaveMs: 110,
      schedule: clock.schedule,
      clear: clock.clear,
      onChange: (target) => seen.push(target),
    })

    scheduler.hover({ kind: 'part', id: 'api' })
    clock.advance(20)
    scheduler.leave()
    clock.advance(200)

    expect(seen).toEqual([])
    expect(scheduler.current()).toBeUndefined()
  })

  test('enter debounce commits after enterMs without resetting on child elements', () => {
    const clock = create_fake_clock()
    const seen: (BlueprintTarget | undefined)[] = []
    const scheduler = createHoverScheduler({
      enterMs: 45,
      switchMs: 30,
      leaveMs: 110,
      schedule: clock.schedule,
      clear: clock.clear,
      onChange: (target) => seen.push(target),
    })

    scheduler.hover({ kind: 'part', id: 'api' })
    clock.advance(25)
    // Pointer crosses child text inside same part — must not restart 45ms timer
    scheduler.hover({ kind: 'part', id: 'api' })
    clock.advance(20)

    expect(seen).toEqual([{ kind: 'part', id: 'api' }])
    expect(scheduler.current()).toEqual({ kind: 'part', id: 'api' })
  })

  test('exit grace prevents flicker across small gaps and smooths target switches', () => {
    const clock = create_fake_clock()
    const seen: (BlueprintTarget | undefined)[] = []
    const scheduler = createHoverScheduler({
      enterMs: 45,
      switchMs: 30,
      leaveMs: 110,
      schedule: clock.schedule,
      clear: clock.clear,
      onChange: (target) => seen.push(target),
    })

    scheduler.hover({ kind: 'part', id: 'api' })
    clock.advance(45)
    expect(seen).toEqual([{ kind: 'part', id: 'api' }])

    // Leave into a small gap, then re-enter same part within 110ms
    scheduler.leave()
    clock.advance(60)
    scheduler.hover({ kind: 'part', id: 'api' })
    clock.advance(100)
    expect(seen).toEqual([{ kind: 'part', id: 'api' }])

    // Leave into gap, then enter neighbor wire within 110ms -> smooth 30ms switch, never idle
    scheduler.leave()
    clock.advance(50)
    scheduler.hover({ kind: 'wire', id: 'w0' })
    clock.advance(29)
    expect(seen).toEqual([{ kind: 'part', id: 'api' }])
    clock.advance(1)
    expect(seen).toEqual([
      { kind: 'part', id: 'api' },
      { kind: 'wire', id: 'w0' },
    ])

    // Full exit after 110ms grace clears hover
    scheduler.leave()
    clock.advance(109)
    expect(seen).toHaveLength(2)
    clock.advance(1)
    expect(seen).toEqual([
      { kind: 'part', id: 'api' },
      { kind: 'wire', id: 'w0' },
      undefined,
    ])
  })

  test('cancel and flush abort pending hover timers immediately for snappy click/pin', () => {
    const clock = create_fake_clock()
    const seen: (BlueprintTarget | undefined)[] = []
    const scheduler = createHoverScheduler({
      enterMs: 45,
      switchMs: 30,
      leaveMs: 110,
      schedule: clock.schedule,
      clear: clock.clear,
      onChange: (target) => seen.push(target),
    })

    scheduler.hover({ kind: 'part', id: 'api' })
    clock.advance(15)
    scheduler.cancel()
    clock.advance(100)
    expect(seen).toEqual([])

    scheduler.flush({ kind: 'part', id: 'db' })
    expect(seen).toEqual([{ kind: 'part', id: 'db' }])
    expect(scheduler.current()).toEqual({ kind: 'part', id: 'db' })

    scheduler.leave()
    scheduler.cancel()
    clock.advance(200)
    expect(seen).toEqual([{ kind: 'part', id: 'db' }])
  })
})

describe('shared motion helpers & expandAndRotate transition', () => {
  test('expandAndRotate interpolates opacity, scale, and rotate simultaneously for 0deg and 90deg', () => {
    const dummy = {} as Element

    function assert_expand_frames(
      rotateDeg: number,
      expected: readonly [string, string, string],
    ): void {
      const cfg = expandAndRotate(dummy, { rotateDeg, duration: 260 })
      expect(cfg.duration).toBe(260)
      expect(cfg.css).toBeDefined()
      const { css } = cfg
      expect(css!(0, 1)).toBe(expected[0])
      expect(css!(0.5, 0.5)).toBe(expected[1])
      expect(css!(1, 0)).toBe(expected[2])
    }

    with_match_media(false, () => {
      assert_expand_frames(0, [
        'opacity: 0; transform: scale(0.9) rotate(0deg);',
        'opacity: 0.5; transform: scale(0.95) rotate(0deg);',
        'opacity: 1; transform: scale(1) rotate(0deg);',
      ])
      assert_expand_frames(90, [
        'opacity: 0; transform: scale(0.9) rotate(0deg);',
        'opacity: 0.5; transform: scale(0.95) rotate(45deg);',
        'opacity: 1; transform: scale(1) rotate(90deg);',
      ])
    })
  })

  test('motion helpers respect prefers-reduced-motion with 0ms duration', () => {
    const dummy = {} as Element

    with_match_media(true, () => {
      expect(motionDuration(240)).toBe(0)
      expect(expandAndRotate(dummy, { rotateDeg: 90 }).duration).toBe(0)
      expect(slideFade(dummy).duration).toBe(0)
      expect(captionSwap(dummy).duration).toBe(0)
      expect(backdropFade(dummy).duration).toBe(0)
      expect(hudSlide(dummy).duration).toBe(0)
    })

    with_match_media(false, () => {
      expect(motionDuration(240)).toBe(240)
      const swap = captionSwap(dummy, { duration: 200, y: 4 })
      expect(swap.duration).toBe(200)
      expect(swap.css?.(0.5, 0.5)).toBe(
        'opacity: 0.5; transform: translateY(2px);',
      )
    })
  })

  test('hudSlide interpolates opacity, vertical slide, and scale cleanly for enter and exit', () => {
    const dummy = {} as Element

    with_match_media(false, () => {
      const enter = hudSlide(dummy)
      expect(enter.duration).toBe(220)
      expect(enter.css?.(0, 1)).toBe(
        'opacity: 0; transform: translateY(-8px) scale(0.97);',
      )
      expect(enter.css?.(0.5, 0.5)).toBe(
        'opacity: 0.5; transform: translateY(-4px) scale(0.985);',
      )
      expect(enter.css?.(1, 0)).toBe(
        'opacity: 1; transform: translateY(0px) scale(1);',
      )

      const exit = hudSlide(dummy, { duration: 160 })
      expect(exit.duration).toBe(160)
      expect(exit.css?.(0, 1)).toBe(
        'opacity: 0; transform: translateY(-8px) scale(0.97);',
      )
    })

    with_match_media(true, () => {
      expect(hudSlide(dummy, { duration: 220 }).duration).toBe(0)
      expect(hudSlide(dummy, { duration: 160 }).duration).toBe(0)
    })
  })

  test('wheelZoomFactor smoothly zooms in on scroll up, out on scroll down, and clamps huge deltas', () => {
    expect(wheelZoomFactor(0)).toBe(1)
    expect(wheelZoomFactor(Number.NaN)).toBe(1)

    // Scroll up zooms in (> 1); scroll down zooms out (< 1)
    const upNotch = wheelZoomFactor(-100)
    const downNotch = wheelZoomFactor(100)
    expect(upNotch).toBeGreaterThan(1.1)
    expect(downNotch).toBeLessThan(0.9)
    expect(upNotch * downNotch).toBeCloseTo(1, 6)

    // Smooth small trackpad deltas stay gentle
    const trackpadUp = wheelZoomFactor(-4)
    const trackpadDown = wheelZoomFactor(4)
    expect(trackpadUp).toBeGreaterThan(1)
    expect(trackpadUp).toBeLessThan(1.02)
    expect(trackpadDown).toBeLessThan(1)
    expect(trackpadDown).toBeGreaterThan(0.98)

    // Clamped for huge wheel deltas
    expect(wheelZoomFactor(-10_000)).toBe(wheelZoomFactor(-120))
    expect(wheelZoomFactor(10_000)).toBe(wheelZoomFactor(120))

    // Pinch (ctrlKey) zooms slightly faster than plain scroll and stays clamped
    expect(wheelZoomFactor(-10, true)).toBeGreaterThan(
      wheelZoomFactor(-10, false),
    )
    expect(wheelZoomFactor(-10_000, true)).toBeCloseTo(Math.exp(0.35), 6)
    expect(wheelZoomFactor(10_000, true)).toBeCloseTo(Math.exp(-0.35), 6)
  })

  test('readViewportMetrics detects portrait vs landscape synchronously', () => {
    with_window_size(390, 844, () => {
      expect(readViewportMetrics()).toEqual({
        width: 390,
        height: 844,
        isPortrait: true,
        rotateDeg: 90,
      })
    })

    with_window_size(1440, 900, () => {
      expect(readViewportMetrics()).toEqual({
        width: 1440,
        height: 900,
        isPortrait: false,
        rotateDeg: 0,
      })
    })
  })
})

describe('FullscreenModal frameless canvas & ControlsBar editorial markup', () => {
  test('FullscreenModal renders frameless grid canvas with synchronous portrait rotate and separate pan wrapper', () => {
    const compiled = resolveBlueprintInput({
      source: `
title "Sync Pipeline"
row gap=2 {
  a: box "Client"
  b: store "DB"
}
a -> b
step "Write" focus=[a, b] wires=[a->b] caption="Client persists row"
`,
    })
    const state = goToStep(createInteractionState(compiled.scene), 0)
    const snapshot = getInteractionSnapshot(state)

    const out = render(FullscreenModal, {
      props: {
        scene: compiled.scene,
        svgHtml: compiled.svg,
        title: 'Sync Pipeline',
        snapshot,
        interactive: true,
        labels: resolveLabels(),
        rotateDeg: 90,
        initialWidth: 390,
        initialHeight: 844,
        onClose: () => {},
        onHoverPart: () => {},
        onHoverWire: () => {},
        onClearHover: () => {},
        onTogglePin: () => {},
      },
    })

    expect(out.body).toContain('bp-fs-backdrop')
    expect(out.body).toContain('bp-fs-viewport')
    expect(out.body).toContain('bp-fs-canvas')
    expect(out.body).toContain('bp-fs-pan')
    expect(out.body).toContain('transform: rotate(90deg)')
    expect(out.body).toContain('translate3d(0px, 0px, 0) scale(1)')
    expect(out.body).toContain('bp-fs-badge')
    expect(out.body).toContain('Sync Pipeline')
    expect(out.body).toContain('1/1 · Write')
    expect(out.body).not.toContain('bp-fs-stage')

    const source = readFileSync(
      join(import.meta.dir, '../src/fullscreen-modal.svelte'),
      'utf8',
    )
    expect(source).toContain(
      'background-color: color-mix(in oklab, var(--_paper) 78%, transparent);',
    )
    expect(source).toContain('backdrop-filter: blur(14px);')
    expect(source).toContain('-webkit-backdrop-filter: blur(14px);')
    expect(source).toContain('linear-gradient(to right, var(--_grid-major)')
    expect(source).toContain('transition:expandAndRotate|global')
    expect(source).toContain('in:hudSlide|global={{ duration: 220 }}')
    expect(source).toContain('out:hudSlide|global={{ duration: 160 }}')
    expect(source).toContain('--_radius: var(--bp-radius, 8px);')
    expect(source).toContain('border-radius: var(--_radius);')
    expect(source).toContain('border-radius: var(--_radius-inner);')
    expect(source).not.toContain('border-radius: 999px')
    expect(source).toContain('wheelZoomFactor(')
    expect(source).not.toContain(
      'if (!event.ctrlKey && !event.metaKey) return',
    )
    expect(source).not.toContain('.bp-fs-stage')
    expect(source).not.toContain('box-shadow:')
    const canvasRule = source.match(/\.bp-fs-canvas\s*\{[^}]*\}/)?.[0] ?? ''
    expect(canvasRule).not.toContain('border:')
    expect(canvasRule).not.toContain('border-radius:')
  })

  test('ControlsBar renders stepper & layers while InspectorBar owns integrated trace controls', () => {
    const compiled = resolveBlueprintInput({
      source: `
layer data "Data"
layer obs "Obs" visible=false
row gap=2 {
  a: box "API" layer=data
  b: box "Metrics" layer=obs
}
a -> b
step "Ingress" focus=[a] caption="Receive traffic"
`,
    })
    const state = goToStep(createInteractionState(compiled.scene), 0)
    const snap = getInteractionSnapshot(state)

    const out = render(ControlsBar, {
      props: {
        steps: compiled.scene.steps,
        layers: compiled.scene.layers,
        activeStepIndex: snap.activeStepIndex,
        activeStep: snap.activeStep,
        hiddenLayers: snap.hiddenLayers,
        labels: resolveLabels(),
        onPrevStep: () => {},
        onNextStep: () => {},
        onGoToStep: () => {},
        onResetStep: () => {},
        onToggleLayer: () => {},
      },
    })

    expect(out.body).not.toContain('bp-trace-bar')
    expect(out.body).toContain('bp-step-caption-item')
    expect(out.body).toContain('bp-layer-dot')
    expect(out.body).toContain('Receive traffic')

    const info = getInspectorInfo(compiled.scene, 'a')!
    const inspOut = render(InspectorBar, {
      props: {
        info,
        pinned: true,
        traceMode: 'downstream',
        labels: resolveLabels(),
        onTraceMode: () => {},
        onJumpPart: () => {},
        onClearPin: () => {},
      },
    })
    expect(inspOut.body).toContain('bp-trace-bar')
    expect(inspOut.body).toContain('bp-trace-seg')
    expect(inspOut.body).toContain('Downstream')
  })

  test('ControlsBar locks step-dot width and uses single-line edge-faded caption scrolling', () => {
    const source = readFileSync(
      join(import.meta.dir, '../src/controls-bar.svelte'),
      'utf8',
    )
    expect(source).toContain('flex: 0 0 1.45rem;')
    expect(source).toContain('width: 1.45rem;')
    expect(source).toContain('white-space: nowrap;')
    expect(source).toContain('scrollbar-width: none;')
    expect(source).toContain('{@attach scrollFade()}')
    expect(source).toContain("data-scroll-fade='right'")
    expect(source).toContain("data-scroll-fade='both'")
  })
})

describe('scrollFade horizontal edge-fade attachment', () => {
  test('computeScrollFade transitions cleanly across none, right, both, and left', () => {
    expect(computeScrollFade(0, 200, 200)).toBe('none')
    expect(computeScrollFade(0, 200, 201)).toBe('none')
    expect(computeScrollFade(0, 200, 360)).toBe('right')
    expect(computeScrollFade(40, 200, 360)).toBe('both')
    expect(computeScrollFade(160, 200, 360)).toBe('left')
  })

  test('scrollFade attachment syncs dataset on mount, scroll, resize, and cleans up', () => {
    const listeners = new Map<string, () => void>()
    let resizeCb: (() => void) | undefined
    let disconnected = false
    const fakeEl: ScrollFadeElement & {
      scrollLeft: number
      clientWidth: number
      scrollWidth: number
    } = {
      scrollLeft: 0,
      clientWidth: 120,
      scrollWidth: 280,
      dataset: {},
      addEventListener(type, fn) {
        listeners.set(type, fn)
      },
      removeEventListener(type) {
        listeners.delete(type)
      },
    }
    const attach = scrollFade({
      ResizeObserver: class {
        constructor(cb: () => void) {
          resizeCb = cb
        }
        observe() {}
        disconnect() {
          disconnected = true
        }
      },
    })
    const cleanup = attach(fakeEl as unknown as HTMLElement)
    expect(fakeEl.dataset.scrollFade).toBe('right')

    fakeEl.scrollLeft = 50
    listeners.get('scroll')?.()
    expect(fakeEl.dataset.scrollFade).toBe('both')

    fakeEl.scrollLeft = 160
    listeners.get('scroll')?.()
    expect(fakeEl.dataset.scrollFade).toBe('left')

    fakeEl.clientWidth = 300
    resizeCb?.()
    expect(fakeEl.dataset.scrollFade).toBe('none')

    cleanup?.()
    expect(disconnected).toBe(true)
    expect(listeners.size).toBe(0)
    expect(fakeEl.dataset.scrollFade).toBeUndefined()
  })
})
