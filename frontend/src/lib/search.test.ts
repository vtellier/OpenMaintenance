import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import type { SearchItem, SearchResults } from '@generated/api'
import {
  searchKinds, isSearchFocusKey, nothingFound, nothingFoundText, passageIsName, passagePiecesOf, searchDebounceMs, searchFailedText, searchHref,
  searchIntroText, searchMaxQuery, searchMinChars, searchOpenHref, searchQueryOf, searchRowOf, searchSectionsOf, showAllText,
} from '@/lib/search'

// The Search page's and the top bar search box's rules (doc/gui/search.md,
// "Where it is" and "Results"). Issue #326, slices 1 and 2.

const item = (extra: Partial<SearchItem> = {}): SearchItem => ({ name: 'Row', passage: [], ...extra })

const results = (extra: Partial<SearchResults> = {}): SearchResults => ({
  tasks: { total: 0, items: [] },
  equipments: { total: 0, items: [] },
  documents: { total: 0, items: [] },
  interventions: { total: 0, items: [] },
  ...extra,
})

describe('the words in the address', () => {
  it('reads q from the query string, empty when absent', () => {
    expect(searchQueryOf('?q=15W40')).toBe('15W40')
    expect(searchQueryOf('?q=helice+winch')).toBe('helice winch')
    expect(searchQueryOf('')).toBe('')
    expect(searchQueryOf('?today=2025-01-01')).toBe('')
  })

  it('builds the address that holds the words, without a query when there are none', () => {
    expect(searchHref('my-space', '15W40')).toBe('/s/my-space/search?q=15W40')
    expect(searchHref('my-space', '  helice  ')).toBe('/s/my-space/search?q=helice')
    expect(searchHref('my-space', '')).toBe('/s/my-space/search')
    expect(searchHref('my-space', 'a b')).toBe('/s/my-space/search?q=a%20b')
  })
})

describe('the texts of the empty and failed states', () => {
  it('says what the search finds before typing', () => {
    expect(searchIntroText('My space')).toBe('Finds everything written in My space: names, descriptions, comments on past work and document names.')
  })

  it('names the words when nothing is found', () => {
    expect(nothingFoundText('gaskett')).toBe('Nothing found for \u201Cgaskett\u201D. Text inside PDFs and photos isn\'t searched.')
  })

  it('says when the search failed', () => {
    expect(searchFailedText()).toBe('Could not search. Try again.')
  })

  it('caps the words at the 100 characters the API accepts', () => {
    expect(searchMaxQuery).toBe(100)
  })

  it('runs from 2 characters on, 200 ms after the last key', () => {
    expect(searchMinChars).toBe(2)
    expect(searchDebounceMs).toBe(200)
  })

  it('names the total on the Show all button', () => {
    expect(showAllText(34)).toBe('Show all 34')
  })
})

describe('nothingFound', () => {
  it('is true when no section holds a row', () => {
    expect(nothingFound(results())).toBe(true)
  })

  it('is false as soon as one section holds a row', () => {
    expect(nothingFound(results({ tasks: { total: 1, items: [item()] } }))).toBe(false)
  })
})

