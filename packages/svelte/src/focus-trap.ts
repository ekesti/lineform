import type { Attachment } from 'svelte/attachments'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ')

export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

/**
 * Returns whether the user prefers reduced motion.
 */
export function prefersReducedMotion(): boolean {
  if (typeof globalThis.matchMedia !== 'function') return false
  return globalThis.matchMedia(REDUCED_MOTION_QUERY).matches
}

/**
 * Queries all keyboard-focusable elements inside `root`.
 */
export function getFocusableElements(
  root: HTMLElement | undefined,
): HTMLElement[] {
  if (!root) return []
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)]
}

function trap_edge(
  items: readonly HTMLElement[],
  shift: boolean,
): readonly [HTMLElement | undefined, HTMLElement | undefined] {
  return shift ? [items[0], items.at(-1)] : [items.at(-1), items[0]]
}

function focus_next_in_dialog(
  dialogEl: HTMLElement,
  items: readonly HTMLElement[],
  event: KeyboardEvent,
): void {
  const [edge, wrap] = trap_edge(items, event.shiftKey)
  const active = document.activeElement
  const next =
    !dialogEl.contains(active) || active === edge ? wrap : undefined
  if (!next) return
  event.preventDefault()
  next.focus()
}

/**
 * Traps `Tab` / `Shift+Tab` focus navigation inside an open modal dialog.
 */
export function trapFocusInDialog(
  event: KeyboardEvent,
  dialogEl: HTMLElement | undefined,
): void {
  if (!dialogEl) return
  const items = getFocusableElements(dialogEl)
  if (items.length === 0) {
    event.preventDefault()
    dialogEl.focus()
    return
  }
  focus_next_in_dialog(dialogEl, items, event)
}

interface _ScrollLock {
  count: number
  readonly prevOverflow: string
}

const rootScrollLocks = new WeakMap<HTMLElement, _ScrollLock>()

function release_root_scroll(root: HTMLElement): void {
  const state = rootScrollLocks.get(root)
  if (!state) return
  state.count -= 1
  if (state.count > 0) return
  rootScrollLocks.delete(root)
  root.style.overflow = state.prevOverflow
}

/**
 * Locks viewport scrolling on `document.documentElement` only (never
 * `document.body`, which would create a second scroll container at
 * `scrollTop = 0` and detach `position: sticky` headers when scrolled).
 */
export function lockDocumentScroll(): () => void {
  if (typeof document === 'undefined') return () => undefined
  const root = document.documentElement
  const existing = rootScrollLocks.get(root)
  if (existing) {
    existing.count += 1
  } else {
    rootScrollLocks.set(root, {
      count: 1,
      prevOverflow: root.style.overflow,
    })
    root.style.overflow = 'hidden'
  }
  let released = false
  return () => {
    if (released) return
    released = true
    release_root_scroll(root)
  }
}

/**
 * Svelte 5 attachment that portals an overlay element onto `document.body`.
 */
export const portalToBody: Attachment<HTMLElement> = (node) => {
  document.body.appendChild(node)
  return () => {
    node.remove()
  }
}
