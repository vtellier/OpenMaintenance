import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { ResponseError } from '@generated/api/runtime'
import {
  lastOwnerLeaveMessage, leaveSpace, memberActionInfoOf, memberActions,
  memberRowsOf, runMemberAction,
} from '@/lib/spaceMembers'
import type { MemberAction } from '@/lib/spaceMembers'
import { spaceGone } from '@/lib/spaces'

// The space page's members and leaving (doc/gui/spaces.md, "Members", "Leave the space").

const answer = (status: number, body: unknown = { error: 'reason' }) =>
  new ResponseError(new Response(JSON.stringify(body), { status }))

describe('memberRowsOf', () => {
  it('keeps the server order and marks the account\'s own row', () => {
    expect(memberRowsOf([
      { username: 'alice', role: 'owner' },
      { username: 'bob', role: 'owner' },
      { username: 'carol', role: 'member' },
    ], 'alice')).toEqual([
      { username: 'alice', role: 'owner', you: true },
      { username: 'bob', role: 'owner', you: false },
      { username: 'carol', role: 'member', you: false },
    ])
  })
})

describe('memberActions', () => {
  const rows = memberRowsOf([
    { username: 'alice', role: 'owner' },
    { username: 'bob', role: 'owner' },
    { username: 'carol', role: 'member' },
  ], 'alice')
  const [alice, bob, carol] = rows

  it('gives an owner Make owner and Remove on a member', () => {
    expect(memberActions(carol, true)).toEqual(['make-owner', 'remove'])
  })
  it('gives an owner Make member and Remove on another owner', () => {
    expect(memberActions(bob, true)).toEqual(['make-member', 'remove'])
  })
  it('gives an owner Make member, and no Remove, on their own row: Leave does that', () => {
    expect(memberActions(alice, true)).toEqual(['step-down'])
  })
  it('gives a member no menu', () => {
    expect(memberActions(carol, false)).toEqual([])
    expect(memberActions(bob, false)).toEqual([])
  })
})

describe('memberActionInfoOf', () => {
  const info = (action: MemberAction) => memberActionInfoOf(action)
  it('confirms Make owner with what an owner can do', () => {
    expect(info('make-owner').confirmation?.text('bob', 'Our boat'))
      .toBe('Make bob an owner of Our boat? An owner invites and removes people, changes roles, renames the space and deletes it.')
  })
  it('applies Make member on another owner at once', () => {
    expect(info('make-member').label).toBe('Make member')
    expect(info('make-member').confirmation).toBeNull()
  })
  it('confirms Make member on one\'s own row', () => {
    expect(info('step-down').label).toBe('Make member')
    expect(info('step-down').confirmation?.text('alice', 'Our boat'))
      .toBe('Stop being an owner of Our boat? You will no longer invite people, change roles, rename or delete the space. Another owner can make you one again.')
  })
  it('confirms Remove in the danger style, and says the data stays', () => {
    expect(info('remove').danger).toBe(true)
    expect(info('remove').confirmation?.confirmLabel).toBe('Remove')
    expect(info('remove').confirmation?.text('bob', 'Our boat'))
      .toBe('Remove bob from Our boat? bob loses access to its data at once, on every device. The data stays.')
  })
})

describe('the member messages in French', () => {
  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: fr })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('says what each action does in French', () => {
    expect(memberActionInfoOf('make-owner').confirmation?.text('bob', 'Our boat'))
      .toBe("Faire de bob un propriétaire de Our boat\u00a0? Un propriétaire invite et retire des personnes, change les rôles, renomme l'espace et le supprime.")
    expect(memberActionInfoOf('make-member').label).toBe('Faire membre')
    expect(memberActionInfoOf('step-down').confirmation?.text('alice', 'Our boat'))
      .toBe("Ne plus être propriétaire de Our boat\u00a0? Vous ne pourrez plus inviter de personnes, changer les rôles, renommer ni supprimer l'espace. Un autre propriétaire pourra vous redonner ce rôle.")
    expect(memberActionInfoOf('remove').confirmation?.confirmLabel).toBe('Retirer')
    expect(memberActionInfoOf('remove').confirmation?.text('bob', 'Our boat'))
      .toBe("Retirer bob de Our boat\u00a0? bob perd l'accès aux données aussitôt, sur tous ses appareils. Les données sont conservées.")
    expect(lastOwnerLeaveMessage()).toBe("Vous êtes le dernier propriétaire. Nommez d'abord un autre propriétaire, ou supprimez l'espace.")
  })
})