describe('searchRowOf', () => {
  it('a task row opens the task page and shows its timing text', () => {
    const row = searchRowOf('tasks', item({
      id: 7,
      name: 'Oil change',
      equipmentId: 3,
      equipmentName: 'Engine',
      dueStatus: 'incomplete',
      missing: ['date_baseline'],
      passage: [{ text: 'Oil ', match: false }, { text: 'change', match: true }],
    }), 'my-space')
    expect(row.href).toBe('/s/my-space/tasks/7')
    expect(row.key).toBe('tasks-7')
    expect(row.equipmentLine).toBe('Engine')
    expect(row.value).toEqual({ text: 'May be overdue', color: 'warning' })
    expect(row.passage).toEqual([{ text: 'Oil ', match: false }, { text: 'change', match: true }])
    expect(row.document).toBeNull()
    expect(row.checkMark).toBe(false)
  })

  it('a task row of an out-of-service equipment carries the mark', () => {
    const row = searchRowOf('tasks', item({
      id: 7, name: 'Hull check', equipmentName: 'Old dinghy', decommissionedAt: new Date('2024-03-03T00:00:00Z'),
    }), 'my-space')
    expect(row.equipmentLine).toBe('Old dinghy · Out of service since Mar 3, 2024')
    expect(row.value).toBeNull()
  })

  it('an equipment row opens the equipment page and marks an out-of-service one', () => {
    const inService = searchRowOf('equipments', item({ id: 3, name: 'Engine', icon: 'gear' }), 'my-space')
    expect(inService.href).toBe('/s/my-space/equipments/3')
    expect(inService.equipmentLine).toBe('')
    expect(inService.icon).toBe('gear')

    const out = searchRowOf('equipments', item({ id: 4, name: 'Old dinghy', decommissionedAt: new Date('2024-03-03T00:00:00Z') }), 'my-space')
    expect(out.equipmentLine).toBe('Out of service since Mar 3, 2024')
  })

  it('a past work row opens the past-work page, shows its date and a check mark without a photo', () => {
    const row = searchRowOf('interventions', item({
      id: 9, name: 'Oil change', equipmentName: 'Engine', date: new Date('2024-03-03T00:00:00Z'),
    }), 'my-space')
    expect(row.href).toBe('/s/my-space/history/9')
    expect(row.value).toEqual({ text: 'Mar 3, 2024' })
    expect(row.checkMark).toBe(true)

    const withPhoto = searchRowOf('interventions', item({ id: 9, name: 'Oil change', date: new Date('2024-03-03T00:00:00Z'), photoUrl: '/api/x.jpg' }), 'my-space')
    expect(withPhoto.checkMark).toBe(false)
  })

  it('a document row opens by its own rule, and a missing file does not open', () => {
    const pdf = searchRowOf('documents', item({
      url: '/api/equipments/3/files/abc.pdf', name: 'manual.pdf', equipmentName: 'Engine', mimeType: 'application/pdf',
    }), 'my-space')
    expect(pdf.href).toBeNull()
    expect(pdf.key).toBe('documents-/api/equipments/3/files/abc.pdf')
    expect(pdf.document).toEqual({ url: '/api/equipments/3/files/abc.pdf', name: 'manual.pdf', openKind: 'pdf' })
    expect(pdf.value).toBeNull()

    const image = searchRowOf('documents', item({ url: '/u', name: 'photo.png', mimeType: 'image/png' }), 'my-space')
    expect(image.document?.openKind).toBe('image')

    const other = searchRowOf('documents', item({ url: '/u', name: 'notes.txt', mimeType: 'text/plain' }), 'my-space')
    expect(other.document?.openKind).toBe('download')

    const missing = searchRowOf('documents', item({ url: '/u', name: 'gone.pdf', mimeType: 'application/pdf', fileMissing: true }), 'my-space')
    expect(missing.document?.openKind).toBe('none')
    expect(missing.value).toEqual({ text: 'File missing on the server' })
  })
})

describe('searchSectionsOf', () => {
  it('lists the four sections in the spec\'s order, with their headings, and skips the empty ones', () => {
    expect(searchKinds().map(k => k.heading)).toEqual(['Tasks', 'Equipment', 'Documents', 'Past work'])
    const sections = searchSectionsOf(results({
      tasks: { total: 1, items: [item({ id: 1, name: 'T' })] },
      interventions: { total: 2, items: [item({ id: 2, name: 'P', date: new Date('2024-03-03T00:00:00Z') })] },
    }), 'my-space')
    expect(sections.map(s => s.kind)).toEqual(['tasks', 'interventions'])
    expect(sections.map(s => s.heading)).toEqual(['Tasks', 'Past work'])
    expect(sections[1].total).toBe(2)
    expect(sections[1].rows).toHaveLength(1)
  })

  it('shows all the rows of a section once Show all opened it', () => {
    const items = Array.from({ length: 25 }, (_, i) => item({ id: i + 1, name: 'E' + i }))
    const sections = searchSectionsOf(results({
      equipments: { total: 25, items: items.slice(0, 20) },
    }), 'my-space', { equipments: items })
    expect(sections[0].rows).toHaveLength(25)
    expect(sections[0].total).toBe(25)
  })
})

describe('the `/` key of the top bar search box', () => {
  const noModifier = { ctrlKey: false, metaKey: false, altKey: false }

  it('moves the focus to the box when pressed alone, outside any field', () => {
    expect(isSearchFocusKey('/', noModifier, false, false)).toBe(true)
  })

  it('does not move it with a modifier held, in a field, behind a dialog, or on another key', () => {
    expect(isSearchFocusKey('/', { ...noModifier, ctrlKey: true }, false, false)).toBe(false)
    expect(isSearchFocusKey('/', { ...noModifier, metaKey: true }, false, false)).toBe(false)
    expect(isSearchFocusKey('/', { ...noModifier, altKey: true }, false, false)).toBe(false)
    expect(isSearchFocusKey('/', noModifier, true, false)).toBe(false)
    expect(isSearchFocusKey('/', noModifier, false, true)).toBe(false)
    expect(isSearchFocusKey('a', noModifier, false, false)).toBe(false)
    expect(isSearchFocusKey('Enter', noModifier, false, false)).toBe(false)
  })
})

