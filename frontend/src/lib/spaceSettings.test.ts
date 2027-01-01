import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import type { Space } from '@generated/api/models/Space'
import { ResponseError } from '@generated/api/runtime'
import {
  addressHint, addressWarning, backHref, canSaveSpace, isOwner, isValidSlug, saveSpace, savedHash, spaceFormOf, spaceScreen, wasJustSaved,
} from '@/lib/spaceSettings'

// The space page's name and address, and which screen a space address shows
// (doc/gui/spaces.md, "Space page", "Delete page").

const answer = (status: number, body: unknown = { error: 'reason' }) =>
  new ResponseError(new Response(JSON.stringify(body), { status }))

const boat: Space = { slug: 'our-boat', name: 'Our boat', role: 'owner', drawing: 'none' }
const boatDrawn: Space = { slug: 'our-boat', name: 'Our boat', role: 'owner', drawing: 'boat' }

describe('spaceScreen', () => {
  it('shows the space page and the delete page to an owner', () => {
    expect(spaceScreen('space', 'owner')).toBe('space')
    expect(spaceScreen('space-delete', 'owner')).toBe('space-delete')
  })
  it('shows a member the space page in place of the delete page', () => {
    expect(spaceScreen('space', 'member')).toBe('space')
    expect(spaceScreen('space-delete', 'member')).toBe('space')
  })
  it('shows Not Found on an open instance, whose one space has no role', () => {
    expect(spaceScreen('space', null)).toBe('not-found')
    expect(spaceScreen('space', undefined)).toBe('not-found')
    expect(spaceScreen('space-delete', null)).toBe('not-found')
  })
})

describe('isValidSlug', () => {
  it.each(['ab', 'our-boat', 'a1', '2-b', 'a'.repeat(40), 'my-space-2'])('accepts %s', slug => {
    expect(isValidSlug(slug)).toBe(true)
  })
  it.each(['', 'a', 'a'.repeat(41), '-ab', 'ab-', 'Our-boat', 'our boat', 'été', 'a_b', 'a/b'])('refuses "%s"', slug => {
    expect(isValidSlug(slug)).toBe(false)
  })
  it('has the rule in its hint', () => {
    expect(addressHint()).toBe('2 to 40 characters: a–z, 0–9 and -, not at the start or the end.')
  })
})

describe('canSaveSpace', () => {
  it('is for a change that follows the rules', () => {
    expect(canSaveSpace(boat, { name: 'Our boat 2', slug: 'our-boat', drawing: 'none' })).toBe(true)
    expect(canSaveSpace(boat, { name: 'Our boat', slug: 'the-boat', drawing: 'none' })).toBe(true)
  })
  it('is for a drawing change alone', () => {
    expect(canSaveSpace(boat, { name: 'Our boat', slug: 'our-boat', drawing: 'boat' })).toBe(true)
  })
  it('is not for nothing changed', () => {
    expect(canSaveSpace(boat, spaceFormOf(boat))).toBe(false)
  })
  it('is not for a name that is empty, or only spaces', () => {
    expect(canSaveSpace(boat, { name: '', slug: 'the-boat', drawing: 'none' })).toBe(false)
    expect(canSaveSpace(boat, { name: '   ', slug: 'our-boat', drawing: 'none' })).toBe(false)
  })
  it('is not for an address that breaks the rules', () => {
    expect(canSaveSpace(boat, { name: 'Our boat', slug: '-x', drawing: 'none' })).toBe(false)
    expect(canSaveSpace(boat, { name: 'Our boat', slug: 'X', drawing: 'none' })).toBe(false)
  })
})

describe('addressWarning', () => {
  it('shows while the address differs from the saved one', () => {
    expect(addressWarning(boat, { name: 'Our boat', slug: 'the-boat', drawing: 'none' }))
      .toBe("Links to this space's pages will stop working. Links to an equipment keep working.")
  })
  it('does not show for the saved address, or for a rename alone', () => {
    expect(addressWarning(boat, spaceFormOf(boat))).toBeNull()
    expect(addressWarning(boat, { name: 'Other', slug: 'our-boat', drawing: 'none' })).toBeNull()
  })
})

describe('the address texts in French', () => {
  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: fr })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('gives the rule of an address and the warning in French', () => {
    expect(addressHint()).toBe('De 2 à 40 caractères\u00a0: a–z, 0–9 et -, ni au début ni à la fin.')
    expect(addressWarning(boat, { name: 'Our boat', slug: 'the-boat', drawing: 'none' }))
      .toBe('Les liens vers les pages de cet espace ne fonctionneront plus. Les liens vers un équipement continueront de fonctionner.')
  })
})

