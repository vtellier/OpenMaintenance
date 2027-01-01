import { codedRefusal, extractErrorMessage, formatFileSize } from '@/lib/format'
import { formatTimestampDate, Timestamp } from '@/lib/timestamp'
import { withQuery } from '@/lib/url'
import { signedOutOr } from '@/lib/writeFailure'

// An equipment's Documents (doc/gui/photos.md, "Documents"): what a row says,
// what tapping it does, and the upload and the delete.

type DocumentMetaFile = { size?: number; uploadedAt?: Timestamp; missing?: boolean; mimeType?: string; originalName?: string }

/** The types the app names as they are; any other file is named by its extension. */
const KNOWN_TYPES: Record<string, string> = {
  'application/pdf': 'PDF',
  'image/jpeg': 'JPEG',
  'image/png': 'PNG',
  'image/webp': 'WebP',
  'image/gif': 'GIF',
}

/** The image types a document opens as in the viewer, the four photo types. */
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']

/**
 * The class of a row's size and date line: marked when the file is gone from
 * the server (#122).
 */
export function documentMetaClassName(file: Pick<DocumentMetaFile, 'missing'>): string {
  return file.missing ? 'doc-row__meta doc-row__meta--missing' : 'doc-row__meta'
}

/**
 * The name of a file's type, "PDF" or "JPEG" for the types the app knows,
 * otherwise the file's extension uppercased, otherwise "File" (#320).
 */
export function documentTypeLabel(mimeType: string | undefined, originalName: string | undefined): string {
  if (mimeType != null && KNOWN_TYPES[mimeType] != null) return KNOWN_TYPES[mimeType]
  const dot = originalName?.lastIndexOf('.') ?? -1
  if (originalName != null && dot > 0 && dot < originalName.length - 1) return originalName.slice(dot + 1).toUpperCase()
  return 'File'
}

/**
 * A row's type, size and upload date, "PDF · 2.0 KB · 1 Nov", with the middle
 * dot the screen's other inline separators use ("Done on 24 Apr · one-off
 * repair"). A file gone from the server reads "File missing on the server" in
 * place of its size (#122, #320): its size is 0.
 */
export function documentMetaText(file: DocumentMetaFile): string {
  const size = file.missing ? 'File missing on the server' : formatFileSize(file.size)
  return [documentTypeLabel(file.mimeType, file.originalName), size, formatTimestampDate(file.uploadedAt)].join(' · ')
}

/** What tapping a document's row does (doc/gui/photos.md, "Documents"). */
export type DocumentOpenKind = 'none' | 'pdf' | 'image' | 'download'

/**
 * What tapping a row does: a PDF opens in the browser, an image opens in the
 * viewer, any other file downloads, and a file gone from the server does not
 * open (#320). The type is the server's sniffed one, so a .pdf that is not
 * really a PDF downloads like any other file.
 */
export function documentOpenKind(file: Pick<DocumentMetaFile, 'missing' | 'mimeType'>): DocumentOpenKind {
  if (file.missing) return 'none'
  if (file.mimeType === 'application/pdf') return 'pdf'
  if (file.mimeType != null && IMAGE_TYPES.includes(file.mimeType)) return 'image'
  return 'download'
}

/**
 * The word on the right of a row that opens: "Open" for what opens — a PDF in
 * the browser, an image in the viewer — and nothing for a file that downloads
 * or is gone from the server (doc/gui/photos.md, "Documents"; #357).
 */
export function documentOpenLabel(file: Pick<DocumentMetaFile, 'missing' | 'mimeType'>): string | null {
  const kind = documentOpenKind(file)
  return kind === 'pdf' || kind === 'image' ? 'Open' : null
}

/**
 * The address that serves a document inline, to open it in the browser
 * (doc/file-storage.md, "Opening a document in the browser"). The server
 * answers inline only for a PDF or one of the four photo types; any other
 * file stays a download, whatever the parameter.
 */
export function documentViewUrl(url: string): string {
  return withQuery(url, 'view', '1')
}

/** The question a document's delete asks, with the file's name (#320). */
export function deleteDocumentQuestion(originalName: string): string {
  return `Delete ${originalName}? This can't be undone.`
}

/**
 * What "Add a document" says while its file uploads: the percentage sent,
 * once it is known.
 */
export function addingDocumentText(progress: { sent: number; total: number } | null): string {
  if (progress == null || progress.total <= 0) return 'Adding...'
  return `Adding ${Math.floor((progress.sent * 100) / progress.total)}%...`
}

/** The part of the generated EquipmentApi a document is uploaded through. */
export interface DocumentUploader {
  uploadEquipmentFile(req: { equipmentId: number, file: Blob }): Promise<unknown>
}

/** The part of the generated EquipmentApi a document is deleted through. */
export interface DocumentDeleter {
  deleteEquipmentFile(req: { equipmentId: number, filename: string }): Promise<unknown>
}

/**
 * Uploads one document to the equipment. Resolves to null once saved, or to
 * the reason the backend gives for refusing it ("file exceeds the 50 MB
 * limit"); "Could not add the document" when it gives none (#119, #320).
 */
export async function uploadDocument(equipmentId: number, file: Blob, api: DocumentUploader): Promise<string | null> {
  try {
    await api.uploadEquipmentFile({ equipmentId, file })
    return null
  } catch (err: unknown) {
    return extractErrorMessage(err, 'Could not add the document')
  }
}

/**
 * Deletes one document, by its stored file name. Resolves to null on
 * success, or to the message to show: the refusal when it carries a code,
 * "Failed to delete document" otherwise, or that the browser is signed out.
 */
export async function deleteDocument(equipmentId: number, filename: string, api: DocumentDeleter): Promise<string | null> {
  try {
    await api.deleteEquipmentFile({ equipmentId, filename })
    return null
  } catch (err: unknown) {
    return signedOutOr(err, await codedRefusal(err) ?? 'Failed to delete document')
  }
}
