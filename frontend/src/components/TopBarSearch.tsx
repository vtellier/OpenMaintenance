import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { SearchApi } from '@generated/api'
import type { SearchResults } from '@generated/api'
import { apiConfig } from '@/api/config'
import { LoadFailed } from '@/components/LoadFailed'
import { SearchDocumentViewer } from '@/components/SearchDocumentViewer'
import { SearchRowView } from '@/components/SearchRowView'
import { apiToday } from '@/lib/calendar-date'
import {
  isSearchFocusKey, nothingFound, nothingFoundText, searchFailedText, searchHref, searchMaxQuery, searchOpenHref, searchSectionsOf,
  showAllText,
} from '@/lib/search'
import type { SearchRowDocument } from '@/lib/search'

const searchApi = new SearchApi(apiConfig)

/**
 * The search box of the top bar (doc/gui/search.md, "Where it is"; the top bar
 * of doc/gui/navigation.md, "Navigation pattern (responsive)"): the results
 * show in a panel under the box while typing, Enter opens them on the Search
 * page, and the `/` key moves the focus to the box. The search runs 200 ms
 * after the last key, from 2 characters on, and a late answer never replaces
 * the results of a newer search: each search counts itself, and only the
 * latest one sets state. The NavBar renders the box only with a current space.
 */
export function TopBarSearch({ slug }: { slug: string }) {
  const [query, setQuery] = useState('')
  // The last answer, with the words it answers, and the last failure.
  const [answer, setAnswer] = useState<{ q: string, results: SearchResults } | null>(null)
  const [failure, setFailure] = useState<{ q: string, message: string } | null>(null)
  // The panel shows while the box holds the focus.
  const [open, setOpen] = useState(false)
  const [viewingDoc, setViewingDoc] = useState<SearchRowDocument | null>(null)
  // Bumped by Try again in the failed panel, which runs the search again.
  const [attempt, setAttempt] = useState(0)
  const boxRef = useRef<HTMLInputElement>(null)
  // Two searches can overlap, and the older one's answer can land last: each
  // counts itself, and only the latest one sets state.
  const searches = useRef(0)

  const words = query.trim()

  useEffect(() => {
    // From 2 characters on (doc/gui/search.md, "What it searches").
    if (words.length < 2) return
    // The search runs 200 ms after the last key (doc/gui/search.md, "Results").
    const timer = setTimeout(() => {
      const call = ++searches.current
      searchApi.searchSpace({ slug, q: words, today: apiToday() }).then(
        results => {
          if (call !== searches.current) return
          setAnswer({ q: words, results })
          setFailure(null)
        },
        () => {
          if (call !== searches.current) return
          setFailure({ q: words, message: searchFailedText() })
        },
      )
    }, 200)
    return () => {
      clearTimeout(timer)
      // A search left in flight answers into the void: the counter has moved
      // on, so its answer is ignored.
      searches.current += 1
    }
  }, [slug, words, attempt])

  // The `/` key moves the focus to the box (doc/gui/search.md, "Where it is"),
  // at the top bar's width, where the box shows.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target
      const inField = target instanceof HTMLElement
        && (target.isContentEditable || target.closest('input, textarea, select, [contenteditable]') !== null)
      // A dialog keeps its keys: the shortcut stays out of its way.
      const dialogOpen = document.querySelector('[role="dialog"]') !== null
      if (!isSearchFocusKey(e.key, e, inField, dialogOpen)) return
      if (!window.matchMedia('(min-width: 1024px)').matches) return
      e.preventDefault()
      boxRef.current?.focus()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return
    // Fewer than 2 characters: there are no results to open.
    const href = searchOpenHref(slug, words)
    if (href !== null) window.location.assign(href)
  }

  // The content of an answer: its sections, or the words when nothing matched.
  function resultsContent(q: string, results: SearchResults): ReactNode {
    if (nothingFound(results)) return <p>{nothingFoundText(q)}</p>
    return searchSectionsOf(results, slug).map(section => (
      <section key={section.kind}>
        <h2>{section.heading}</h2>
        {section.rows.map(row => <SearchRowView key={row.key} row={row} onOpenDocument={setViewingDoc} />)}
        {section.rows.length < section.total && (
          // The panel holds the first twenty only: Show all opens the rest on
          // the Search page, whose address holds the words (doc/gui/search.md,
          // "Results").
          <a className="button button--secondary search-page__show-all" href={searchHref(slug, q)}>
            {showAllText(section.total)}
          </a>
        )}
      </section>
    ))
  }

  const current = answer !== null && answer.q === words ? answer.results : null
  const failed = failure !== null && failure.q === words ? failure.message : null

  let content: ReactNode = null
  if (failed !== null) content = <LoadFailed message={failed} onRetry={() => setAttempt(a => a + 1)} />
  else if (current !== null) content = resultsContent(words, current)
  else if (answer !== null) {
    // The answer for these words has not arrived yet: the previous results stay.
    content = resultsContent(answer.q, answer.results)
  }

  return (
    <div
      className="navbar__search"
      onFocus={() => setOpen(true)}
      onBlur={e => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false)
      }}
    >
      <input
        ref={boxRef}
        type="search"
        className="navbar__search-field"
        aria-label="Search"
        placeholder="Search tasks, comments, documents"
        maxLength={searchMaxQuery}
        value={query}
        onChange={e => setQuery(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {open && words.length >= 2 && content !== null && (
        // A mousedown in the panel must not move the focus: Safari blurs the
        // box with relatedTarget null on any mousedown, and the blur would
        // unmount the panel before the click lands on a result.
        <div className="navbar__search-panel" onMouseDown={e => e.preventDefault()}>{content}</div>
      )}
      {viewingDoc !== null && <SearchDocumentViewer doc={viewingDoc} onClose={() => setViewingDoc(null)} />}
    </div>
  )
}
