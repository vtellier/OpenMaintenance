import { i18n } from '@lingui/core'
import { counted } from '@/lib/durationText'
import type { SearchItem, SearchPiece, SearchResults } from '@generated/api'
import { fromApiDate } from '@/lib/calendar-date'
import { formatCalendarDate } from '@/lib/locale'
import { isDecommissioned, outOfServiceSinceText } from '@/lib/decommissioning'
import { documentOpenKind } from '@/lib/equipmentDocuments'
import type { DocumentOpenKind } from '@/lib/equipmentDocuments'
import { spacePath } from '@/lib/spaceAddress'
import { timingText } from '@/lib/timingText'
import type { TimingColor, TimingInput } from '@/lib/timingText'

// The Search page `/s/:slug/search` and the top bar's search box
// (doc/gui/search.md): the words in the address, the texts of the empty and
// failed states, the rows of the four sections, and the box's `/` shortcut
// and Enter address. The API answers the passages already cut into pieces
// that mark the matched words, so no client works out positions in the text.
// Pages only render.

/** The four kinds of result, in the order of the spec's table. */
export type SearchKind = 'tasks' | 'equipments' | 'documents' | 'interventions'

/** The sections of a search answer, in the order of doc/gui/search.md, with their headings. */
export function searchKinds(): ReadonlyArray<{ kind: SearchKind, heading: string }> {
  return [
    { kind: 'tasks', heading: i18n._('Tasks') },
    { kind: 'equipments', heading: i18n._('equipment.list', {}, { message: 'Equipment' }) },
    { kind: 'documents', heading: i18n._('Documents') },
    { kind: 'interventions', heading: i18n._('Past work') },
  ]
}

/** The words the address holds (`?q=15W40`), '' when it holds none. */
export function searchQueryOf(search: string): string {
  return new URLSearchParams(search).get('q') ?? ''
}

/** The address of the Search page holding these words, so Back returns to the same results. */
export function searchHref(slug: string, q: string): string {
  const words = q.trim()
  return spacePath(slug, '/search') + (words === '' ? '' : '?q=' + encodeURIComponent(words))
}

/**
 * The address Enter in the top bar's search box opens the results on, or null
 * when the words are too short to search (doc/gui/search.md, "What it
 * searches": from 2 characters on), so Enter then does nothing.
 */
export function searchOpenHref(slug: string, q: string): string | null {
  const words = q.trim()
  return words.length < searchMinChars ? null : searchHref(slug, words)
}

/** The modifier keys of a key press, for `isSearchFocusKey`. */
export interface KeyModifiers {
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
}

/**
 * Whether a key press is the `/` shortcut that moves the focus to the top
 * bar's search box (doc/gui/search.md, "Where it is"): the key alone, with no
 * modifier held, outside any field being typed in — in a field, `/` types
 * into it instead — and while no dialog is open, which keeps its keys.
 */
export function isSearchFocusKey(key: string, modifiers: KeyModifiers, inField: boolean, dialogOpen: boolean): boolean {
  return key === '/' && !modifiers.ctrlKey && !modifiers.metaKey && !modifiers.altKey && !inField && !dialogOpen
}

/** What the page says before typing (doc/gui/search.md, "Results"). */
export function searchIntroText(spaceName: string): string {
  return i18n._('Finds everything written in {name}: names, descriptions, comments on past work and document names.', { name: spaceName })
}

/** What the page says when no row matches (doc/gui/search.md, "Results"). */
export function nothingFoundText(q: string): string {
  return i18n._('Nothing found for \u201C{q}\u201D. Text inside PDFs and photos isn\'t searched.', { q })
}

/** What the page says when the search itself failed. */
export function searchFailedText(): string {
  return i18n._('Could not search. Try again.')
}

/**
 * The most characters the API accepts in `q` (doc/gui/search.md, "API":
 * 400 over 100 characters). The fields cap the typing there, so the API
 * never answers 400 for too long a query.
 */
export const searchMaxQuery = 100

/**
 * The fewest characters a search runs from (doc/gui/search.md, "What it
 * searches": from 2 characters on; the API answers 400 below).
 */
export const searchMinChars = 2

/** The pause after the last key before the search runs (doc/gui/search.md, "Results": 200 ms). */
export const searchDebounceMs = 200

/** The button that opens a section's rows beyond the first twenty. */
export function showAllText(total: number): string {
  return i18n._('{count, plural, one {Show all {amount}} other {Show all {amount}}}', counted(total))
}

/** Whether no section of the answer holds a row. */
export function nothingFound(results: SearchResults): boolean {
  return searchKinds().every(({ kind }) => results[kind].total === 0)
}

/** The value on the right of a row: a task's timing text, a past work's date, a missing file's note. */
export interface SearchRowValue {
  text: string
  color?: TimingColor
}

/** A document's own on its row: what tapping it does (doc/gui/photos.md, "Documents"). */
export interface SearchRowDocument {
  url: string
  name: string
  openKind: DocumentOpenKind
}

