import { i18n } from '@lingui/core'
import type { ErrorCode } from '@generated/api/models/ErrorCode'
import { counted } from '@/lib/durationText'
import { formatHours, formatNumber } from '@/lib/locale'

type Params = Record<string, unknown>

export const ownersOnlyText = () => i18n._('Only an owner can do this.')
export const noSuchMemberText = () => i18n._('This account is no longer in the space.')
export const addressTakenText = () => i18n._('This address is taken.')

function withNumbers(params: Params, names: string[], words: (...values: number[]) => string): string | null {
  const values = names.map(name => params[name])
  return values.every(value => typeof value === 'number') ? words(...values) : null
}

const wordings: Record<ErrorCode, (params: Params) => string | null> = {
  wrong_credentials: () => i18n._('Wrong username or password.'),
  https_required: () => i18n._('Use HTTPS: your password would cross the network unencrypted.'),
  too_many_attempts: () => i18n._('Too many attempts. Try again later.'),
  too_busy: () => i18n._('Too many requests at once. Try again in a moment.'),
  wrong_current_password: () => i18n._('The current password is wrong.'),
  password_too_short: p => withNumbers(p, ['min'], min =>
    i18n._('{count, plural, one {Use at least {amount} character.} other {Use at least {amount} characters.}}', counted(min))),
  password_too_long: p => withNumbers(p, ['max'], max =>
    i18n._('{count, plural, one {Use at most {amount} character.} other {Use at most {amount} characters.}}', counted(max))),
  password_is_username: () => i18n._('The password must not be the username.'),
  password_too_common: () => i18n._('This password is too common. Choose another one.'),
  username_invalid: p => withNumbers(p, ['min', 'max'], (min, max) =>
    i18n._('A username has {min} to {max} characters: letters a-z, digits, ".", "_" and "-".', { min: formatNumber(min), max: formatNumber(max) })),
  username_taken: () => i18n._('This username is taken.'),
  link_expired: () => i18n._('This link has expired or was already used. Ask the person who runs this OpenMaintenance for a new one.'),
  invite_expired: () => i18n._('This invite has expired or was already used. Ask the person who sent it for a new one.'),
  wrong_code: () => i18n._('Wrong code.'),
  second_factor_on: () => i18n._('The second factor is already on.'),
  second_factor_off: () => i18n._('The second factor is off.'),
  no_setup_open: () => i18n._('No setup is open. Start again.'),
  unsupported_language: () => i18n._('This language is not available.'),
  unknown_region: () => i18n._('This region is not known.'),
  admin_only: () => i18n._('Only an admin can do this.'),
  own_account: () => i18n._('You cannot do this to your own account.'),
  no_such_account: () => i18n._('This account no longer exists.'),
  last_admin: () => i18n._('The instance needs at least one admin.'),
  no_such_invite: () => i18n._('This invite no longer exists.'),
  token_name_invalid: p => withNumbers(p, ['min', 'max'], (min, max) =>
    i18n._('The name must be {min} to {max} characters, on one line.', { min: formatNumber(min), max: formatNumber(max) })),
  too_many_tokens: p => withNumbers(p, ['max'], max =>
    i18n._('{count, plural, one {You have {amount} access token already: revoke one first.} other {You have {amount} access tokens already: revoke one first.}}', counted(max))),
  password_changed: () => i18n._('Your password changed meanwhile: try again.'),
  token_not_found: () => i18n._('This token no longer exists.'),
  space_not_found: () => i18n._('Space not found'),
  owners_only: ownersOnlyText,
  space_name_required: () => i18n._('Name is required'),
  space_name_too_long: p => withNumbers(p, ['max'], max =>
    i18n._('{count, plural, one {Name needs at most {amount} character.} other {Name needs at most {amount} characters.}}', counted(max))),
  space_address_length: p => withNumbers(p, ['min', 'max'], (min, max) =>
    i18n._('The address needs {min} to {max} characters.', { min: formatNumber(min), max: formatNumber(max) })),
  space_address_characters: () => i18n._('The address can only have the letters a to z in lower case, digits and -.'),
  space_address_dash: () => i18n._('The address cannot start or end with -.'),
  space_address_taken: addressTakenText,
  no_such_member: noSuchMemberText,
  last_owner: () => i18n._('A space needs at least one owner.'),
  last_owner_of_space: () => i18n._('This account is the last owner of a space.'),
  invite_creates_account: () => i18n._('This invite creates an account: sign out to use it.'),
  already_member: () => i18n._('You are already a member of this space.'),
  reading_lower: p => withNumbers(p, ['current'], current =>
    i18n._('hours cannot be lower than the current reading ({current})', { current: formatHours(current) })),
  reading_not_first: () => i18n._('hours is only the first reading of an hour-meter being turned on: nothing was changed. A later reading is raised or confirmed on its own, and a wrong one is corrected in the app.'),
}

export function refusalText(code: unknown, params: Params = {}): string | null {
  if (typeof code !== 'string' || !Object.hasOwn(wordings, code)) return null
  return wordings[code as ErrorCode](params)
}

export function refusalReason(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null
  const { error, code, params } = body as { error?: unknown, code?: unknown, params?: Params | null }
  return refusalText(code, params ?? {}) ?? (typeof error === 'string' ? error : null)
}