describe('runMemberAction', () => {
  it('sets the role of the member with the role the action names', async () => {
    const calls: unknown[] = []
    const api = {
      async setSpaceMemberRole(req: unknown) { calls.push(req) },
      async removeSpaceMember() { throw new Error('not called') },
    }
    expect(await runMemberAction('make-owner', 'our-boat', 'bob', api)).toBeNull()
    expect(await runMemberAction('make-member', 'our-boat', 'bob', api)).toBeNull()
    expect(await runMemberAction('step-down', 'our-boat', 'alice', api)).toBeNull()
    expect(calls).toEqual([
      { slug: 'our-boat', username: 'bob', setSpaceMemberRoleRequest: { role: 'owner' } },
      { slug: 'our-boat', username: 'bob', setSpaceMemberRoleRequest: { role: 'member' } },
      { slug: 'our-boat', username: 'alice', setSpaceMemberRoleRequest: { role: 'member' } },
    ])
  })
  it('removes a member', async () => {
    const calls: unknown[] = []
    const api = {
      async setSpaceMemberRole() { throw new Error('not called') },
      async removeSpaceMember(req: unknown) { calls.push(req) },
    }
    expect(await runMemberAction('remove', 'our-boat', 'bob', api)).toBeNull()
    expect(calls).toEqual([{ slug: 'our-boat', username: 'bob' }])
  })
  it('resolves to the server\'s reason on the last owner\'s 409', async () => {
    const api = {
      async setSpaceMemberRole(): Promise<never> { throw answer(409, { error: 'A space needs at least one owner.' }) },
      async removeSpaceMember(): Promise<never> { throw answer(409, { error: 'A space needs at least one owner.' }) },
    }
    expect(await runMemberAction('step-down', 'b', 'alice', api)).toBe('A space needs at least one owner.')
    expect(await runMemberAction('remove', 'b', 'bob', api)).toBe('A space needs at least one owner.')
  })
  it('says the member is gone on a 404, and that owners only can on a 403', async () => {
    const gone = { async setSpaceMemberRole(): Promise<never> { throw answer(404) }, async removeSpaceMember(): Promise<never> { throw answer(404) } }
    expect(await runMemberAction('remove', 'b', 'bob', gone)).toBe('This account is no longer in the space.')
    const refused = { async setSpaceMemberRole(): Promise<never> { throw answer(403) }, async removeSpaceMember(): Promise<never> { throw answer(403) } }
    expect(await runMemberAction('make-owner', 'b', 'bob', refused)).toBe('Only an owner can do this.')
  })
})

describe('leaveSpace', () => {
  it('removes the account\'s own membership and resolves to null', async () => {
    const calls: unknown[] = []
    expect(await leaveSpace('our-boat', 'alice', { async removeSpaceMember(req) { calls.push(req) } })).toBeNull()
    expect(calls).toEqual([{ slug: 'our-boat', username: 'alice' }])
  })
  it('tells the last owner what to do first, on a 409', async () => {
    const api = { async removeSpaceMember(): Promise<never> { throw answer(409, { error: 'A space needs at least one owner.' }) } }
    expect(await leaveSpace('our-boat', 'alice', api)).toBe(lastOwnerLeaveMessage())
    expect(lastOwnerLeaveMessage()).toBe('You are the last owner. Make someone else an owner first, or delete the space.')
  })
  it('says the space is gone on a 404, not that the account left: the address may have moved', async () => {
    expect(await leaveSpace('b', 'alice', { async removeSpaceMember(): Promise<never> { throw answer(404, { error: 'Space not found' }) } })).toBe(spaceGone)
  })
  it('resolves to the reason for any other failure', async () => {
    expect(await leaveSpace('b', 'alice', { async removeSpaceMember(): Promise<never> { throw answer(500, { error: 'boom' }) } })).toBe('boom')
  })
})
