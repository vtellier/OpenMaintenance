import { describe, expect, it } from 'vitest'
import type { SessionInfo } from '@generated/api/models/SessionInfo'
import { ResponseError } from '@generated/api/runtime'
import { LAST_SPACE_KEY } from '@/lib/lastSpace'
import {
  accountLine, accountViewOf, changePassword, loadPasswordChangeAccount, signOut, linkExpiredMessage, lookupLink, passwordChangedNotice, passwordFormProblem, saveNewPassword,
  tokenOfHash,
} from '@/lib/passwordForm'
import type { AccountLoader, PasswordChanger, PasswordSetter, SessionEnder } from '@/lib/passwordForm'

const answer = (status: number, body: unknown = { error: 'reason' }, headers: Record<string, string> = {}) =>
  new ResponseError(new Response(JSON.stringify(body), { status, headers }))

const twelve = 'abcdefghijkl'
const form = { password: twelve, repeat: twelve }

describe('tokenOfHash', () => {
  it('is what follows the #', () => {
    expect(tokenOfHash('#k3Jx-_Q')).toBe('k3Jx-_Q')
    expect(tokenOfHash('')).toBeNull()
    expect(tokenOfHash('#')).toBeNull()
  })
})

describe('passwordFormProblem', () => {
  it('accepts two equal passwords of 12 characters or more', () => {
    expect(passwordFormProblem(twelve, twelve)).toBeNull()
  })

  it('refuses two that differ', () => {
    expect(passwordFormProblem(twelve, twelve + 'x')).toBe('The two passwords do not match.')
  })

  it('refuses fewer than 12 characters, counting characters not bytes', () => {
    expect(passwordFormProblem('abcdefghijk', 'abcdefghijk')).toBe('The password must be at least 12 characters.')
    expect(passwordFormProblem('', '')).toBe('The password must be at least 12 characters.')
    // 11 emoji are 22 UTF-16 units but 11 characters.
    expect(passwordFormProblem('😀'.repeat(11), '😀'.repeat(11))).toBe('The password must be at least 12 characters.')
    expect(passwordFormProblem('😀'.repeat(12), '😀'.repeat(12))).toBeNull()
  })

  it('counts spaces and trims nothing', () => {
    expect(passwordFormProblem(' '.repeat(12), ' '.repeat(12))).toBeNull()
  })
})

describe('lookupLink', () => {
  const lookupApi = (outcome: unknown) => ({
    async lookupSetPasswordLink(req: { setPasswordLookupRequest: { token: string } }) {
      if (outcome instanceof Error) throw outcome
      expect(req.setPasswordLookupRequest).toEqual({ token: 'tok' })
      return outcome as { username: string }
    },
  })

  it('gives the account username', async () => {
    expect(await lookupLink('tok', lookupApi({ username: 'alice' }))).toEqual({ kind: 'ready', username: 'alice' })
  })

  it('says the link is expired on a 404', async () => {
    expect(await lookupLink('tok', lookupApi(answer(404)))).toEqual({ kind: 'expired' })
  })

  it('says the server did not answer', async () => {
    expect(await lookupLink('tok', lookupApi(new TypeError('Failed to fetch')))).toEqual({
      kind: 'failed', message: '⚠ Could not reach the OpenMaintenance server.',
    })
  })
})

