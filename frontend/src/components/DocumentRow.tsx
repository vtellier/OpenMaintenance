import { MoreMenu } from '@/components/MoreMenu'
import { documentMetaClassName, documentMetaText, documentOpenKind, documentViewUrl } from '@/lib/equipmentDocuments'
import type { MenuItem } from '@/lib/menuItems'
import type { FileRow } from '@/lib/rows'

interface DocumentRowProps {
  file: FileRow
  /** Opens the file's image in the viewer. */
  onOpen: () => void
  /** When given, the row's ⋯ holds Download and Delete; without it, none. */
  onDelete?: () => void
}

/**
 * One document's row (doc/gui/photos.md, "Documents"): what tapping it does —
 * a PDF opens in the browser, an image in the viewer, any other file
 * downloads, a file gone from the server does not open — its name, type, size
 * and date, and its ⋯ menu.
 */
export function DocumentRow({ file, onOpen, onDelete }: DocumentRowProps) {
  const kind = documentOpenKind(file)
  const info = (
    <span className="doc-row__info">
      <span className="doc-row__name">{file.originalName}</span>
      <span className={documentMetaClassName(file)}>{documentMetaText(file)}</span>
    </span>
  )
  const menuItems: MenuItem[] = onDelete
    ? [
      ...(!file.missing ? [{ label: 'Download', href: file.url, download: file.originalName }] : []),
      { label: 'Delete', danger: true, onSelect: onDelete },
    ]
    : []
  return (
    <div className="doc-row">
      {kind === 'pdf' && <a className="doc-row__open" href={documentViewUrl(file.url)} target="_blank" rel="noopener noreferrer">{info}</a>}
      {kind === 'image' && <button type="button" className="doc-row__open" onClick={onOpen}>{info}</button>}
      {kind === 'download' && <a className="doc-row__open" href={file.url} download={file.originalName}>{info}</a>}
      {kind === 'none' && <div className="doc-row__open">{info}</div>}
      {menuItems.length > 0 && <MoreMenu label={`More actions for ${file.originalName}`} items={menuItems} />}
    </div>
  )
}
