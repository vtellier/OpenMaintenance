import { Trans } from '@lingui/react/macro'
import { spaceNotFoundText } from '@/lib/spaces'

/**
 * The page for an address under `/s/<slug>/` whose slug is not one of the
 * account's spaces (doc/gui/spaces.md, "Space not found"). Like Not Found, its
 * root is the page's `<main>`, so it sits in `AppShell`.
 */
export function SpaceNotFound() {
  return (
    <main className="not-found">
      <h1>{spaceNotFoundText.heading()}</h1>
      <p>{spaceNotFoundText.body()}</p>
      <a className="button button--main" href="/"><Trans>Go to my spaces</Trans></a>
    </main>
  )
}
