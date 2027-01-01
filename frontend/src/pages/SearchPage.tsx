import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { SearchApi } from '@generated/api'
import { Trans } from '@lingui/react/macro'
import { i18n } from '@lingui/core'
import type { SearchItem, SearchResults } from '@generated/api'
import { apiConfig } from '@/api/config'
import { LoadFailed } from '@/components/LoadFailed'
import { SearchDocumentViewer } from '@/components/SearchDocumentViewer'
import { SearchRowView } from '@/components/SearchRowView'
import { useSearch } from '@/hooks/useSearch'
import { apiToday } from '@/lib/calendar-date'
import {
  nothingFound, nothingFoundText, searchHref, searchIntroText,
  searchMaxQuery, searchMinChars, searchQueryOf, searchSectionsOf, showAllText,
} from '@/lib/search'
import type { SearchKind, SearchRowDocument } from '@/lib/search'

// Show all's own call, outside the hook's search: a section's rows, which a
// superseded search does not abort (the showAllCalls guard ignores its late
// answer instead).
const searchApi = new SearchApi(apiConfig)

/**
 * The Search page `/s/:slug/search` (doc/gui/search.md): the field with the
 * cursor in it, the words in the address so Back returns to the same results,
 * the results by kind with the highlighted passage, and every empty and
 * failed state. The search itself — the debounce, the abort of a superseded
 * search and the guard against a late answer — is useSearch's; Show all
 * fetches a section's rows outside it.
 */
export function SearchPage({ slug, spaceName }: { slug: string, spaceName: string | null }) {
  const [query, setQuery] = useState(() => searchQueryOf(window.location.search))
  // The rows of a section Show all opened, which replace its first twenty.
  const [expanded, setExpanded] = useState<Partial<Record<SearchKind, SearchItem[]>>>({})
  const [viewingDoc, setViewingDoc] = useState<SearchRowDocument | null>(null)
  // A Show all answer that lands after newer words were typed is ignored:
  // each Show all counts itself, and only the latest one sets state.
  const showAllCalls = useRef(0)

  const words = query.trim()
  // The search itself: the debounce, the abort of a superseded search and
  // the guard against a late answer (doc/gui/search.md, "Results").
  const { answer, failure, retry } = useSearch(slug, words)

  // New words: the sections Show all opened belong to the old ones, and a
  // Show all left in flight answers into the void.
  useEffect(() => {
    setExpanded({})
    showAllCalls.current += 1
  }, [slug, words])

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
  if (words.length < searchMinChars) {
    content = <p>{searchIntroText(spaceName ?? slug)}</p>
  } else if (failed !== null) {
    content = <LoadFailed message={failed} onRetry={retry} />
  } else if (current !== null) {
    content = resultsContent(words, current)
  } else if (answer !== null) {
    // The answer for these words has not arrived yet: the previous results stay.
    content = resultsContent(answer.q, answer.results)
  } else {
    // The words stand in the address or the field and no answer has ever
    // landed: the page waits for the first one, it does not say what it
    // would find before typing.
    content = <p className="page__empty"><Trans id="Loading...">Loading...</Trans></p>
  }

  return (
    <section className="page search-page">
      <h1><Trans id="Search">Search</Trans></h1>
      <input
        type="search"
        className="search-page__field"
        aria-label={i18n._('Search')}
        placeholder={i18n._('Tasks, comments, documents')}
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