describe('passageIsName', () => {
  it('reads the passage as the name when the name matched', () => {
    const row = searchRowOf('equipments', item({
      id: 3,
      name: 'Wobble Hélice',
      passage: [{ text: 'Wobble ', match: false }, { text: 'Hélice', match: true }],
    }), 'my-space')
    expect(passageIsName(row)).toBe(true)
  })

  it('does not when the passage is cut from another field, or is a window of a longer name', () => {
    const described = searchRowOf('tasks', item({
      id: 4,
      name: 'Oil change',
      passage: [{ text: 'Uses ', match: false }, { text: 'helice', match: true }, { text: ' oil', match: false }],
    }), 'my-space')
    expect(passageIsName(described)).toBe(false)
    const long = searchRowOf('equipments', item({
      id: 5,
      name: 'A'.repeat(120),
      passage: [{ text: 'A'.repeat(100), match: true }],
    }), 'my-space')
    expect(passageIsName(long)).toBe(false)
  })
})

describe('passagePiecesOf', () => {
  it('gives every piece a key no other piece of the passage shares', () => {
    const keys = passagePiecesOf([
      { text: 'foo', match: true },
      { text: ' bar ', match: false },
      { text: 'foo', match: true },
    ]).map(piece => piece.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('keys the same passage the same way on every call, and a changed passage differently', () => {
    const passage = [{ text: 'foo', match: true }, { text: ' bar', match: false }]
    const keys = passagePiecesOf(passage).map(piece => piece.key)
    expect(passagePiecesOf(passage).map(piece => piece.key)).toEqual(keys)
    const changed = [{ text: 'fo', match: true }, { text: 'o bar', match: false }]
    expect(passagePiecesOf(changed).map(piece => piece.key)).not.toEqual(keys)
  })

  it('keeps the text and match of each piece', () => {
    const [piece] = passagePiecesOf([{ text: 'Hélice', match: true }])
    expect(piece.text).toBe('Hélice')
    expect(piece.match).toBe(true)
    expect(typeof piece.key).toBe('string')
  })
})

describe('the address Enter in the top bar search box opens', () => {
  it('holds the words from 2 characters on', () => {
    expect(searchOpenHref('my-space', 'helice')).toBe('/s/my-space/search?q=helice')
    expect(searchOpenHref('my-space', '  helice  ')).toBe('/s/my-space/search?q=helice')
  })

  it('is null below 2 characters, so Enter does nothing there', () => {
    expect(searchOpenHref('my-space', 'h')).toBeNull()
    expect(searchOpenHref('my-space', '')).toBeNull()
    expect(searchOpenHref('my-space', '  ')).toBeNull()
  })
})

describe('the search texts resolve when called, so a language change changes them', () => {
  const FR = {
    'Tasks': 'Tâches',
    'equipment.list': 'Équipements',
    'Documents': 'Documents',
    'Past work': 'Travaux passés',
    'Finds everything written in {name}: names, descriptions, comments on past work and document names.':
      'Trouve tout ce qui est écrit dans {name} : noms, descriptions, commentaires des travaux passés et noms des documents.',
    'Nothing found for \u201C{q}\u201D. Text inside PDFs and photos isn\'t searched.':
      'Rien trouvé pour \u201C{q}\u201D. Le texte des PDF et des photos n’est pas recherché.',
    'Could not search. Try again.': 'Recherche impossible. Réessayez.',
    '{count, plural, one {Show all {amount}} other {Show all {amount}}}':
      '{count, plural, one {Tout afficher ({amount})} other {Tout afficher les {amount}}}',
    'File missing on the server': 'Fichier manquant sur le serveur',
  }

  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: FR })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('resolves the section headings in the language in use', () => {
    const sections = searchSectionsOf(results({
      tasks: { total: 1, items: [item({ id: 1, name: 'T' })] },
      equipments: { total: 1, items: [item({ id: 2, name: 'E' })] },
      documents: { total: 1, items: [item({ url: '/u', name: 'D' })] },
      interventions: { total: 1, items: [item({ id: 3, name: 'P' })] },
    }), 'my-space')
    expect(sections.map(s => s.heading)).toEqual(['Tâches', 'Équipements', 'Documents', 'Travaux passés'])
  })

  it('resolves the intro, the nothing-found and the failed texts with their values inside', () => {
    expect(searchIntroText('My space')).toBe('Trouve tout ce qui est écrit dans My space : noms, descriptions, commentaires des travaux passés et noms des documents.')
    expect(nothingFoundText('gaskett')).toBe('Rien trouvé pour \u201Cgaskett\u201D. Le texte des PDF et des photos n’est pas recherché.')
    expect(searchFailedText()).toBe('Recherche impossible. Réessayez.')
  })

  it('resolves the Show all label with its plural forms and the formatted count', () => {
    expect(showAllText(1)).toBe('Tout afficher (1)')
    expect(showAllText(34)).toBe('Tout afficher les 34')
  })

  it('resolves the missing-file note of a document row in the language in use', () => {
    const row = searchRowOf('documents', item({ url: '/u', name: 'gone.pdf', mimeType: 'application/pdf', fileMissing: true }), 'my-space')
    expect(row.value).toEqual({ text: 'Fichier manquant sur le serveur' })
  })
})