/** One row of the results: what it shows and what opens it (doc/gui/search.md, "Results"). */
export interface SearchRow {
  kind: SearchKind
  key: string
  name: string
  /** The address the row opens; null on a document's row, which opens by its own rule. */
  href: string | null
  /** The line under the name: the row's equipment, with the out-of-service mark when it applies; empty on an in-service equipment's own row. */
  equipmentLine: string
  photoUrl: string | null
  icon: string | null
  /** A past work without a photo shows a check mark, never its equipment's picture. */
  checkMark: boolean
  /** The passage that matches, in pieces that mark the matched words. */
  passage: SearchPiece[]
  value: SearchRowValue | null
  document: SearchRowDocument | null
}

/** The due fields a task's row reads, as the answer gives them. */
function timingInputOf(item: SearchItem): TimingInput {
  return {
    dueStatus: item.dueStatus,
    dueTrigger: item.dueTrigger,
    dueInDays: item.dueInDays,
    dueInHours: item.dueInHours,
    // The same values the task answers give, named by the same backend enum.
    missing: item.missing as TimingInput['missing'],
    nextDueDate: fromApiDate(item.nextDueDate),
    nextDueHours: item.nextDueHours,
  }
}

/** One row of one section, from its item in the answer. */
export function searchRowOf(kind: SearchKind, item: SearchItem, slug: string): SearchRow {
  const decommissionedAt = fromApiDate(item.decommissionedAt)
  const outOfService = isDecommissioned({ decommissionedAt })
    ? outOfServiceSinceText({ decommissionedAt })
    : null
  const equipmentLine = kind === 'equipments'
    ? outOfService ?? ''
    : [item.equipmentName, outOfService]
      .filter((part): part is string => part != null && part !== '')
      .join(' · ')

  let href: string | null = null
  let value: SearchRowValue | null = null
  let document: SearchRowDocument | null = null
  if (kind === 'tasks' && item.id != null) href = spacePath(slug, '/tasks/' + item.id)
  if (kind === 'equipments' && item.id != null) href = spacePath(slug, '/equipments/' + item.id)
  if (kind === 'interventions' && item.id != null) href = spacePath(slug, '/history/' + item.id)
  if (kind === 'tasks') {
    const timing = timingText(timingInputOf(item))
    if (timing !== null) value = { text: timing.short, color: timing.color }
  }
  if (kind === 'interventions') {
    const date = fromApiDate(item.date)
    if (date != null) value = { text: formatCalendarDate(date) }
  }
  if (kind === 'documents') {
    const url = item.url ?? ''
    document = { url, name: item.name, openKind: documentOpenKind({ missing: item.fileMissing, mimeType: item.mimeType }) }
    if (item.fileMissing === true) value = { text: i18n._('File missing on the server') }
  }

  return {
    kind,
    key: kind + '-' + (item.id ?? item.url ?? item.name),
    name: item.name,
    href,
    equipmentLine,
    photoUrl: item.photoUrl ?? null,
    icon: item.icon ?? null,
    checkMark: kind === 'interventions' && item.photoUrl == null,
    passage: item.passage,
    value,
    document,
  }
}

/**
 * Whether the passage is the row's own name, so the row shows the name once
 * (doc/gui/search.md, "Results": a row shows its name and the passage that
 * matches): the API cuts the passage from the first of the row's texts that
 * holds a word, the name first, so a passage that reads exactly the name
 * means the name matched — the title then carries the highlight and the
 * repeated line under it is dropped. A passage cut from another field, or a
 * window of a name longer than the passage, keeps the line.
 */
export function passageIsName(row: SearchRow): boolean {
  return row.name !== '' && row.passage.map(piece => piece.text).join('') === row.name
}

/** One piece of a passage with its key, from passagePiecesOf. */
export interface SearchPieceView extends SearchPiece {
  key: string
}

/**
 * The pieces of a passage, each with a key stable across renders: its start
 * offset in the passage's text, which no other piece of the passage shares
 * (the API cuts contiguous, non-empty pieces, doc/gui/search.md, "API"). An
 * array index would reuse a piece's DOM when the words change under the same
 * row.
 */
export function passagePiecesOf(passage: SearchPiece[]): SearchPieceView[] {
  let offset = 0
  return passage.map(piece => {
    const view = { ...piece, key: String(offset) }
    offset += piece.text.length
    return view
  })
}

/** One section of the results, with its rows. */
export interface SearchSectionView {
  kind: SearchKind
  heading: string
  /** All the matching rows of the section, before the limit of twenty. */
  total: number
  rows: SearchRow[]
}

/**
 * The sections of an answer, in the spec's order, the empty ones left out.
 * `expanded` holds the rows of a section Show all opened, which replace the
 * first twenty the answer brought.
 */
export function searchSectionsOf(
  results: SearchResults,
  slug: string,
  expanded: Partial<Record<SearchKind, SearchItem[]>> = {},
): SearchSectionView[] {
  return searchKinds().map(({ kind, heading }) => {
    const section = results[kind]
    const items = expanded[kind] ?? section.items
    return { kind, heading, total: section.total, rows: items.map(item => searchRowOf(kind, item, slug)) }
  }).filter(section => section.total > 0)
}
