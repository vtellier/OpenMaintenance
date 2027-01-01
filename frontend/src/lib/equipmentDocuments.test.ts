import { afterEach, describe, expect, it, vi } from 'vitest'
import { ResponseError } from '@generated/api/runtime'
import {
  addingDocumentText,
  deleteDocument, DocumentDeleter, deleteDocumentQuestion, documentMetaClassName, documentMetaText, documentOpenKind,
  documentOpenLabel, DocumentUploader, documentTypeLabel, documentViewUrl, uploadDocument,
} from '@/lib/equipmentDocuments'

// An equipment's Documents tab (doc/gui/photos.md, "Documents").

const refused = (error: string, status: number) => new ResponseError(new Response(JSON.stringify({ error }), { status }))
// Noon, local time: the same day in every timezone the tests run in.
const uploadedAt = new Date(2026, 10, 1, 12).toISOString()

afterEach(() => {
  vi.useRealTimers()
})

describe('documentMetaClassName', () => {
  it('marks a file missing on the server (#122)', () => {
    expect(documentMetaClassName({ missing: true })).toBe('doc-row__meta doc-row__meta--missing')
  })

  it('leaves a file on the server plain', () => {
    expect(documentMetaClassName({ missing: false })).toBe('doc-row__meta')
    expect(documentMetaClassName({})).toBe('doc-row__meta')
  })
})

describe('documentTypeLabel', () => {
  it('names the types the app knows (#320)', () => {
    expect(documentTypeLabel('application/pdf', 'manual.pdf')).toBe('PDF')
    expect(documentTypeLabel('image/jpeg', 'photo.jpg')).toBe('JPEG')
    expect(documentTypeLabel('image/png', 'photo.png')).toBe('PNG')
    expect(documentTypeLabel('image/webp', 'photo.webp')).toBe('WebP')
    expect(documentTypeLabel('image/gif', 'photo.gif')).toBe('GIF')
  })

  it('falls back to the file\'s extension, uppercased (#320)', () => {
    expect(documentTypeLabel('application/octet-stream', 'notes.txt')).toBe('TXT')
    expect(documentTypeLabel('text/plain', 'notes.txt')).toBe('TXT')
  })

  it('says "File" when there is no type to name (#320)', () => {
    expect(documentTypeLabel('application/octet-stream', 'no-extension')).toBe('File')
    expect(documentTypeLabel(undefined, undefined)).toBe('File')
  })
})

describe('documentMetaText', () => {
  it("reads the file's type, size and upload date (#320, #357)", () => {
    // Noon on 24 December 2026, local time: the upload is of the same year.
    vi.useFakeTimers({ now: new Date(2026, 11, 24, 12) })
    expect(documentMetaText({ size: 2048, uploadedAt, missing: false, mimeType: 'application/pdf', originalName: 'manual.pdf' })).toBe('PDF · 2.0\u00a0KB · Nov 1')
    expect(documentMetaText({ size: 25, uploadedAt, missing: false, mimeType: 'text/plain', originalName: 'notes.txt' })).toBe('TXT · 25\u00a0B · Nov 1')
  })

  it('says a missing file is missing, in place of its size, never "0 B" (#122, #320)', () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 24, 12) })
    expect(documentMetaText({ size: 0, uploadedAt, missing: true, mimeType: 'application/pdf', originalName: 'manual.pdf' }))
      .toBe('PDF · File missing on the server · Nov 1')
  })
})

describe('documentOpenKind', () => {
  it('opens a PDF in the browser (#320)', () => {
    expect(documentOpenKind({ missing: false, mimeType: 'application/pdf' })).toBe('pdf')
  })

  it('opens an image in the viewer (#320)', () => {
    expect(documentOpenKind({ missing: false, mimeType: 'image/png' })).toBe('image')
    expect(documentOpenKind({ missing: false, mimeType: 'image/jpeg' })).toBe('image')
  })

  it('downloads any other file (#320)', () => {
    expect(documentOpenKind({ missing: false, mimeType: 'text/plain' })).toBe('download')
    expect(documentOpenKind({ missing: false, mimeType: 'application/octet-stream' })).toBe('download')
  })

  it('does not open a file missing on the server (#320)', () => {
    expect(documentOpenKind({ missing: true, mimeType: 'application/pdf' })).toBe('none')
    expect(documentOpenKind({ missing: true, mimeType: 'image/png' })).toBe('none')
  })
})

