import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { ResponseError } from '@generated/api/runtime'
import {
  confirmSetup, disableSecondFactor, isAppCode, keyInGroupsOf4, makeRecoveryCodes, otherDevicesOutMessage, recoveryCodesFile, recoveryCodesLeftText,
  recoveryCodesText, secondFactorLine, secondFactorOffNotice, secondFactorOffSearch, startSetup, turnedOffMessage, turnedOnMessage,
} from '@/lib/secondFactor'
import type { SecondFactorConfirmer, SecondFactorSetupStarter, RecoveryCodesMaker, SecondFactorDisabler } from '@/lib/secondFactor'

const answer = (status: number, body: unknown = { error: 'reason' }, headers: Record<string, string> = {}) =>
  new ResponseError(new Response(JSON.stringify(body), { status, headers }))

const setupAnswer = { key: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', uri: 'otpauth://totp/OpenMaintenance:alice?secret=x', qrPng: 'iVBOR…' }

describe('secondFactorLine', () => {
  it('says Off while the account has none', () => {
    expect(secondFactorLine({ kind: 'signed-in', username: 'alice', admin: false, secondFactor: false, recoveryCodesLeft: null }))
      .toEqual({ text: 'Off', warning: false })
  })

  it('counts the codes left, and warns from three down', () => {
    expect(secondFactorLine({ kind: 'signed-in', username: 'alice', admin: false, secondFactor: true, recoveryCodesLeft: 7 }))
      .toEqual({ text: 'On · 7 recovery codes left', warning: false })
    expect(secondFactorLine({ kind: 'signed-in', username: 'alice', admin: false, secondFactor: true, recoveryCodesLeft: 3 }))
      .toEqual({ text: 'On · 3 recovery codes left', warning: true })
    expect(secondFactorLine({ kind: 'signed-in', username: 'alice', admin: false, secondFactor: true, recoveryCodesLeft: 0 }))
      .toEqual({ text: 'On · no recovery codes left', warning: true })
    expect(secondFactorLine({ kind: 'signed-in', username: 'alice', admin: false, secondFactor: true, recoveryCodesLeft: null }))
      .toEqual({ text: 'On · no recovery codes left', warning: true })
  })
})

describe('keyInGroupsOf4', () => {
  it('shows the setup key in groups of 4 characters', () => {
    expect(keyInGroupsOf4('JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'))
      .toBe('JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP')
  })
})

describe('recovery codes as text', () => {
  const codes = ['k7qm2-x9cfd', '3hr8w-pq4za']

  it('copy puts the codes one per line', () => {
    expect(recoveryCodesText(codes)).toBe('k7qm2-x9cfd\n3hr8w-pq4za')
  })

  it('the download names the instance and the account, then the codes', () => {
    expect(recoveryCodesFile(codes, 'OpenMaintenance', 'alice'))
      .toBe('OpenMaintenance recovery codes for alice\nk7qm2-x9cfd\n3hr8w-pq4za')
  })
})

describe('isAppCode', () => {
  it('is the 6 digits an app shows', () => {
    expect(isAppCode('123456')).toBe(true)
    expect(isAppCode('12345')).toBe(false)
    expect(isAppCode('1234567')).toBe(false)
    expect(isAppCode('12345a')).toBe(false)
    expect(isAppCode('123 456')).toBe(false)
    expect(isAppCode('')).toBe(false)
  })
})

describe('startSetup', () => {
  it('asks for the current password and brings the key, the link and the QR code', async () => {
    const api: SecondFactorSetupStarter = {
      setupSecondFactor: async () => ({ ...setupAnswer }),
    }
    const result = await startSetup('correct horse battery', api)
    expect(result).toEqual({ kind: 'setup', setup: setupAnswer })
  })

  it('shows the answer of a wrong current password, and clears the field', async () => {
    const api: SecondFactorSetupStarter = {
      setupSecondFactor: async () => { throw answer(400, { error: 'The current password is wrong.', code: 'wrong_current_password' }) },
    }
    const result = await startSetup('wrong', api)
    expect(result).toEqual({ kind: 'failed', message: 'The current password is wrong.', clearPassword: true })
  })

  it('shows the answer when it is already on', async () => {
    const api: SecondFactorSetupStarter = {
      setupSecondFactor: async () => { throw answer(409, { error: 'The second factor is already on.' }) },
    }
    expect(await startSetup('correct horse battery', api))
      .toEqual({ kind: 'failed', message: 'The second factor is already on.', clearPassword: false })
  })

  it('says how long to wait when the attempts are counted', async () => {
    const api: SecondFactorSetupStarter = {
      setupSecondFactor: async () => { throw answer(429, { error: 'Too many failed attempts.' }, { 'Retry-After': '120' }) },
    }
    expect(await startSetup('correct horse battery', api))
      .toEqual({ kind: 'failed', message: 'Too many attempts. Try again in 2 minutes.', clearPassword: false })
  })
})

describe('confirmSetup', () => {
  const codes = { recovery_codes: ['k7qm2-x9cfd'] }

  it('turns it on and hands the ten codes once', async () => {
    const api: SecondFactorConfirmer = {
      confirmSecondFactor: async () => ({ recoveryCodes: ['k7qm2-x9cfd'] }),
    }
    expect(await confirmSetup('123456', api)).toEqual({ kind: 'on', codes: ['k7qm2-x9cfd'] })
  })

  it('a wrong code clears the field and says why', async () => {
    const api: SecondFactorConfirmer = {
      confirmSecondFactor: async () => { throw answer(400, { error: 'Wrong code.', code: 'wrong_code' }) },
    }
    expect(await confirmSetup('123456', api)).toEqual({
      kind: 'failed',
      message: 'Wrong code. Check that the app shows OpenMaintenance, and that your phone\'s clock is right.',
      clearCode: true,
      restart: false,
    })
  })

  it('an expired setup starts again from the password', async () => {
    const api: SecondFactorConfirmer = {
      confirmSecondFactor: async () => { throw answer(404, { error: 'No setup is open. Start again.' }) },
    }
    expect(await confirmSetup('123456', api)).toEqual({
      kind: 'failed',
      message: 'The setup expired. Start again.',
      clearCode: false,
      restart: true,
    })
  })

  it('a counted attempt says how long to wait', async () => {
    const api: SecondFactorConfirmer = {
      confirmSecondFactor: async () => { throw answer(429, {}, { 'Retry-After': '60' }) },
    }
    expect(await confirmSetup('123456', api)).toEqual({
      kind: 'failed',
      message: 'Too many attempts. Try again in 1 minute.',
      clearCode: false,
      restart: false,
    })
  })
})

describe('makeRecoveryCodes', () => {
  it('asks for the current password and brings new codes', async () => {
    const api: RecoveryCodesMaker = {
      regenerateSecondFactorRecoveryCodes: async () => ({ recoveryCodes: ['k7qm2-x9cfd'] }),
    }
    expect(await makeRecoveryCodes('correct horse battery', api))
      .toEqual({ kind: 'codes', codes: ['k7qm2-x9cfd'] })
  })

  it('shows the answer of a wrong current password, and clears the field', async () => {
    const api: RecoveryCodesMaker = {
      regenerateSecondFactorRecoveryCodes: async () => { throw answer(400, { error: 'The current password is wrong.', code: 'wrong_current_password' }) },
    }
    expect(await makeRecoveryCodes('wrong', api))
      .toEqual({ kind: 'failed', message: 'The current password is wrong.', clearPassword: true })
  })

  it('says the second factor is off', async () => {
    const api: RecoveryCodesMaker = {
      regenerateSecondFactorRecoveryCodes: async () => { throw answer(404, { error: 'The second factor is off.' }) },
    }
    expect(await makeRecoveryCodes('correct horse battery', api))
      .toEqual({ kind: 'failed', message: 'The second factor is off.', clearPassword: false })
  })
})

describe('disableSecondFactor', () => {
  it('asks for the current password and a code', async () => {
    const calls: { currentPassword: string, code: string }[] = []
    const api: SecondFactorDisabler = {
      async disableSecondFactor(req) {
        calls.push(req.secondFactorDisableRequest)
      },
    }
    expect(await disableSecondFactor('correct horse battery', 'k7qm2-x9cfd', api)).toEqual({ kind: 'off' })
    expect(calls).toEqual([{ currentPassword: 'correct horse battery', code: 'k7qm2-x9cfd' }])
  })

  it('shows the answer of a wrong current password, and clears that field', async () => {
    const api: SecondFactorDisabler = {
      disableSecondFactor: async () => { throw answer(400, { error: 'The current password is wrong.', code: 'wrong_current_password' }) },
    }
    expect(await disableSecondFactor('wrong', '000000', api))
      .toEqual({ kind: 'failed', message: 'The current password is wrong.', clearCode: false, clearPassword: true })
  })

  it('says what a wrong code says when turning it on, and clears the code field', async () => {
    const api: SecondFactorDisabler = {
      disableSecondFactor: async () => { throw answer(400, { error: 'Wrong code.', code: 'wrong_code' }) },
    }
    expect(await disableSecondFactor('correct horse battery', '000000', api))
      .toEqual({ kind: 'failed', message: 'Wrong code. Check that the app shows OpenMaintenance, and that your phone\'s clock is right.', clearCode: true, clearPassword: false })
  })

  it('says how long to wait when the attempts are counted', async () => {
    const api: SecondFactorDisabler = {
      disableSecondFactor: async () => { throw answer(429, undefined, { 'Retry-After': '60' }) },
    }
    expect(await disableSecondFactor('correct horse battery', '000000', api))
      .toEqual({ kind: 'failed', message: 'Too many attempts. Try again in 1 minute.', clearCode: false, clearPassword: false })
  })
})

describe('the Settings notice after turning it off', () => {
  it('is carried by the query string, and read once', () => {
    expect(secondFactorOffSearch).toBe('?second-factor=off')
    expect(secondFactorOffNotice('?second-factor=off')).toBe(true)
    expect(secondFactorOffNotice('')).toBe(false)
    expect(secondFactorOffNotice('?password=changed')).toBe(false)
  })
})

describe('the lines of the recovery-codes step', () => {
  it('say that the factor is on and that the other devices are out', () => {
    expect(turnedOnMessage()).toBe('The second factor is on.')
    expect(otherDevicesOutMessage()).toBe('Your other devices are signed out.')
  })
})

describe('recoveryCodesLeftText', () => {
  it('says no codes left, with the warning to make new ones', () => {
    expect(recoveryCodesLeftText(null)).toBe('No recovery codes left. Make new ones before you run out.')
    expect(recoveryCodesLeftText(0)).toBe('No recovery codes left. Make new ones before you run out.')
  })

  it('counts the codes left, and warns from three down', () => {
    expect(recoveryCodesLeftText(7)).toBe('7 recovery codes left.')
    expect(recoveryCodesLeftText(4)).toBe('4 recovery codes left.')
    expect(recoveryCodesLeftText(3)).toBe('3 recovery codes left. Make new ones before you run out.')
    expect(recoveryCodesLeftText(1)).toBe('1 recovery code left. Make new ones before you run out.')
  })
})

describe('the second-factor messages in French', () => {
  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: fr })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('says the status line in French', () => {
    expect(secondFactorLine({ kind: 'signed-in', username: 'alice', admin: false, secondFactor: false, recoveryCodesLeft: null }))
      .toEqual({ text: 'Désactivé', warning: false })
    expect(secondFactorLine({ kind: 'signed-in', username: 'alice', admin: false, secondFactor: true, recoveryCodesLeft: 7 }))
      .toEqual({ text: 'Activé · 7 codes de récupération restants', warning: false })
    expect(secondFactorLine({ kind: 'signed-in', username: 'alice', admin: false, secondFactor: true, recoveryCodesLeft: 1 }))
      .toEqual({ text: 'Activé · 1 code de récupération restant', warning: true })
    expect(secondFactorLine({ kind: 'signed-in', username: 'alice', admin: false, secondFactor: true, recoveryCodesLeft: 0 }))
      .toEqual({ text: 'Activé · aucun code de récupération restant', warning: true })
  })

  it('says the codes left in French', () => {
    expect(recoveryCodesLeftText(7)).toBe('7 codes de récupération restants.')
    expect(recoveryCodesLeftText(1)).toBe('1 code de récupération restant. Créez-en de nouveaux avant de ne plus en avoir.')
    expect(recoveryCodesLeftText(null)).toBe('Aucun code de récupération restant. Créez-en de nouveaux avant de ne plus en avoir.')
  })

  it('says the factor was turned off in French', () => {
    expect(turnedOffMessage()).toBe('Deuxième facteur désactivé.')
  })
})
