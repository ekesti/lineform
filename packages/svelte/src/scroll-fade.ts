import type { Attachment } from 'svelte/attachments'

/**
 * Horizontal overflow edge-fade state for a single-line scrollable strip.
 */
export type ScrollFadeState = 'none' | 'left' | 'right' | 'both'

/**
 * Minimal scrollable DOM surface satisfied by `HTMLElement` and test mocks.
 */
export interface ScrollFadeElement {
  readonly scrollLeft: number
  readonly clientWidth: number
  readonly scrollWidth: number
  readonly dataset: Record<string, string | undefined>
  addEventListener(
    type: string,
    listener: () => void,
    options?: { readonly passive?: boolean },
  ): void
  removeEventListener(type: string, listener: () => void): void
}

interface _ResizeObserverLike {
  observe(target: unknown): void
  disconnect(): void
}

/**
 * Optional host globals for observing container resize in tests or custom
 * runtimes.
 */
export interface ScrollFadeHost {
  readonly ResizeObserver?: new (
    callback: () => void,
  ) => _ResizeObserverLike
}

const FADE_STATES: readonly ScrollFadeState[] = [
  'none',
  'left',
  'right',
  'both',
]

function default_host(): ScrollFadeHost {
  return globalThis as unknown as ScrollFadeHost
}

function observe_resize(
  node: ScrollFadeElement,
  onResize: () => void,
  host: ScrollFadeHost,
): () => void {
  const Observer = host.ResizeObserver
  if (typeof Observer !== 'function') return () => {}
  const observer = new Observer(onResize)
  observer.observe(node)
  return () => {
    observer.disconnect()
  }
}

/**
 * Computes which horizontal edges of a scrollable container currently
 * overflow, using a 1 px subpixel tolerance to avoid phantom fades.
 */
export function computeScrollFade(
  scrollLeft: number,
  clientWidth: number,
  scrollWidth: number,
): ScrollFadeState {
  if (clientWidth <= 0 || scrollWidth - clientWidth <= 1) return 'none'
  const left = Number(scrollLeft > 1)
  const right = Number(scrollLeft + clientWidth < scrollWidth - 1) * 2
  return FADE_STATES[left + right] ?? 'none'
}

/**
 * Svelte 5 attachment that tracks horizontal overflow via
 * `data-scroll-fade="none" | "left" | "right" | "both"` on mount, passive
 * `scroll`, and container resize so CSS `mask-image` fades overflowing
 * edges cleanly without a visible scrollbar.
 */
export function scrollFade(
  host: ScrollFadeHost = default_host(),
): Attachment<HTMLElement> {
  return (node: HTMLElement): (() => void) => {
    const el = node as unknown as ScrollFadeElement
    const sync = (): void => {
      el.dataset.scrollFade = computeScrollFade(
        el.scrollLeft,
        el.clientWidth,
        el.scrollWidth,
      )
    }
    sync()
    el.addEventListener('scroll', sync, { passive: true })
    const unobserve = observe_resize(el, sync, host)
    return () => {
      el.removeEventListener('scroll', sync)
      unobserve()
      delete el.dataset.scrollFade
    }
  }
}
