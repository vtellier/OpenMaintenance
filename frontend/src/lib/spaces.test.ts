import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import type { Space } from '@generated/api/models/Space'
import {
  canCreateSpace,
  drawingOptions,
  roleText,
  saveNewSpace,
  showSpacesSection,
  showSwitcher,
  spaceRowOf,
  switchTarget,
  switcherEntries,
} from '@/lib/spaces'

// The ways into the spaces: the switcher, the Spaces section of Settings and
// the New space dialog (doc/gui/navigation.md, "The space switcher";
// doc/gui/settings.md, "Spaces"; doc/gui/spaces.md, "New space").

const boat: Space = { slug: 'our-boat', name: 'Our boat', role: 'owner' }
const house: Space = { slug: 'house', name: 'House', role: 'member' }

describe('showSwitcher', () => {
  it('is for an account in two spaces or more', () => {
    expect(showSwitcher([boat, house])).toBe(true)
    expect(showSwitcher([boat, house, { slug: 'x', name: 'X', role: 'owner' }])).toBe(true)
  })
  it('is not for an account in one space, in none, or when the list is unknown', () => {
    expect(showSwitcher([boat])).toBe(false)
    expect(showSwitcher([])).toBe(false)
    expect(showSwitcher(null)).toBe(false)
  })
})

describe('switcherEntries', () => {
  it('lists the spaces by name, the current one marked', () => {
    expect(switcherEntries([boat, house], 'house')).toEqual([
      { slug: 'house', name: 'House', hint: null, current: true },
      { slug: 'our-boat', name: 'Our boat', hint: null, current: false },
    ])
  })
  it('adds the address after a name that two spaces share', () => {
    const second: Space = { slug: 'boat-2', name: 'Boat', role: 'member' }
    const first: Space = { slug: 'boat', name: 'Boat', role: 'owner' }
    const entries = switcherEntries([first, second, house], 'boat-2')
    expect(entries.map(e => e.hint)).toEqual(['boat', 'boat-2', null])
  })
  it('compares names as they are written', () => {
    const lower: Space = { slug: 'a', name: 'boat', role: 'owner' }
    const upper: Space = { slug: 'b', name: 'Boat', role: 'owner' }
    expect(switcherEntries([lower, upper], 'a').map(e => e.hint)).toEqual([null, null])
  })
})

describe('switchTarget', () => {
  it('opens the same section in the other space', () => {
    expect(switchTarget('house', '/s/our-boat/equipments')).toBe('/s/house/equipments')
    expect(switchTarget('house', '/s/our-boat/history')).toBe('/s/house/history')
    expect(switchTarget('house', '/s/our-boat/')).toBe('/s/house/')
  })
  it('opens the Dashboard from an equipment page, the space page, or a page of no space', () => {
    expect(switchTarget('house', '/s/our-boat/equipments/12')).toBe('/s/house/')
    expect(switchTarget('house', '/s/our-boat/equipments/12/edit/hours')).toBe('/s/house/')
    expect(switchTarget('house', '/s/our-boat/space')).toBe('/s/house/')
    expect(switchTarget('house', '/settings')).toBe('/s/house/')
    expect(switchTarget('house', '/')).toBe('/s/house/')
  })
})

describe('spaceRowOf', () => {
  it('shows the name, the role and the space page it opens', () => {
    expect(spaceRowOf(boat)).toEqual({ slug: 'our-boat', name: 'Our boat', role: 'owner', href: '/s/our-boat/space' })
    expect(spaceRowOf(house).role).toBe('member')
  })
})

describe('roleText', () => {
  it('is owner or member', () => {
    expect(roleText('owner')).toBe('owner')
    expect(roleText('member')).toBe('member')
    expect(roleText(null)).toBe('member')
  })
})

describe('the space words in French', () => {
  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: fr })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('names the roles and the drawings in French', () => {
    expect(roleText('owner')).toBe('propriétaire')
    expect(roleText('member')).toBe('membre')
    expect(drawingOptions().map(o => o.label)).toEqual(['Bateau', 'Voiture', 'Maison', 'Aucun'])
  })
})

describe('canCreateSpace', () => {
  it('needs a name', () => {
    expect(canCreateSpace('')).toBe(false)
    expect(canCreateSpace('   ')).toBe(false)
    expect(canCreateSpace('Our boat')).toBe(true)
  })
})

describe('drawingOptions', () => {
  it('lists Boat, Car, House and None, None the default (doc/spaces.md, "Drawing")', () => {
    expect(drawingOptions().map(o => o.value)).toEqual(['boat', 'car', 'house', 'none'])
    expect(drawingOptions().map(o => o.label)).toEqual(['Boat', 'Car', 'House', 'None'])
  })
})

describe('saveNewSpace', () => {
  it('sends the trimmed name and resolves to the new space', async () => {
    const sent: unknown[] = []
    const api = {
      createSpace: async (req: { createSpaceRequest: { name: string } }) => {
        sent.push(req.createSpaceRequest)
        return { slug: 'our-boat', name: 'Our boat', role: 'owner' as const }
      },
    }
    expect(await saveNewSpace('  Our boat ', api)).toEqual({ space: { slug: 'our-boat', name: 'Our boat', role: 'owner' } })
    expect(sent).toEqual([{ name: 'Our boat' }])
  })
  it('sends the drawing with the name', async () => {
    const sent: unknown[] = []
    const api = {
      createSpace: async (req: { createSpaceRequest: { name: string, drawing?: string } }) => {
        sent.push(req.createSpaceRequest)
        return { slug: 'our-boat', name: 'Our boat', role: 'owner' as const, drawing: 'boat' as const }
      },
    }
    expect(await saveNewSpace('Our boat', api, 'boat')).toEqual({ space: { slug: 'our-boat', name: 'Our boat', role: 'owner', drawing: 'boat' } })
    expect(sent).toEqual([{ name: 'Our boat', drawing: 'boat' }])
  })
  it("resolves to the server's reason when it refuses", async () => {
    const api = {
      createSpace: async () => {
        throw { response: new Response(JSON.stringify({ error: 'Name is too long' }), { status: 400 }) }
      },
    }
    expect(await saveNewSpace('x', api)).toEqual({ error: 'Name is too long' })
  })
  it('says so when the server did not answer', async () => {
    const api = { createSpace: async () => { throw new Error('offline') } }
    expect(await saveNewSpace('x', api)).toEqual({ error: 'Could not create the space. Try again.' })
  })
})

describe('showSpacesSection', () => {
  it('is for a signed-in account only', () => {
    expect(showSpacesSection({ kind: 'signed-in', username: 'alice', admin: false, secondFactor: false, recoveryCodesLeft: null })).toBe(true)
    expect(showSpacesSection({ kind: 'open' })).toBe(false)
    expect(showSpacesSection(null)).toBe(false)
  })
})
