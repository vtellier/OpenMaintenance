import type { ReactNode } from 'react'

/**
 * The frame of the sign-in and set-password pages: the app's name over a card.
 * These pages have no navbar or tab bar (doc/gui/sign-in.md).
 */
export function AuthPage({ children }: { children: ReactNode }) {
  return (
    <main className="auth-page">
      <div className="auth-card">
        <p className="auth-card__brand">OpenMaintenance</p>
        {children}
      </div>
    </main>
  )
}