describe('saveNewPassword', () => {
  function fakeApi(outcome?: unknown) {
    const calls: unknown[] = []
    const api: PasswordSetter = {
      async setPassword(req) {
        calls.push(req.setPasswordRequest)
        if (outcome) throw outcome
        return undefined
      },
    }
    return { api, calls }
  }

  it('sends the token and the password, and reports the save', async () => {
    const { api, calls } = fakeApi()
    expect(await saveNewPassword('tok', form, api)).toEqual({ kind: 'saved' })
    expect(calls).toEqual([{ token: 'tok', password: twelve }])
  })

  it('says to sign in with a code when the account has a second factor', async () => {
    const api: PasswordSetter = {
      async setPassword() {
        return { secondFactor: true }
      },
    }
    expect(await saveNewPassword('tok', form, api)).toEqual({ kind: 'code' })
  })

  it('checks the two fields before asking the server', async () => {
    const { api, calls } = fakeApi()
    expect(await saveNewPassword('tok', { password: twelve, repeat: twelve + 'x' }, api)).toEqual({
      kind: 'failed', message: 'The two passwords do not match.',
    })
    expect(await saveNewPassword('tok', { password: 'short', repeat: 'short' }, api)).toEqual({
      kind: 'failed', message: 'The password must be at least 12 characters.',
    })
    expect(calls).toEqual([])
  })

  it("gives the server's reason when a rule fails", async () => {
    const { api } = fakeApi(answer(400, { error: 'That password is too common.' }))
    expect(await saveNewPassword('tok', form, api)).toEqual({ kind: 'failed', message: 'That password is too common.' })
  })

  it('says the link is expired on a 404', async () => {
    const { api } = fakeApi(answer(404))
    expect(await saveNewPassword('tok', form, api)).toEqual({ kind: 'failed', message: linkExpiredMessage() })
  })

  it('refuses plain HTTP with the HTTPS message', async () => {
    const { api } = fakeApi(answer(403))
    expect(await saveNewPassword('tok', form, api)).toEqual({
      kind: 'failed', message: 'Use HTTPS: your password would cross the network unencrypted.',
    })
  })

  it('says the server did not answer', async () => {
    const { api } = fakeApi(new TypeError('Failed to fetch'))
    expect(await saveNewPassword('tok', form, api)).toEqual({
      kind: 'failed', message: '⚠ Could not reach the OpenMaintenance server.',
    })
  })
})

describe('changePassword', () => {
  function fakeApi(outcome?: unknown) {
    const calls: unknown[] = []
    const api: PasswordChanger = {
      async changePassword(req) {
        calls.push(req.changePasswordRequest)
        if (outcome) throw outcome
      },
    }
    return { api, calls }
  }
  const form = { currentPassword: 'old password!', newPassword: twelve, repeat: twelve }

  it('sends the current and the new password', async () => {
    const { api, calls } = fakeApi()
    expect(await changePassword(form, api)).toEqual({ kind: 'changed' })
    expect(calls).toEqual([{ currentPassword: 'old password!', newPassword: twelve }])
  })

  it('checks the two new passwords before asking the server', async () => {
    const { api, calls } = fakeApi()
    expect(await changePassword({ ...form, repeat: 'other' }, api)).toEqual({
      kind: 'failed', message: 'The two passwords do not match.', clearCurrent: false,
    })
    expect(calls).toEqual([])
  })

  it('clears the current password on the code wrong_current_password, whatever the text', async () => {
    const { api } = fakeApi(answer(400, { error: 'Le mot de passe actuel est faux.', code: 'wrong_current_password' }))
    expect(await changePassword(form, api)).toEqual({
      kind: 'failed', message: 'Le mot de passe actuel est faux.', clearCurrent: true,
    })
  })

  it('does not clear it on the same text without the code', async () => {
    const { api } = fakeApi(answer(400, { error: 'The current password is wrong.' }))
    expect(await changePassword(form, api)).toEqual({
      kind: 'failed', message: 'The current password is wrong.', clearCurrent: false,
    })
  })

  it('gives the reason when a rule fails', async () => {
    const { api } = fakeApi(answer(400, { error: 'That password is too common.' }))
    expect(await changePassword(form, api)).toEqual({
      kind: 'failed', message: 'That password is too common.', clearCurrent: false,
    })
  })

  it('says how long to wait after a 429', async () => {
    const { api } = fakeApi(answer(429, { error: 'x' }, { 'Retry-After': '300' }))
    expect(await changePassword(form, api)).toEqual({
      kind: 'failed', message: 'Too many attempts. Try again in 5 minutes.', clearCurrent: false,
    })
  })

  it('refuses plain HTTP with the HTTPS message', async () => {
    const { api } = fakeApi(answer(403))
    expect(await changePassword(form, api)).toEqual({
      kind: 'failed', message: 'Use HTTPS: your password would cross the network unencrypted.', clearCurrent: false,
    })
  })

  it('says the server did not answer', async () => {
    const { api } = fakeApi(new TypeError('Failed to fetch'))
    expect(await changePassword(form, api)).toEqual({
      kind: 'failed', message: '⚠ Could not reach the OpenMaintenance server.', clearCurrent: false,
    })
  })
})

