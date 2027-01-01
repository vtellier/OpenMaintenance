import { i18n } from '@lingui/core'
import type { SecondFactorSetupResponse } from '@generated/api/models/SecondFactorSetupResponse'
import type { SecondFactorSetupRequest } from '@generated/api/models/SecondFactorSetupRequest'
import type { SecondFactorConfirmRequest } from '@generated/api/models/SecondFactorConfirmRequest'
import type { SecondFactorDisableRequest } from '@generated/api/models/SecondFactorDisableRequest'
import type { RecoveryCodesResponse } from '@generated/api/models/RecoveryCodesResponse'
import { failureOf, httpsRefusedMessage } from '@/lib/accountFailure'
import { counted } from '@/lib/durationText'
import type { AccountView } from '@/lib/passwordForm'

// The second factor's turn-on and its recovery codes (doc/gui/settings.md,
// "Second factor page"; the rules are in doc/accounts.md).

/** The `code` the backend gives a wrong code with. */
const wrongCodeCode = 'wrong_code'

/** The `code` the backend gives a wrong current password with: the page empties that field. */
const wrongPasswordCode = 'wrong_current_password'

/** What a wrong code says, turning the second factor on as turning it off. */
function wrongCodeMessage(): string {
  return i18n._("Wrong code. Check that the app shows OpenMaintenance, and that your phone's clock is right.")
}

/** The status line of Settings → Account: Off, or On with the codes left. */
export function secondFactorLine(view: Extract<AccountView, { kind: 'signed-in' }>): { text: string, warning: boolean } {
  if (!view.secondFactor) return { text: i18n._('Off'), warning: false }
  const left = view.recoveryCodesLeft
  if (left === null || left === 0) return { text: i18n._('On · no recovery codes left'), warning: true }
  return {
    text: i18n._('{count, plural, one {On · {amount} recovery code left} other {On · {amount} recovery codes left}}', counted(left)),
    warning: left <= 3,
  }
}

/** The setup key as the person reads it: groups of 4 characters. */
export function keyInGroupsOf4(key: string): string {
  return key.replace(/(.{4})(?=.)/g, '$1 ')
}

/** What Copy puts on the clipboard: the codes, one per line. */
export function recoveryCodesText(codes: string[]): string {
  return codes.join('\n')
}

/** What Download saves: a line naming the instance and the account, then the codes. */
export function recoveryCodesFile(codes: string[], instance: string, username: string): string {
  return i18n._('{instance} recovery codes for {username}', { instance, username }) + '\n' + recoveryCodesText(codes)
}

/** The lines of the step that shows the codes once. */
export function turnedOnMessage(): string {
  return i18n._('The second factor is on.')
}

export function otherDevicesOutMessage(): string {
  return i18n._('Your other devices are signed out.')
}

/** The file the recovery codes download as. */
export const recoveryCodesFilename = 'openmaintenance-recovery-codes.txt'

/** The parts of the browser the codes step copies and downloads through. */
export interface RecoveryCodesOutlets {
  /** `navigator.clipboard.writeText`; missing where the clipboard is (plain http on the LAN). */
  writeText?: (text: string) => Promise<void>
  download: (filename: string, text: string) => void
}

/**
 * Copies the codes to the clipboard and resolves to the message to show; the
 * file is downloaded instead when the clipboard is unavailable, as the
 * export does.
 */
export async function copyRecoveryCodes(
  codes: string[], instance: string, username: string, outlets: RecoveryCodesOutlets,
): Promise<string> {
  const file = recoveryCodesFile(codes, instance, username)
  try {
    if (!outlets.writeText) throw new Error('No clipboard')
    await outlets.writeText(recoveryCodesText(codes))
    return i18n._('Copied the codes to the clipboard.')
  } catch {
    outlets.download(recoveryCodesFilename, file)
    return i18n._('Clipboard unavailable — downloaded {filename}', { filename: recoveryCodesFilename })
  }
}

/** The browser's own check before a code is sent: the 6 digits an app shows. */
export function isAppCode(code: string): boolean {
  return /^\d{6}$/.test(code)
}

/** The part of the generated AccountsApi that the turn-on starts through. */
export interface SecondFactorSetupStarter {
  setupSecondFactor(req: { secondFactorSetupRequest: SecondFactorSetupRequest }): Promise<SecondFactorSetupResponse>
}

export type StartSetupResult =
  | { kind: 'setup', setup: SecondFactorSetupResponse }
  | { kind: 'failed', message: string, clearPassword: boolean }

