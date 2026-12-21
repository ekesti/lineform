import type { BlueprintTarget } from './dom.ts'

export type TimerHandle = ReturnType<typeof setTimeout>

/**
 * Configuration options for {@link createHoverScheduler}.
 */
export interface HoverSchedulerOptions {
  /**
   * Delay before entering hover from idle (default: `45` ms).
   */
  readonly enterMs?: number
  /**
   * Delay when switching directly between targets (default: `30` ms).
   */
  readonly switchMs?: number
  /**
   * Grace delay before exiting hover back to idle (default: `110` ms).
   */
  readonly leaveMs?: number
  /**
   * Invoked whenever the committed hover target changes.
   */
  readonly onChange: (target: BlueprintTarget | undefined) => void
  /**
   * Custom timer scheduling function (defaults to `setTimeout`).
   */
  readonly schedule?: (fn: () => void, ms: number) => TimerHandle
  /**
   * Custom timer cancellation function (defaults to `clearTimeout`).
   */
  readonly clear?: (handle: TimerHandle) => void
}

/**
 * Hysteresis-aware hover controller with enter debounce, switch smoothing,
 * exit grace delay, and immediate cancellation/flush.
 */
export interface HoverScheduler {
  hover(target: BlueprintTarget | undefined): void
  leave(): void
  flush(target?: BlueprintTarget): void
  cancel(): void
  reset(): void
  current(): BlueprintTarget | undefined
}

interface ResolvedTimings {
  readonly enterMs: number
  readonly switchMs: number
  readonly leaveMs: number
}

interface ResolvedTimers {
  readonly schedule: (fn: () => void, ms: number) => TimerHandle
  readonly clear: (handle: TimerHandle) => void
}

const DEFAULT_ENTER_MS = 45
const DEFAULT_SWITCH_MS = 30
const DEFAULT_LEAVE_MS = 110

function targetKey(target: BlueprintTarget | undefined): string {
  return target ? `${target.kind}:${target.id}` : ''
}

function resolveTimings({
  enterMs = DEFAULT_ENTER_MS,
  switchMs = DEFAULT_SWITCH_MS,
  leaveMs = DEFAULT_LEAVE_MS,
}: HoverSchedulerOptions): ResolvedTimings {
  return { enterMs, switchMs, leaveMs }
}

function resolveTimers({
  schedule = (fn, ms) => setTimeout(fn, ms),
  clear = (handle) => {
    clearTimeout(handle)
  },
}: HoverSchedulerOptions): ResolvedTimers {
  return { schedule, clear }
}

function pickDelay(
  active: BlueprintTarget | undefined,
  next: BlueprintTarget | undefined,
  timings: ResolvedTimings,
): number {
  if (next === undefined) return timings.leaveMs
  return active === undefined ? timings.enterMs : timings.switchMs
}

/**
 * Creates a flicker-free hover scheduler that debounces pointer entry,
 * smooths target switches, holds a brief exit grace period across gaps, and
 * supports instant cancellation or flush on click, pin, or Escape.
 */
export function createHoverScheduler(
  options: HoverSchedulerOptions,
): HoverScheduler {
  const timings = resolveTimings(options)
  const timers = resolveTimers(options)
  const { onChange } = options

  let active: BlueprintTarget | undefined
  let pending: BlueprintTarget | undefined
  let hasPending = false
  let timer: TimerHandle | undefined

  function cancel(): void {
    if (timer !== undefined) {
      timers.clear(timer)
      timer = undefined
    }
    hasPending = false
    pending = undefined
  }

  function commit(next: BlueprintTarget | undefined): void {
    cancel()
    if (targetKey(active) === targetKey(next)) return
    active = next
    onChange(active)
  }

  function scheduleCommit(
    next: BlueprintTarget | undefined,
    delay: number,
  ): void {
    if (delay <= 0) {
      commit(next)
      return
    }
    cancel()
    hasPending = true
    pending = next
    timer = timers.schedule(() => {
      timer = undefined
      hasPending = false
      pending = undefined
      active = next
      onChange(active)
    }, delay)
  }

  function hover(next: BlueprintTarget | undefined): void {
    if (hasPending && targetKey(next) === targetKey(pending)) return
    if (targetKey(next) === targetKey(active)) {
      cancel()
      return
    }
    scheduleCommit(next, pickDelay(active, next, timings))
  }

  function reset(): void {
    cancel()
    active = undefined
  }

  return {
    hover,
    leave: () => {
      hover(undefined)
    },
    flush: (target) => {
      commit(target)
    },
    cancel,
    reset,
    current: () => active,
  }
}
