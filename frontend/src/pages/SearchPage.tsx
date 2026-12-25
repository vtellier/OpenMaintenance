import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { SearchApi } from '@generated/api'
import type { SearchItem, SearchResults } from '@generated/api'
import { apiConfig } from '@/api/config'
import { LoadFailed } from '@/components/LoadFailed'
import { SearchDocumentViewer } from '@/components/SearchDocumentViewer'
import { SearchRowView } from '@/components/SearchRowView'
import { apiToday } from '@/lib/calendar-date'
import {
  nothingFound, nothingFoundText, searchFailedText, searchHref, searchIntroText,
  searchMaxQuery, searchQueryOf, searchSectionsOf, showAllText,
} from '@/lib/search'
import type { SearchKind, SearchRowDocument } from '@/lib/search'

const searchApi = new SearchApi(apiConfig)

/**
 * The Search page `/s/:slug/search` (doc/gui/search.md): the field with the
 * cursor in it, the words in the address so Back returns to the same results,
 * the results by kind with the highlighted passage, and every empty and
 * failed state. The search runs 200 ms after the last key, from 2 characters
 * on, and a late answer never replaces the results of a newer search.
 */
export function SearchPage({ slug, spaceName }: { slug: string, spaceName: string | null }) {
  const [query, setQuery] = useState(() => searchQueryOf(window.location.search))
  // The last answer, with the words it answers, and the last failure.
  const [answer, setAnswer] = useState<{ q: string, results: SearchResults } | null>(null)
  const [failure, setFailure] = useState<{ q: string, message: string } | null>(null)
  // The rows of a section Show all opened, which replace its first twenty.
  const [expanded, setExpanded] = useState<Partial<Record<SearchKind, SearchItem[]>>>({})
  const [attempt, setAttempt] = useState(0)
  const [viewingDoc, setViewingDoc] = useState<SearchRowDocument | null>(null)
  // Two searches can overlap, and the older one's answer can land last: each
  // counts itself, and only the latest one sets state.
  const searches = useRef(0)
  const showAllCalls = useRef(0)

  const words = query.trim()

  useEffect(() => {
    // New words: the sections Show all opened belong to the old ones.
    setExpanded({})
    showAllCalls.current += 1
    // From 2 characters on (doc/gui/search.md, "What it searches").
    if (words.length < 2) return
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
    }, 200)
    return () => {
      clearTimeout(timer)
      controller.abort()
      searches.current += 1
    }
  }, [slug, words, attempt])

  function onQueryChange(value: string) {
    setQuery(value)
    // The address holds the words, so Back from a result returns to the same
    // results; replaceState adds no history entry per key.
    window.history.replaceState(null, '', searchHref(slug, value))
  }

  async function onShowAll(kind: SearchKind) {
    // While a newer search is pending, the results on screen answer older
    // words: Show all would mix the newer words' rows into them, so the
    // click is ignored until the newer answer lands.
    if (answer === null || answer.q !== words) return
    const call = ++showAllCalls.current
    const q = words
    try {
      const results = await searchApi.searchSpace({ slug, q, today: apiToday(), section: kind })
      if (call !== showAllCalls.current) return
      setExpanded(previous => ({ ...previous, [kind]: results[kind].items }))
    } catch {
      // A failed Show all keeps the results on screen: the failed state
      // belongs to the search itself, not to one section's extra rows.
    }
  }

  // The content of an answer: its sections, or the words when nothing matched.
  function resultsContent(q: string, results: SearchResults): ReactNode {
    if (nothingFound(results)) return <p>{nothingFoundText(q)}</p>
    return searchSectionsOf(results, slug, expanded).map(section => (
      <section key={section.kind}>
        <h2>{section.heading}</h2>
        {section.rows.map(row => <SearchRowView key={row.key} row={row} onOpenDocument={setViewingDoc} />)}
        {section.rows.length < section.total && (
          <button type="button" className="button button--secondary search-page__show-all" onClick={() => void onShowAll(section.kind)}>
            {showAllText(section.total)}
          </button>
        )}
      </section>
    ))
  }

  const current = answer !== null && answer.q === words ? answer.results : null
  const failed = failure !== null && failure.q === words ? failure.message : null

  let content: ReactNode
  if (words.length < 2) {
    content = <p>{searchIntroText(spaceName ?? slug)}</p>
  } else if (failed !== null) {
    content = <LoadFailed message={failed} onRetry={() => setAttempt(a => a + 1)} />
  } else if (current !== null) {
    content = resultsContent(words, current)
  } else if (answer !== null) {
    // The answer for these words has not arrived yet: the previous results stay.
    content = resultsContent(answer.q, answer.results)
  } else {
    // The words stand in the address or the field and no answer has ever
    // landed: the page waits for the first one, it does not say what it
    // would find before typing.
    content = <p className="page__empty">Loading...</p>
  }

  return (
    <section className="page search-page">
      <h1>Search</h1>
      <input
        type="search"
        className="search-page__field"
        aria-label="Search"
        placeholder="Tasks, comments, documents"
        maxLength={searchMaxQuery}
        value={query}
        onChange={e => onQueryChange(e.target.value)}
        autoFocus
      />
      {content}
      {viewingDoc !== null && <SearchDocumentViewer doc={viewingDoc} onClose={() => setViewingDoc(null)} />}
    </section>
  )
}

