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

/** What holds a message: the pointer on it, or the focus in it. */
export type MessageHold = 'pointer' | 'focus'

export interface MessageTimer {
  /** Stops the countdown: the time while paused does not count. */
  pause(hold: MessageHold): void
  /** Lets one hold go; with none left, continues with the time that was left. */
  resume(hold: MessageHold): void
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
  const holds = new Set<MessageHold>()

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
    pause(hold) {
      holds.add(hold)
      if (!running || done) return
      clock.clearTimeout(handle)
      remaining = Math.max(0, remaining - (clock.now() - startedAt))
      running = false
    },
    resume(hold) {
      holds.delete(hold)
      if (holds.size > 0 || running || done) return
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

// A message carried to the next page load: a delete leaves its page, and a
// full page load loses the state, so the page stashes the message before
// navigating and the shell shows it on the page landed on. sessionStorage
// keeps it to the tab, and the shell clears it once read.

const STASH_KEY = 'openmaintenance:message'

/** Stashes a message for the next page load in this tab. */
export function stashMessage(text: string): void {
  sessionStorage.setItem(STASH_KEY, text)
}

/**
 * The message stashed for this page load, if any. Reading does not clear it:
 * StrictMode runs the reader twice, and the shell clears it in an effect.
 */
export function stashedMessage(): string | null {
  return sessionStorage.getItem(STASH_KEY)
}

/** Clears the stashed message, once the shell has read it. */
export function clearStashedMessage(): void {
  sessionStorage.removeItem(STASH_KEY)
}