describe('spaceFormOf', () => {
  it('holds the name, the address and the drawing of the space', () => {
    expect(spaceFormOf(boatDrawn)).toEqual({ name: 'Our boat', slug: 'our-boat', drawing: 'boat' })
    expect(spaceFormOf(boat)).toEqual({ name: 'Our boat', slug: 'our-boat', drawing: 'none' })
  })
  it('defaults an absent drawing to none', () => {
    const noDrawing: Space = { slug: 'our-boat', name: 'Our boat', role: 'owner' }
    expect(spaceFormOf(noDrawing)).toEqual({ name: 'Our boat', slug: 'our-boat', drawing: 'none' })
  })
})

describe('saveSpace', () => {
  it('sends the trimmed name, the address and the drawing, and resolves to the saved space', async () => {
    const saved: Space = { slug: 'the-boat', name: 'The boat', role: 'owner', drawing: 'boat' }
    const api = {
      async updateSpace(req: { slug: string, updateSpaceRequest: { name: string, slug: string, drawing?: string } }) {
        expect(req).toEqual({ slug: 'our-boat', updateSpaceRequest: { name: 'The boat', slug: 'the-boat', drawing: 'boat' } })
        return saved
      },
    }
    expect(await saveSpace('our-boat', { name: ' The boat ', slug: 'the-boat', drawing: 'boat' }, api)).toEqual({ space: saved })
  })
  it('says "This address is taken." on a 409, under the address', async () => {
    const api = { async updateSpace(): Promise<never> { throw answer(409, { error: 'This address is taken.' }) } }
    expect(await saveSpace('our-boat', { name: 'x', slug: 'taken', drawing: 'none' }, api)).toEqual({ field: 'address', error: 'This address is taken.' })
  })
  it('puts a 400 reason under the field it is about', async () => {
    const nameFailure = { async updateSpace(): Promise<never> { throw answer(400, { error: 'Name is required' }) } }
    expect(await saveSpace('our-boat', { name: 'x', slug: 'ok', drawing: 'none' }, nameFailure)).toEqual({ field: 'name', error: 'Name is required' })
    const slugFailure = { async updateSpace(): Promise<never> { throw answer(400, { error: 'Address must be 2 to 40 characters' }) } }
    expect(await saveSpace('our-boat', { name: 'x', slug: 'ok', drawing: 'none' }, slugFailure)).toEqual({ field: 'address', error: 'Address must be 2 to 40 characters' })
  })
  it('tells a 403 (no longer an owner) and a 404 (the space is gone) apart from a failure', async () => {
    expect(await saveSpace('b', { name: 'x', slug: 'ok', drawing: 'none' }, { async updateSpace(): Promise<never> { throw answer(403) } })).toEqual({ lost: 'not-owner' })
    expect(await saveSpace('b', { name: 'x', slug: 'ok', drawing: 'none' }, { async updateSpace(): Promise<never> { throw answer(404) } })).toEqual({ lost: 'not-found' })
  })
  it('falls back to a message when the server does not answer', async () => {
    const api = { async updateSpace(): Promise<never> { throw new Error('offline') } }
    expect(await saveSpace('b', { name: 'x', slug: 'ok', drawing: 'none' }, api)).toEqual({ field: null, error: '⚠ Could not reach the OpenMaintenance server.' })
  })
})

describe('backHref', () => {
  const origin = 'https://maint.example'
  it('is the page the space page was opened from', () => {
    expect(backHref('https://maint.example/s/our-boat/', origin)).toBe('/s/our-boat/')
    expect(backHref('https://maint.example/settings', origin)).toBe('/settings')
  })
  it('is Settings when it was opened from a link: no referrer, or another site', () => {
    expect(backHref('', origin)).toBe('/settings')
    expect(backHref('https://elsewhere.example/s/our-boat/', origin)).toBe('/settings')
  })
  it('is Settings after the page replaced its own address', () => {
    expect(backHref('https://maint.example/s/old-slug/space', origin)).toBe('/settings')
    expect(backHref('https://maint.example/s/x/space/delete', origin)).toBe('/settings')
  })
  it('is Settings for the sign-in page', () => {
    expect(backHref('https://maint.example/sign-in', origin)).toBe('/settings')
  })
  it('is Settings for a path that starts with two slashes, which a browser reads as another site', () => {
    expect(backHref('https://maint.example//evil.example/x', origin)).toBe('/settings')
  })
})

describe('wasJustSaved', () => {
  // A save moves the page to the space's address and flags it, so the page says "Saved." there.
  it('reads the flag a save leaves in the address', () => {
    expect(wasJustSaved(savedHash)).toBe(true)
    expect(wasJustSaved('#saved')).toBe(true)
  })
  it('is false for any other address', () => {
    expect(wasJustSaved('')).toBe(false)
    expect(wasJustSaved('#other')).toBe(false)
  })
})

describe('isOwner', () => {
  it('is true for an owner, false for a member and for an open instance, which has no role', () => {
    expect(isOwner({ role: 'owner' })).toBe(true)
    expect(isOwner({ role: 'member' })).toBe(false)
    expect(isOwner({ role: null })).toBe(false)
  })
})
