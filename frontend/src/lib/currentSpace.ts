// The web UI works on one space until #234 brings the switcher: the first
// space GET /api/spaces lists, at the addresses the app has today
// (doc/spaces.md, "The web UI until #234"). The lists and creates name their
// space in the API's path, so a call names the current space with a
// placeholder, which the API client's fetch replaces by that first space's
// slug (src/api/config.ts). #234 puts the real slug in each call.

/**
 * The placeholder slug in the path of a list or a create. No space can have
 * it: a slug does not start or end with a hyphen.
 */
export const currentSpace = '-'

const placeholderRoute = /^\/api\/spaces\/-\/(?:equipments|groups|tasks|interventions)(?:[?#].*)?$/

/** Whether the request's address names the current space. */
export function namesCurrentSpace(url: string): boolean {
  return placeholderRoute.test(url)
}

/** The first space listed, or null for an account in no space. */
export function firstSpaceSlug(spaces: ReadonlyArray<{ slug: string }>): string | null {
  return spaces.length > 0 ? spaces[0].slug : null
}

/** The address with the space's slug in place of the placeholder. */
export function inSpace(url: string, slug: string): string {
  return url.replace('/api/spaces/-/', `/api/spaces/${slug}/`)
}

/**
 * The body a request gets when the account is in no space, so that it sees
 * empty pages: an empty list for a GET. None for any other request, which
 * goes to the API and is refused there.
 */
export function noSpaceAnswer(method: string): string | null {
  return method === 'GET' ? '[]' : null
}
