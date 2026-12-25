import { useEffect, useRef, useState } from 'react'
import { SearchApi } from '@generated/api'
import type { SearchResults } from '@generated/api'
import { apiConfig } from '@/api/config'
import { apiToday } from '@/lib/calendar-date'
import { searchDebounceMs, searchFailedText, searchMinChars } from '@/lib/search'

const searchApi = new SearchApi(apiConfig)

/**
 * The search the top bar's box and the Search page run (doc/gui/search.md):
 * searchDebounceMs after the last key, from searchMinChars characters on. A
 * superseded search is aborted, and a late answer never replaces the results
 * of a newer search: each search counts itself, and only the latest one sets
 * state. `retry` runs the search again (the failed state's Try again).
 */
export function useSearch(slug: string, words: string) {
  // The last answer, with the words it answers, and the last failure.
  const [answer, setAnswer] = useState<{ q: string, results: SearchResults } | null>(null)
  const [failure, setFailure] = useState<{ q: string, message: string } | null>(null)
  // Bumped by retry, which runs the search again.
  const [attempt, setAttempt] = useState(0)
  // Two searches can overlap, and the older one's answer can land last: each
  // counts itself, and only the latest one sets state.
  const searches = useRef(0)

  useEffect(() => {
    // From 2 characters on (doc/gui/search.md, "What it searches").
    if (words.length < searchMinChars) return
    const controller = new AbortController()
    const { signal } = controller
    // The search runs 200 ms after the last key (doc/gui/search.md, "Results").
    const timer = setTimeout(() => {
      const call = ++searches.current
      searchApi.searchSpace({ slug, q: words, today: apiToday() }, { signal }).then(
        results => {
          if (signal.aborted || call !== searches.current) return
          setAnswer({ q: words, results })
          setFailure(null)
        },
        () => {
          if (signal.aborted || call !== searches.current) return
          setFailure({ q: words, message: searchFailedText() })
        },
      )
    }, searchDebounceMs)
    return () => {
      clearTimeout(timer)
      controller.abort()
      // A search left in flight answers into the void: the counter has moved
      // on, so its answer is ignored.
      searches.current += 1
    }
  }, [slug, words, attempt])

  return { answer, failure, retry: () => setAttempt(a => a + 1) }
}
