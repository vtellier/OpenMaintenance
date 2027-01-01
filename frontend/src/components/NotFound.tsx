import { i18n } from '@lingui/core'
import { Trans } from '@lingui/react/macro'
/**
 * The page for a path with no route: a "404", a heading and a "Back home"
 * button (#184).
 *
 * Its root is the page's `<main>`: `.not-found` sets its
 * own width, margins and padding, so it takes the place of `main.app-content`
 * in the shell (`AppShell`) rather than sitting inside it, whose padding
 * would push it off-centre on a phone.
 */
export function NotFound({ path }: { path: string }) {
  return (
    <main className="not-found">
      <p className="section__label">404</p>
      <h1>{i18n._('Nothing lives at {0}', { 0: path })}</h1>
      <a className="button button--main" href="/"><Trans>Back home</Trans></a>
    </main>
  )
}
