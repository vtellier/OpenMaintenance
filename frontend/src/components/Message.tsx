import { useEffect, useRef } from 'react'
import { browserClock, startMessageTimer, type MessageTimer } from '@/lib/message'

interface MessageProps {
  /** The text to show; null shows nothing. */
  text: string | null
  /** When given, an Undo button shows and calls it. */
  onUndo?: () => void
  /** Called when the message's time is up, so the page can clear the text. */
  onExpire: () => void
}

/**
 * The message of the new look (doc/gui/design.md, "Common parts"): at the
 * bottom, for 7 seconds, with Undo when there is one. It waits while the
 * pointer or the focus is on it, and is announced to screen readers through
 * its status role. The countdown is lib/message's; this wires it to the
 * pointer and the focus.
 */
export function Message({ text, onUndo, onExpire }: MessageProps) {
  const timerRef = useRef<MessageTimer | null>(null)
  // The handler the timer calls is read through a ref, so a new function
  // from the page on each render does not restart the countdown.
  const onExpireRef = useRef(onExpire)
  useEffect(() => {
    onExpireRef.current = onExpire
  }, [onExpire])

  useEffect(() => {
    if (text === null) return
    const timer = startMessageTimer(() => onExpireRef.current(), browserClock)
    timerRef.current = timer
    return () => {
      timer.cancel()
      timerRef.current = null
    }
  }, [text])

  if (text === null) return null

  return (
    <div
      className="message"
      role="status"
      onPointerEnter={() => timerRef.current?.pause()}
      onPointerLeave={() => timerRef.current?.resume()}
      onFocus={() => timerRef.current?.pause()}
      onBlur={() => timerRef.current?.resume()}
    >
      <span className="message__text">{text}</span>
      {onUndo !== undefined && (
        <button type="button" className="message__undo" onClick={onUndo}>
          Undo
        </button>
      )}
    </div>
  )
}
