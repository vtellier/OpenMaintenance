import { Trans } from '@lingui/react/macro'
import { spaceNotFoundText } from '@/lib/spaces'

/**
 * What a space's own page shows when its space is gone since the page opened
 * (deleted, or the account removed): Space not found, inside the page. The
 * route's SpaceNotFound brings its own `<main>`; this sits in `main.app-content`.
 */
export function SpaceGone() {
  return (
    <section className="page">
      <h1>{spaceNotFoundText.heading()}</h1>
      <p>{spaceNotFoundText.body()}</p>
      <a className="button button--main" href="/"><Trans>Go to my spaces</Trans></a>
    </section>
  )
}
