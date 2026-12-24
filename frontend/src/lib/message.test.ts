// The message of the new look (doc/gui/design.md, "Common parts"): at the
// bottom, for 7 seconds, with Undo when there is one; it waits while the
// pointer or the focus is on it. The countdown lives here, with the clock
// injected, so a test drives the time.
import { describe, expect, test } from 'vitest'
import { MESSAGE_DURATION_MS, startMessageTimer, type MessageClock } from './message'

// A clock a test drives by hand: advance(ms) runs the timers that come due.
function fakeClock() {
  let now = 0
  let next = 1
  const timers = new Map<number, { fn: () => void; at: number }>()
  const clock: MessageClock = {
    setTimeout(fn, ms) {
      const handle = next++
      timers.set(handle, { fn, at: now + ms })
      return handle
    },
    clearTimeout(handle) {
      timers.delete(handle as number)
    },
    now: () => now,
  }
  return {
    clock,
    advance(ms: number) {
      now += ms
      for (const [handle, timer] of [...timers]) {
        if (timer.at <= now) {
          timers.delete(handle)
          timer.fn()
        }
      }
    },
  }
}

describe('the message of the new look', () => {
  test('it leaves after 7 seconds', () => {
    expect(MESSAGE_DURATION_MS).toBe(7000)
    const { clock, advance } = fakeClock()
    let expired = false
    startMessageTimer(() => { expired = true }, clock)
    advance(6999)
    expect(expired).toBe(false)
    advance(1)
    expect(expired).toBe(true)
  })

  test('it waits while paused, and leaves when the rest of its time has run', () => {
    const { clock, advance } = fakeClock()
    let expired = false
    const timer = startMessageTimer(() => { expired = true }, clock)
    advance(3000)
    timer.pause('pointer')
    // The pointer or the focus stays on the message: no time passes for it.
    advance(60_000)
    expect(expired).toBe(false)
    timer.resume('pointer')
    advance(3999)
    expect(expired).toBe(false)
    advance(1)
    expect(expired).toBe(true)
  })

  test('pausing and resuming several times counts only the time unpaused', () => {
    const { clock, advance } = fakeClock()
    let expired = false
    const timer = startMessageTimer(() => { expired = true }, clock)
    for (let i = 0; i < 6; i++) {
      advance(1000)
      timer.pause('pointer')
      advance(5000)
      timer.resume('pointer')
    }
    expect(expired).toBe(false)
    advance(999)
    expect(expired).toBe(false)
    advance(1)
    expect(expired).toBe(true)
  })

  test('pausing twice waits the same as pausing once', () => {
    const { clock, advance } = fakeClock()
    let expired = false
    const timer = startMessageTimer(() => { expired = true }, clock)
    advance(3000)
    timer.pause('pointer')
    timer.pause('pointer')
    advance(60_000)
    expect(expired).toBe(false)
    timer.resume('pointer')
    advance(4000)
    expect(expired).toBe(true)
  })

  test('a cancelled message never leaves', () => {
    const { clock, advance } = fakeClock()
    let expired = false
    const timer = startMessageTimer(() => { expired = true }, clock)
    timer.cancel()
    advance(60_000)
    expect(expired).toBe(false)
    timer.resume('pointer')
    advance(60_000)
    expect(expired).toBe(false)
  })

  test('expiring twice is impossible', () => {
    const { clock, advance } = fakeClock()
    let count = 0
    const timer = startMessageTimer(() => { count++ }, clock)
    advance(7000)
    timer.resume('pointer')
    advance(7000)
    expect(count).toBe(1)
  })

  // The pointer and the focus each hold the message: it waits for both.
  test('with the pointer and the focus on it, it waits until both have left', () => {
    for (const [first, second] of [['pointer', 'focus'], ['focus', 'pointer']] as const) {
      const { clock, advance } = fakeClock()
      let expired = false
      const timer = startMessageTimer(() => { expired = true }, clock)
      advance(3000)
      timer.pause('pointer')
      timer.pause('focus')
      timer.resume(first)
      advance(60_000)
      expect(expired, `${first} left, ${second} still on it`).toBe(false)
      timer.resume(second)
      advance(3999)
      expect(expired).toBe(false)
      advance(1)
      expect(expired).toBe(true)
    }
  })
})
