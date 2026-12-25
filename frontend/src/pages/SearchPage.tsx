import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { SearchApi } from '@generated/api'
import type { SearchItem, SearchResults } from '@generated/api'
import { apiConfig } from '@/api/config'
import { LoadFailed } from '@/components/LoadFailed'
import { PhotoViewer } from '@/components/PhotoViewer'
import { Icon } from '@/components/icons'
import { apiToday } from '@/lib/calendar-date'
import { documentViewUrl } from '@/lib/equipmentDocuments'
import {
  nothingFound, nothingFoundText, searchFailedText, searchHref, searchIntroText,
  searchQueryOf, searchSectionsOf, showAllText,
} from '@/lib/search'
import type { SearchKind, SearchRow, SearchRowDocument } from '@/lib/search'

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
    const call = ++showAllCalls.current
    const q = words
    try {
      const results = await searchApi.searchSpace({ slug, q, today: apiToday(), section: kind })
      if (call !== showAllCalls.current) return
      setExpanded(previous => ({ ...previous, [kind]: results[kind].items }))
    } catch {
      if (call !== showAllCalls.current) return
      setFailure({ q, message: searchFailedText() })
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
    content = <p>{searchIntroText(spaceName ?? slug)}</p>
  }

  return (
    <section className="page search-page">
      <h1>Search</h1>
      <input
        type="search"
        className="search-page__field"
        aria-label="Search"
        placeholder="Tasks, comments, documents"
        value={query}
        onChange={e => onQueryChange(e.target.value)}
        autoFocus
      />
      {content}
      {viewingDoc !== null && (
        <PhotoViewer
          images={[{
            name: viewingDoc.url.split('/').pop() ?? viewingDoc.name,
            url: documentViewUrl(viewingDoc.url),
            originalName: viewingDoc.name,
          }]}
          index={0}
          onIndexChange={() => {}}
          onClose={() => setViewingDoc(null)}
          menuItems={[{ label: 'Download', href: viewingDoc.url, download: viewingDoc.name }]}
        />
      )}
    </section>
  )
}

interface SearchRowViewProps {
  row: SearchRow
  /** Opens a document's image in the viewer. */
  onOpenDocument: (doc: SearchRowDocument) => void
}

/**
 * One row of the results (doc/gui/search.md, "Results"): its picture, its
 * name, its equipment and the passage that matches, with the matched words
 * highlighted; a task's timing text or a past work's date on the right. The
 * whole row opens what it names; a document's row opens by its own rule
 * (doc/gui/photos.md, "Documents").
 */
function SearchRowView({ row, onOpenDocument }: SearchRowViewProps) {
  const thumbnail = row.photoUrl !== null
    ? <img src={row.photoUrl} alt="" />
    : row.icon !== null && row.icon !== ''
      ? <span className="list-row__emoji" aria-hidden="true">{row.icon}</span>
      : row.checkMark
        ? <Icon name="check" size={24} />
        : null
  const body = (
    <>
      {thumbnail !== null && <span className="list-row__thumb">{thumbnail}</span>}
      <span className="list-row__text">
        <span className="list-row__title">{row.name}</span>
        {row.equipmentLine !== '' && <span className="list-row__subtitle">{row.equipmentLine}</span>}
        <span className="list-row__subtitle">
          {row.passage.map((piece, i) => piece.match ? <mark key={i}>{piece.text}</mark> : piece.text)}
        </span>
      </span>
      {row.value !== null && (
        <span className={'list-row__value' + (row.value.color != null ? ' text-' + row.value.color : '')}>{row.value.text}</span>
      )}
    </>
  )

  if (row.document !== null) {
    const doc = row.document
    if (doc.openKind === 'pdf') {
      return <a className="list-row" href={documentViewUrl(doc.url)} target="_blank" rel="noopener noreferrer">{body}</a>
    }
    if (doc.openKind === 'image') {
      return <button type="button" className="list-row search-page__row-button" onClick={() => onOpenDocument(doc)}>{body}</button>
    }
    if (doc.openKind === 'download') {
      return <a className="list-row" href={doc.url} download={doc.name}>{body}</a>
    }
    return <div className="list-row">{body}</div>
  }
  if (row.href === null) return <div className="list-row">{body}</div>
  return <a className="list-row" href={row.href}>{body}</a>
}
