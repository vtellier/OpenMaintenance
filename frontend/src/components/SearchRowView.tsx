import { Icon } from '@/components/icons'
import { documentViewUrl } from '@/lib/equipmentDocuments'
import { passageIsName } from '@/lib/search'
import type { SearchRow, SearchRowDocument } from '@/lib/search'

interface SearchRowViewProps {
  row: SearchRow
  /** Opens a document's image in the viewer. */
  onOpenDocument: (doc: SearchRowDocument) => void
}

/**
 * One row of the search results (doc/gui/search.md, "Results"): its picture,
 * its name, its equipment and the passage that matches, with the matched words
 * highlighted; a task's timing text or a past work's date on the right. When
 * the name itself matched, it shows once, highlighted in the title, without
 * the repeated passage line (passageIsName). The whole row opens what it
 * names; a document's row opens by its own rule
 * (doc/gui/photos.md, "Documents"). Shared by the Search page and the top bar
 * search box's panel.
 */
export function SearchRowView({ row, onOpenDocument }: SearchRowViewProps) {
  // The name matched: the passage reads as the name itself, so the title
  // carries the highlight and the repeated line under it is dropped.
  const nameMatched = passageIsName(row)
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
        <span className="list-row__title">
          {nameMatched
            ? row.passage.map((piece, i) => piece.match ? <mark key={i}>{piece.text}</mark> : piece.text)
            : row.name}
        </span>
        {row.equipmentLine !== '' && <span className="list-row__subtitle">{row.equipmentLine}</span>}
        {!nameMatched && (
          <span className="list-row__subtitle">
            {row.passage.map((piece, i) => piece.match ? <mark key={i}>{piece.text}</mark> : piece.text)}
          </span>
        )}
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
