import { i18n } from '@lingui/core'
import { Icon } from '@/components/icons'
import { MoreMenu } from '@/components/MoreMenu'
import { documentMetaClassName, documentMetaText, documentOpenKind, documentOpenLabel, documentViewUrl } from '@/lib/equipmentDocuments'
import type { MenuItem } from '@/lib/menuItems'
import type { FileRow } from '@/lib/rows'

interface DocumentRowProps {
  file: FileRow
  /** Opens the file's image in the viewer. */
  onOpen: () => void
  /** When given, the row's ⋯ also holds Delete: the equipment page. */
  onDelete?: () => void
}

/**
 * One document's row (doc/gui/photos.md, "Documents"): the common list row
 * (doc/gui/design.md, "Common parts") — a file icon on a sky tile, the name,
 * its type, size and date, and Open on the right for what opens. Tapping the
 * row opens the file: a PDF in the browser, an image in the viewer, any other
 * file downloads, a file gone from the server does not open. The ⋯ holds
 * Download on the task and equipment pages, and Delete on the equipment page
 * only.
 */
export function DocumentRow({ file, onOpen, onDelete }: DocumentRowProps) {
  const kind = documentOpenKind(file)
  const openLabel = documentOpenLabel(file)
  const content = (
    <>
      <span className="list-row__thumb doc-row__thumb"><Icon name="file" /></span>
      <span className="list-row__text">
        <span className="list-row__title">{file.originalName}</span>
        <span className={documentMetaClassName(file)}>{documentMetaText(file)}</span>
      </span>
      {openLabel !== null && <span className="list-row__value doc-row__value">{openLabel}</span>}
    </>
  )
  const menuItems: MenuItem[] = [
    ...(!file.missing ? [{ label: i18n._('Download'), href: file.url, download: file.originalName }] : []),
    ...(onDelete != null ? [{ label: i18n._('Delete'), danger: true, onSelect: onDelete }] : []),
  ]
  return (
    <div className="list-row doc-row">
      {/* The row but its ⋯ opens the file: a link for a PDF or a download, a
          button for an image (the viewer), a plain block for a file missing
          on the server. */}
      {kind === 'pdf' && <a className="doc-row__open" href={documentViewUrl(file.url)} target="_blank" rel="noopener noreferrer">{content}</a>}
      {kind === 'image' && <button type="button" className="doc-row__open" onClick={onOpen}>{content}</button>}
      {kind === 'download' && <a className="doc-row__open" href={file.url} download={file.originalName}>{content}</a>}
      {kind === 'none' && <div className="doc-row__open">{content}</div>}
      {menuItems.length > 0 && <MoreMenu label={i18n._('More actions for {name}', { name: file.originalName })} items={menuItems} />}
    </div>
  )
}
