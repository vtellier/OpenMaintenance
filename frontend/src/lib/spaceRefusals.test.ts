import { i18n } from '@lingui/core'
import { ResponseError } from '@generated/api/runtime'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { removeAccount } from '@/lib/instance'
import { alreadyMemberMessage } from '@/lib/inviteForm'
import { deleteSpace } from '@/lib/spaceDelete'
import { cancelSpaceInvite, createSpaceInvite } from '@/lib/spaceInvites'
import { leaveSpace, runMemberAction } from '@/lib/spaceMembers'
import { saveSpace } from '@/lib/spaceSettings'
import { saveNewSpace } from '@/lib/spaces'

beforeEach(() => i18n.loadAndActivate({ locale: 'fr-FR', messages: fr }))
afterEach(() => i18n.loadAndActivate({ locale: 'en-US', messages: en }))

const refuses = (status: number, code: string, params?: object) => async (): Promise<never> => {
  throw new ResponseError(new Response(JSON.stringify({ error: 'The server sentence.', code, params }), { status }))
}

const form = { name: 'x', slug: 'ok', drawing: 'none' as const }

describe('the space screens, in French', () => {
  it('a new space', async () => {
    expect(await saveNewSpace('x', { createSpace: refuses(400, 'space_name_too_long', { max: 100 }) }))
      .toEqual({ error: 'Le nom ne doit pas dépasser 100 caractères.' })
  })

  it('the name and the address, each reason under its field', async () => {
    const save = (status: number, code: string, params?: object) =>
      saveSpace('b', form, { updateSpace: refuses(status, code, params) })
    expect(await save(400, 'space_name_required')).toEqual({ field: 'name', error: 'Le nom est obligatoire' })
    expect(await save(400, 'space_name_too_long', { max: 100 }))
      .toEqual({ field: 'name', error: 'Le nom ne doit pas dépasser 100 caractères.' })
    expect(await save(400, 'space_address_length', { min: 2, max: 40 }))
      .toEqual({ field: 'address', error: "L'adresse doit compter de 2 à 40 caractères." })
    expect(await save(409, 'space_address_taken')).toEqual({ field: 'address', error: 'Cette adresse est déjà prise.' })
  })

  it('the members and leaving', async () => {
    const api = (status: number, code: string) => ({ setSpaceMemberRole: refuses(status, code), removeSpaceMember: refuses(status, code) })
    expect(await runMemberAction('step-down', 'b', 'alice', api(409, 'last_owner'))).toBe("Un espace a besoin d'au moins un propriétaire.")
    expect(await runMemberAction('make-owner', 'b', 'bob', api(403, 'owners_only'))).toBe('Seul un propriétaire peut faire cela.')
    expect(await runMemberAction('remove', 'b', 'bob', api(404, 'no_such_member'))).toBe("Ce compte n'est plus dans l'espace.")
    expect(await leaveSpace('b', 'alice', api(409, 'last_owner')))
      .toBe("Vous êtes le dernier propriétaire. Nommez d'abord un autre propriétaire, ou supprimez l'espace.")
  })

  it('the delete page and the invites', async () => {
    expect(await deleteSpace('b', { deleteSpace: refuses(403, 'owners_only') })).toBe('Seul un propriétaire peut faire cela.')
    expect(await createSpaceInvite('b', 'https://x', { createSpaceInvite: refuses(403, 'owners_only') }))
      .toEqual({ message: 'Seul un propriétaire peut faire cela.' })
    expect(await createSpaceInvite('b', 'https://x', { createSpaceInvite: refuses(404, 'space_not_found') }))
      .toEqual({ message: "Cet espace n'existe pas ou vous n'en faites pas partie." })
    expect(await cancelSpaceInvite(1, { deleteInvite: refuses(403, 'owners_only') })).toBe('Seul un propriétaire peut faire cela.')
  })

  it('joining a space the account is already in', () => {
    expect(alreadyMemberMessage('Our boat')).toBe('Vous êtes déjà membre de Our boat.')
  })

  it('removing an account that is the last owner of a space', async () => {
    expect(await removeAccount('bob', { deleteAccount: refuses(409, 'last_owner_of_space') }))
      .toBe("Ce compte est le dernier propriétaire d'un espace.")
  })
})
