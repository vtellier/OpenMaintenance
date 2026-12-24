// The message of the new look (doc/gui/design.md, "Common parts"): at the
// bottom, for 7 seconds, with Undo when there is one. It waits while the
// pointer or the focus is on it, and is announced to screen readers (the
// component renders it as a status). The countdown lives here, with the
// clock injected, so a test drives the time.

/** How long a message stays, in milliseconds (doc/gui/design.md). */
export const MESSAGE_DURATION_MS = 7000

/** The time source of the countdown, injected so a test can drive it. */
export interface MessageClock {
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
  now(): number
}

export interface MessageTimer {
  /** Stops the countdown: the time while paused does not count. */
  pause(): void
  /** Continues the countdown with the time that was left. */
  resume(): void
  /** Stops the countdown for good: the message never expires. */
  cancel(): void
}

/**
 * The countdown of one message. It expires after `durationMs` of unpaused
 * time; pausing stores what was left, resuming runs it out.
 */
export function startMessageTimer(
  onExpire: () => void,
  clock: MessageClock,
  durationMs: number = MESSAGE_DURATION_MS,
): MessageTimer {
  let remaining = durationMs
  let startedAt = 0
  let handle: unknown = null
  let running = false
  let done = false

  function schedule() {
    startedAt = clock.now()
    running = true
    handle = clock.setTimeout(() => {
      done = true
      running = false
      onExpire()
    }, remaining)
  }

  schedule()

  return {
    pause() {
      if (!running || done) return
      clock.clearTimeout(handle)
      remaining = Math.max(0, remaining - (clock.now() - startedAt))
      running = false
    },
    resume() {
      if (running || done) return
      schedule()
    },
    cancel() {
      if (done) return
      done = true
      running = false
      clock.clearTimeout(handle)
    },
  }
}

/** The clock of the browser, for the component. */
export const browserClock: MessageClock = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
}