describe('documentOpenLabel', () => {
  it('says Open for what opens: a PDF and an image (#357)', () => {
    expect(documentOpenLabel({ missing: false, mimeType: 'application/pdf' })).toBe('Open')
    expect(documentOpenLabel({ missing: false, mimeType: 'image/png' })).toBe('Open')
  })

  it('says nothing for a file that downloads or is gone from the server (#357)', () => {
    expect(documentOpenLabel({ missing: false, mimeType: 'text/plain' })).toBeNull()
    expect(documentOpenLabel({ missing: true, mimeType: 'application/pdf' })).toBeNull()
  })
})

describe('documentViewUrl', () => {
  it('asks the server to serve the document inline, to open it in the browser (#320)', () => {
    expect(documentViewUrl('/api/equipments/7/files/abc.pdf')).toBe('/api/equipments/7/files/abc.pdf?view=1')
  })

  it('adds the parameter to an address that already carries a query', () => {
    expect(documentViewUrl('/api/equipments/7/files/abc.pdf?x=1')).toBe('/api/equipments/7/files/abc.pdf?x=1&view=1')
  })
})

describe('deleteDocumentQuestion', () => {
  it('names the file and says it can\'t be undone (#320)', () => {
    expect(deleteDocumentQuestion('Engine manual.pdf')).toBe('Delete Engine manual.pdf? This can\'t be undone.')
  })
})

describe('uploadDocument', () => {
  function fakeApi(failure?: Error) {
    const calls: { equipmentId: number, file: Blob }[] = []
    const api: DocumentUploader = {
      async uploadEquipmentFile(req) {
        calls.push(req)
        if (failure) throw failure
      },
    }
    return { api, calls }
  }
  const file = new Blob(['%PDF-1.4'])

  it('uploads the file to the equipment, and resolves to null', async () => {
    const { api, calls } = fakeApi()

    expect(await uploadDocument(7, file, api)).toBeNull()
    expect(calls).toEqual([{ equipmentId: 7, file }])
  })

  it('resolves to the reason the backend gives for a refusal (#119)', async () => {
    expect(await uploadDocument(7, file, fakeApi(refused('file exceeds the 50 MB limit', 413)).api)).toBe('file exceeds the 50 MB limit')
  })

  it('resolves to "Could not add the document" without a reason (#320)', async () => {
    expect(await uploadDocument(7, file, fakeApi(new Error('network')).api)).toBe('Could not add the document')
  })
})

describe('deleteDocument', () => {
  function fakeApi(failure?: Error) {
    const calls: { equipmentId: number, filename: string }[] = []
    const api: DocumentDeleter = {
      async deleteEquipmentFile(req) {
        calls.push(req)
        if (failure) throw failure
      },
    }
    return { api, calls }
  }

  it('deletes the document by its stored name, and resolves to null', async () => {
    const { api, calls } = fakeApi()

    expect(await deleteDocument(7, 'abc.pdf', api)).toBeNull()
    expect(calls).toEqual([{ equipmentId: 7, filename: 'abc.pdf' }])
  })

  it('resolves to "Failed to delete document", whatever the backend says', async () => {
    expect(await deleteDocument(7, 'abc.pdf', fakeApi(refused('file not found', 404)).api)).toBe('Failed to delete document')
  })
})

describe('addingDocumentText', () => {
  it('says "Adding..." until the size sent is known', () => {
    expect(addingDocumentText(null)).toBe('Adding...')
    expect(addingDocumentText({ sent: 0, total: 0 })).toBe('Adding...')
  })

  it('gives the percentage sent', () => {
    expect(addingDocumentText({ sent: 0, total: 200 })).toBe('Adding 0%...')
    expect(addingDocumentText({ sent: 85, total: 200 })).toBe('Adding 42%...')
    expect(addingDocumentText({ sent: 200, total: 200 })).toBe('Adding 100%...')
  })
})
