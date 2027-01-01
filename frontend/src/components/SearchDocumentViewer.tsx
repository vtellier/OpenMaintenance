import { i18n } from '@lingui/core'
import { PhotoViewer } from '@/components/PhotoViewer'
import { documentViewUrl } from '@/lib/equipmentDocuments'
import type { SearchRowDocument } from '@/lib/search'

/**
 * The viewer a document's row of the search results opens its image in
 * (doc/gui/photos.md, "Documents"): the same viewer the equipment's documents
 * open, with the file's Download. Shared by the Search page and the top bar
 * search box's panel.
 */
export function SearchDocumentViewer({ doc, onClose }: { doc: SearchRowDocument, onClose: () => void }) {
  return (
    <PhotoViewer
      images={[{
        name: doc.url.split('/').pop() ?? doc.name,
        url: documentViewUrl(doc.url),
        originalName: doc.name,
      }]}
      index={0}
      onIndexChange={() => {}}
      onClose={onClose}
      menuItems={[{ label: i18n._('Download'), href: doc.url, download: doc.name }]}
    />
  )
}
