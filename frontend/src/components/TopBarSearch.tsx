import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { SearchResults } from '@generated/api'
import { i18n } from '@lingui/core'
import { LoadFailed } from '@/components/LoadFailed'
import { SearchDocumentViewer } from '@/components/SearchDocumentViewer'
import { SearchRowView } from '@/components/SearchRowView'
import { useSearch } from '@/hooks/useSearch'
import {
  isSearchFocusKey, nothingFound, nothingFoundText, searchHref, searchMaxQuery, searchMinChars, searchOpenHref, searchSectionsOf,
  showAllText,
} from '@/lib/search'
import type { SearchRowDocument } from '@/lib/search'
import { TOUR_TARGET } from '@/lib/tour'

/**
 * The search box of the top bar (doc/gui/search.md, "Where it is"; the top bar
 * of doc/gui/navigation.md, "Navigation pattern (responsive)"): the results
 * show in a panel under the box while typing, Enter opens them on the Search
 * page, and the `/` key moves the focus to the box. The search itself — the
 * debounce, the abort of a superseded search and the guard against a late
 * answer — is useSearch's. The NavBar renders the box only with a current
 * space.
 */
export function TopBarSearch({ slug }: { slug: string }) {
  const [query, setQuery] = useState('')
  // The panel shows while the box holds the focus.
  const [open, setOpen] = useState(false)
  const [viewingDoc, setViewingDoc] = useState<SearchRowDocument | null>(null)
  const boxRef = useRef<HTMLInputElement>(null)

  const words = query.trim()
  // The search itself: the debounce, the abort of a superseded search and
  // the guard against a late answer (doc/gui/search.md, "Results").
  const { answer, failure, retry } = useSearch(slug, words)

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
  if (failed !== null) content = <LoadFailed message={failed} onRetry={retry} />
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
        aria-label={i18n._('Search')}
        placeholder={i18n._('Search tasks, comments, documents')}
        maxLength={searchMaxQuery}
        data-tour={TOUR_TARGET.searchBox}
        value={query}
        onChange={e => setQuery(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {open && words.length >= searchMinChars && content !== null && (
        // A mousedown in the panel must not move the focus: Safari blurs the
        // box with relatedTarget null on any mousedown, and the blur would
        // unmount the panel before the click lands on a result.
        <div className="navbar__search-panel" onMouseDown={e => e.preventDefault()}>{content}</div>
      )}
      {viewingDoc !== null && <SearchDocumentViewer doc={viewingDoc} onClose={() => setViewingDoc(null)} />}
    </div>
  )
}
