import { Configuration } from '@generated/api/runtime';
import { firstSpaceSlug, inSpace, namesCurrentSpace, noSpaceAnswer } from '@/lib/currentSpace';
import { shouldGoToSignIn, signInUrl } from '@/lib/signIn';

// The first space GET /api/spaces lists, looked up once per page load; null
// for an account in no space. A failed lookup is not kept.
let firstSpace: Promise<string | null> | undefined

function lookUpFirstSpace(): Promise<string | null> {
  firstSpace ??= fetch('/api/spaces')
    .then(async (response) => {
      if (!response.ok) throw new Error(`GET /api/spaces answered ${response.status}`)
      return firstSpaceSlug(await response.json())
    })
    .catch((err: unknown) => {
      firstSpace = undefined
      throw err
    })
  return firstSpace
}

// Until #234, the web UI works on the first space (lib/currentSpace.ts): a
// request that names the current space goes to that space's address. When the
// lookup fails, the request goes as it is and the API answers it (a 401 sends
// the browser to the sign-in page).
async function fetchInCurrentSpace(url: string, init: RequestInit): Promise<Response> {
  if (!namesCurrentSpace(url)) return fetch(url, init)
  let slug: string | null
  try {
    slug = await lookUpFirstSpace()
  } catch {
    return fetch(url, init)
  }
  if (slug !== null) return fetch(inSpace(url, slug), init)
  const empty = noSpaceAnswer(init.method ?? 'GET')
  if (empty === null) return fetch(url, init)
  return new Response(empty, { status: 200, headers: { 'Content-Type': 'application/json' } })
}

// Configure the API client to use the correct backend URL
export const apiConfig = new Configuration({
  basePath: '/api',
  fetchApi: fetchInCurrentSpace,
  middleware: [{
    // Any API call that answers 401 loads the sign-in page, which returns to
    // this page afterwards (doc/gui/sign-in.md). The page is on its way out,
    // so the call never resolves: no error flashes in the meantime. Any other
    // answer returns nothing, so the client goes on with its own response
    // (returning the context's clone would replace it).
    post: async ({ url, init, response }) => {
      const { pathname, search } = window.location
      const goToSignIn = shouldGoToSignIn({
        status: response.status,
        method: init.method ?? 'GET',
        requestPath: new URL(url, window.location.origin).pathname,
        currentPath: pathname,
      })
      if (!goToSignIn) return
      window.location.assign(signInUrl(pathname, search))
      return new Promise<Response>(() => {})
    },
  }],
});