describe('accountViewOf', () => {
  it('is the open-instance note on an open instance', () => {
    expect(accountViewOf({ open: true })).toEqual({ kind: 'open' })
  })

  it('names the account, and marks an admin', () => {
    expect(accountViewOf({ open: false, account: { username: 'alice', admin: true, secondFactor: false, recoveryCodesLeft: null, mcpEnabled: true } }))
      .toEqual({ kind: 'signed-in', username: 'alice', admin: true, secondFactor: false, recoveryCodesLeft: null })
    expect(accountViewOf({ open: false, account: { username: 'bob', admin: false, secondFactor: true, recoveryCodesLeft: 7, mcpEnabled: true } }))
      .toEqual({ kind: 'signed-in', username: 'bob', admin: false, secondFactor: true, recoveryCodesLeft: 7 })
  })

  it('shows nothing for an answer that names no account', () => {
    expect(accountViewOf({ open: false })).toBeNull()
  })
})

describe('accountLine', () => {
  it('names the account, and marks an admin', () => {
    expect(accountLine({ kind: 'signed-in', username: 'alice', admin: true, secondFactor: false, recoveryCodesLeft: null })).toEqual({ username: 'alice', role: ' · admin' })
    expect(accountLine({ kind: 'signed-in', username: 'bob', admin: false, secondFactor: false, recoveryCodesLeft: null })).toEqual({ username: 'bob', role: '' })
  })
})

describe('signOut', () => {
  const endingApi = (outcome?: unknown): SessionEnder => ({
    async deleteSession() {
      if (outcome) throw outcome
    },
  })

  it('resolves to null once the session is ended', async () => {
    expect(await signOut(endingApi())).toBeNull()
  })

  it('forgets the last space used on this device, so the next account does not inherit it', async () => {
    const data: Record<string, string> = { [LAST_SPACE_KEY]: 'our-boat' }
    const storage = { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v }, removeItem: (k: string) => { delete data[k] } }
    expect(await signOut(endingApi(), storage)).toBeNull()
    expect(data[LAST_SPACE_KEY]).toBeUndefined()
  })

  it('says it could not, whatever the failure', async () => {
    expect(await signOut(endingApi(new TypeError('Failed to fetch')))).toBe('Could not sign out. Try again.')
    expect(await signOut(endingApi(answer(500)))).toBe('Could not sign out. Try again.')
  })
})

describe('loadPasswordChangeAccount', () => {
  const sessionApi = (outcome: unknown): AccountLoader => ({
    async getSession() {
      if (outcome instanceof Error) throw outcome
      return outcome as SessionInfo
    },
  })

  it('gives the username of the signed-in account', async () => {
    const api = sessionApi({ open: false, account: { username: 'alice', admin: false } })
    expect(await loadPasswordChangeAccount(api)).toEqual({ kind: 'ready', username: 'alice' })
  })

  it('says there is nothing to change on an open instance', async () => {
    expect(await loadPasswordChangeAccount(sessionApi({ open: true }))).toEqual({ kind: 'none' })
  })

  it('says the server did not answer, and gives the reason of a server error', async () => {
    expect(await loadPasswordChangeAccount(sessionApi(new TypeError('Failed to fetch')))).toEqual({
      kind: 'failed', message: '⚠ Could not reach the OpenMaintenance server.',
    })
    expect(await loadPasswordChangeAccount(sessionApi(answer(500, { error: 'database is locked' })))).toEqual({
      kind: 'failed', message: 'database is locked',
    })
  })
})

describe('passwordChangedNotice', () => {
  it('is on only after Change password sent the browser back', () => {
    expect(passwordChangedNotice('?password=changed')).toBe(true)
    expect(passwordChangedNotice('')).toBe(false)
    expect(passwordChangedNotice('?password=1')).toBe(false)
  })
})
