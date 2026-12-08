import { describe, expect, it } from 'vitest'
import { ResponseError } from '@generated/api/runtime'
import {
  canDeleteSpace, deleteCountsOf, deleteSpace, deleteSummary, lastOwnerLeaveMessage, leaveSpace, memberActionInfo, memberActions,
  memberRowsOf, runMemberAction,
} from '@/lib/spaceMembers'
import type { MemberAction } from '@/lib/spaceMembers'

// The space page's members, leaving, and the delete page (doc/gui/spaces.md,
// "Members", "Leave the space", "Delete page").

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

describe('memberActionInfo', () => {
  const info = (action: MemberAction) => memberActionInfo[action]
  it('confirms Make owner with what an owner can do', () => {
    expect(info('make-owner').needsConfirmation).toBe(true)
    expect(info('make-owner').text('bob', 'Our boat'))
      .toBe('Make bob an owner of Our boat? An owner invites and removes people, changes roles, renames the space and deletes it.')
  })
  it('applies Make member on another owner at once', () => {
    expect(info('make-member').label).toBe('Make member')
    expect(info('make-member').needsConfirmation).toBe(false)
  })
  it('confirms Make member on one\'s own row', () => {
    expect(info('step-down').label).toBe('Make member')
    expect(info('step-down').needsConfirmation).toBe(true)
    expect(info('step-down').text('alice', 'Our boat'))
      .toBe('Stop being an owner of Our boat? You will no longer invite people, change roles, rename or delete the space. Another owner can make you one again.')
  })
  it('confirms Remove in the danger style, and says the data stays', () => {
    expect(info('remove').needsConfirmation).toBe(true)
    expect(info('remove').danger).toBe(true)
    expect(info('remove').confirmLabel).toBe('Remove')
    expect(info('remove').text('bob', 'Our boat'))
      .toBe('Remove bob from Our boat? bob loses access to its data at once, on every device. The data stays.')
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
    expect(await leaveSpace('our-boat', 'alice', api)).toBe(lastOwnerLeaveMessage)
    expect(lastOwnerLeaveMessage).toBe('You are the last owner. Make someone else an owner first, or delete the space.')
  })
  it('resolves to the reason for any other failure', async () => {
    expect(await leaveSpace('b', 'alice', { async removeSpaceMember(): Promise<never> { throw answer(404, { error: 'Space not found' }) } })).toBe('Space not found')
  })
})

describe('deleteCountsOf', () => {
  it('counts the equipments, tasks and interventions, and sums the photos', () => {
    expect(deleteCountsOf([{}, {}], [{}, {}, {}], [{ photoCount: 2 }, { photoCount: 0 }, {}, { photoCount: 5 }]))
      .toEqual({ equipments: 2, tasks: 3, interventions: 4, photos: 7 })
  })
  it('is all zero for an empty space', () => {
    expect(deleteCountsOf([], [], [])).toEqual({ equipments: 0, tasks: 0, interventions: 0, photos: 0 })
  })
})

describe('deleteSummary', () => {
  it('says what is deleted, with the documents and the members', () => {
    expect(deleteSummary({ equipments: 12, tasks: 48, interventions: 230, photos: 85 }, 3))
      .toBe("This deletes 12 equipments, 48 tasks, 230 interventions and 85 photos, with the equipments' documents. Its 3 members lose access; their accounts stay. This cannot be undone.")
  })
  it('leaves a count of zero out, and uses the singular', () => {
    expect(deleteSummary({ equipments: 1, tasks: 1, interventions: 0, photos: 0 }, 2))
      .toBe("This deletes 1 equipment and 1 task, with the equipments' documents. Its 2 members lose access; their accounts stay. This cannot be undone.")
    expect(deleteSummary({ equipments: 3, tasks: 0, interventions: 0, photos: 0 }, 2))
      .toBe("This deletes 3 equipments, with the equipments' documents. Its 2 members lose access; their accounts stay. This cannot be undone.")
  })
  it('says the space is empty when it has no equipment', () => {
    expect(deleteSummary({ equipments: 0, tasks: 0, interventions: 0, photos: 0 }, 1))
      .toBe('The space is empty. Its 1 member loses access; their account stays. This cannot be undone.')
  })
})

describe('canDeleteSpace', () => {
  it('needs the space\'s name, ignoring spaces at either end', () => {
    expect(canDeleteSpace('Our boat', 'Our boat')).toBe(true)
    expect(canDeleteSpace('Our boat', '  Our boat ')).toBe(true)
  })
  it('refuses anything else, case included', () => {
    expect(canDeleteSpace('Our boat', '')).toBe(false)
    expect(canDeleteSpace('Our boat', 'our boat')).toBe(false)
    expect(canDeleteSpace('Our boat', 'Our')).toBe(false)
  })
})

describe('deleteSpace', () => {
  it('deletes the space and resolves to null', async () => {
    const calls: unknown[] = []
    expect(await deleteSpace('our-boat', { async deleteSpace(req) { calls.push(req) } })).toBeNull()
    expect(calls).toEqual([{ slug: 'our-boat' }])
  })
  it('resolves to the reason when it fails', async () => {
    expect(await deleteSpace('b', { async deleteSpace(): Promise<never> { throw answer(403, { error: 'owners only' }) } })).toBe('owners only')
  })
})
