import { useEffect, useState, type ReactNode } from 'react'
import { useLingui } from '@lingui/react'
import type { Space } from '@generated/api/models/Space'
import { Message } from '@/components/Message'
import { NavBar } from '@/components/NavBar'
import { clearStashedMessage, stashedMessage } from '@/lib/message'

interface ShellProps {
  /** The page's pathname, for the navigation's highlight. */
  currentPath: string
  /** The current space, for the navigation's links; null for an account in none. */
  slug: string | null
  /** The account's spaces, for the switcher; null when the list could not be read. */
  spaces: ReadonlyArray<Space> | null
  children: ReactNode
}

/** The shell around every page: the navigation, then the page inside `main.app-content`. */
export function App({ currentPath, slug, spaces, children }: ShellProps) {
  return (
    <AppShell currentPath={currentPath} slug={slug} spaces={spaces}>
      <main className="app-content">{children}</main>
    </AppShell>
  )
}

/**
 * The shell without its `<main>`, for a page that brings its own: Not Found,
 * whose `main.not-found` sets its own width and padding.
 */
export function AppShell({ currentPath, slug, spaces, children }: ShellProps) {
  useLingui()
  // A message stashed before a full page load (a delete that leaves its page):
  // the shell shows it on the page landed on, then clears the stash.
  const [flash, setFlash] = useState<string | null>(() => stashedMessage())
  useEffect(() => {
    clearStashedMessage()
  }, [])

  return (
    <div className="app-shell">
      <NavBar currentPath={currentPath} slug={slug} spaces={spaces} />
      {children}
      <Message text={flash} onExpire={() => setFlash(null)} />
    </div>
  )
}