/** Asks for the current password and brings the setup key, the otpauth link and the QR code. */
export async function startSetup(currentPassword: string, api: SecondFactorSetupStarter): Promise<StartSetupResult> {
  try {
    const setup = await api.setupSecondFactor({ secondFactorSetupRequest: { currentPassword } })
    return { kind: 'setup', setup }
  } catch (err: unknown) {
    const failure = await failureOf(err, { fallback: i18n._('Could not start the setup. Try again.'), https: httpsRefusedMessage() })
    return { kind: 'failed', message: failure.message, clearPassword: failure.code === wrongPasswordCode }
  }
}

/** The part of the generated AccountsApi that the first code confirms through. */
export interface SecondFactorConfirmer {
  confirmSecondFactor(req: { secondFactorConfirmRequest: SecondFactorConfirmRequest }): Promise<RecoveryCodesResponse>
}

export type ConfirmResult =
  | { kind: 'on', codes: string[] }
  | { kind: 'failed', message: string, clearCode: boolean, restart: boolean }

/** Sends the first code; on success the ten recovery codes are shown once. */
export async function confirmSetup(code: string, api: SecondFactorConfirmer): Promise<ConfirmResult> {
  try {
    const answer = await api.confirmSecondFactor({ secondFactorConfirmRequest: { code } })
    return { kind: 'on', codes: answer.recoveryCodes }
  } catch (err: unknown) {
    const failure = await failureOf(err, {
      fallback: i18n._('Could not check the code. Try again.'),
      byStatus: { 404: i18n._('The setup expired. Start again.') },
    })
    if (failure.code === wrongCodeCode) {
      return {
        kind: 'failed',
        message: wrongCodeMessage(),
        clearCode: true,
        restart: false,
      }
    }
    return { kind: 'failed', message: failure.message, clearCode: false, restart: failure.status === 404 }
  }
}

/** The part of the generated AccountsApi that new recovery codes go through. */
export interface RecoveryCodesMaker {
  regenerateSecondFactorRecoveryCodes(req: { secondFactorSetupRequest: SecondFactorSetupRequest }): Promise<RecoveryCodesResponse>
}

export type MakeRecoveryCodesResult =
  | { kind: 'codes', codes: string[] }
  | { kind: 'failed', message: string, clearPassword: boolean }

/** Asks for the current password and brings ten new codes; the old ones stop working. */
export async function makeRecoveryCodes(currentPassword: string, api: RecoveryCodesMaker): Promise<MakeRecoveryCodesResult> {
  try {
    const answer = await api.regenerateSecondFactorRecoveryCodes({ secondFactorSetupRequest: { currentPassword } })
    return { kind: 'codes', codes: answer.recoveryCodes }
  } catch (err: unknown) {
    const failure = await failureOf(err, { fallback: i18n._('Could not make new codes. Try again.'), https: httpsRefusedMessage() })
    return { kind: 'failed', message: failure.message, clearPassword: failure.code === wrongPasswordCode }
  }
}

/** The part of the generated AccountsApi that turning it off goes through. */
export interface SecondFactorDisabler {
  disableSecondFactor(req: { secondFactorDisableRequest: SecondFactorDisableRequest }): Promise<unknown>
}

export type DisableResult =
  | { kind: 'off' }
  | { kind: 'failed', message: string, clearCode: boolean, clearPassword: boolean }

/**
 * Turns the second factor off: the current password and a code, from the app
 * or a recovery code — the last use of one before it is lost. No session
 * ends (doc/accounts.md, "Turning it off").
 */
export async function disableSecondFactor(currentPassword: string, code: string, api: SecondFactorDisabler): Promise<DisableResult> {
  try {
    await api.disableSecondFactor({ secondFactorDisableRequest: { currentPassword, code } })
    return { kind: 'off' }
  } catch (err: unknown) {
    const failure = await failureOf(err, { fallback: i18n._('Could not turn it off. Try again.'), https: httpsRefusedMessage() })
    const wrongCode = failure.code === wrongCodeCode
    return {
      kind: 'failed',
      message: wrongCode ? wrongCodeMessage() : failure.message,
      clearCode: wrongCode,
      clearPassword: failure.code === wrongPasswordCode,
    }
  }
}

/** The query string Turn off sends the browser back to Settings with. */
export const secondFactorOffSearch = '?second-factor=off'

/** Whether Settings opens right after the second factor was turned off. */
export function secondFactorOffNotice(search: string): boolean {
  return new URLSearchParams(search).get('second-factor') === 'off'
}

export function turnedOffMessage(): string {
  return i18n._('Second factor turned off.')
}

export function recoveryCodesLeftText(left: number | null): string {
  if (left === null || left === 0) return i18n._('No recovery codes left. Make new ones before you run out.')
  return left <= 3
    ? i18n._('{count, plural, one {{amount} recovery code left. Make new ones before you run out.} other {{amount} recovery codes left. Make new ones before you run out.}}', counted(left))
    : i18n._('{count, plural, one {{amount} recovery code left.} other {{amount} recovery codes left.}}', counted(left))
}
