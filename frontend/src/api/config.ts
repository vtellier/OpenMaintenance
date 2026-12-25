import { Configuration } from '@generated/api/runtime';
import { progressFetch } from '@/api/progressFetch';
import { shouldGoToSignIn, signInUrl } from '@/lib/signIn';

// Configure the API client to use the correct backend URL
export const apiConfig = new Configuration({
  basePath: '/api',
  middleware: [{
    // A read that answers 401 loads the sign-in page, which returns to this
    // page afterwards (doc/gui/sign-in.md). The page is on its way out, so the
    // call never resolves: no error flashes in the meantime. Any other answer,
    // a write's 401 included, returns nothing, so the client goes on with its
    // own response (returning the context's clone would replace it).
    post: async ({ init, response }) => {
      const { pathname, search } = window.location
      const goToSignIn = shouldGoToSignIn({
        status: response.status,
        method: init.method ?? 'GET',
        currentPath: pathname,
      })
      if (!goToSignIn) return
      window.location.assign(signInUrl(pathname, search))
      return new Promise<Response>(() => {})
    },
  }],
});

/**
 * For a read that is a step of a save (the tasks Edit equipment reads before it
 * saves, what Log work reads after it): a 401 fails it, as it fails the write,
 * instead of leaving the page with what was typed.
 */
export const saveStepConfig = new Configuration({ basePath: apiConfig.basePath });

/** The same configuration, for an upload that reports how much of it is sent. */
export function uploadConfig(onProgress: (sent: number, total: number) => void) {
  return new Configuration({
    basePath: apiConfig.basePath,
    middleware: apiConfig.middleware,
    fetchApi: progressFetch(onProgress),
  });
}
