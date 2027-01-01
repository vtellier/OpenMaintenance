import { i18n } from '@lingui/core'
import type { ErrorCode } from '@generated/api/models/ErrorCode'
import { counted } from '@/lib/durationText'
import { formatCalendarDate, formatHours, formatMegabytes, formatNumber } from '@/lib/locale'

type Params = Record<string, unknown>

export const ownersOnlyText = () => i18n._('Only an owner can do this.')
export const noSuchMemberText = () => i18n._('This account is no longer in the space.')
export const addressTakenText = () => i18n._('This address is taken.')
export const changedSinceText = () => i18n._('Something changed since. Delete these jobs from the history instead.')

function withNumbers(params: Params, names: string[], words: (...values: number[]) => string): string | null {
  const values = names.map(name => params[name])
  return values.every(value => typeof value === 'number') ? words(...values) : null
}

function withDatedReading(params: Params, words: (values: { hours: string, date: string }) => string): string | null {
  const { hours, date } = params
  return typeof hours === 'number' && typeof date === 'string'
    ? words({ hours: formatHours(hours), date: formatCalendarDate(date) })
    : null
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
  name_required: () => i18n._('Name is required'),
  group_name_taken: () => i18n._('A group with this name already exists'),
  group_not_found: () => i18n._('Group not found'),
  equipment_not_found: () => i18n._('Equipment not found'),
  hours_negative: () => i18n._('Hours cannot be negative'),
  decommissioning_future: () => i18n._('Decommissioning date cannot be in the future'),
  decommissioning_before_commissioning: () => i18n._('Decommissioning date cannot be before the commissioning date'),
  hours_not_tracked: () => i18n._('equipment does not track hours'),
  replacement_untracked: () => i18n._('An hour-meter replacement needs an equipment that tracks hours'),
  replacement_date_taken: () => i18n._('This equipment already has an hour-meter replacement on that date'),
  replacement_strands_readings: p => withNumbers(p, ['count'], count =>
    i18n._('{count, plural, one {{amount} intervention of this equipment has a reading outside the counter period this replacement would give it} other {{amount} interventions of this equipment have readings outside the counter period this replacement would give them}}', counted(count))),
  hours_below_new_counter: p => withDatedReading(p, values =>
    i18n._("Hours cannot be below {hours}, the new counter's first reading at the hour-meter replacement of {date}", values)),
  hours_above_old_counter: p => withDatedReading(p, values =>
    i18n._("Hours cannot be above {hours}, the old counter's last reading at the hour-meter replacement of {date}", values)),
  task_not_found: () => i18n._('Task not found'),
  task_interval_required: () => i18n._('Give an interval in months or in hours.'),
  months_interval_too_small: p => withNumbers(p, ['min'], min =>
    i18n._('The interval in months must be at least {min}.', { min: formatNumber(min) })),
  hours_interval_too_small: p => withNumbers(p, ['min'], min =>
    i18n._('The interval in hours must be at least {min}.', { min: formatNumber(min) })),
  hours_interval_untracked: () => i18n._('An interval in hours needs an equipment that tracks hours.'),
  hidden_hours_interval: () => i18n._('The interval in hours cannot be changed while the equipment does not track hours.'),
  tasks_refused: () => i18n._('Some tasks are refused: nothing is created.'),
  tasks_count: p => withNumbers(p, ['min', 'max'], (min, max) =>
    i18n._('Give {min} to {max} tasks.', { min: formatNumber(min), max: formatNumber(max) })),
  task_name_taken: () => i18n._('This equipment already has a task with this name.'),
  task_name_twice: p => withNumbers(p, ['place'], place =>
    i18n._('This name is twice in the list, first at place {place}.', { place: formatNumber(place) })),
  set_aside_note_required: () => i18n._('Say what the task needs'),
  set_aside_note_too_long: p => withNumbers(p, ['max'], max =>
    i18n._('{count, plural, one {Who or what takes at most {amount} character.} other {Who or what takes at most {amount} characters.}}', counted(max))),
  set_aside_until_past: () => i18n._('The return date must be after today.'),
  set_aside_since_future: () => i18n._('The set-aside date cannot be after today.'),
  equipment_out_of_service: () => i18n._('The equipment is out of service.'),
  changed_since: changedSinceText,
  intervention_not_found: () => i18n._('Job not found'),
  intervention_date_future: () => i18n._('The date cannot be in the future.'),
  task_equipment_fixed: () => i18n._("A job on a task is on the task's equipment: pick another task instead."),
  jobs_count: p => withNumbers(p, ['min', 'max'], (min, max) =>
    i18n._('Log {min} to {max} jobs at a time.', { min: formatNumber(min), max: formatNumber(max) })),
  file_too_large: p => withNumbers(p, ['max'], max => i18n._('file exceeds the {size} limit', { size: formatMegabytes(max) })),
  photo_type_not_allowed: () => i18n._('only JPEG, PNG, WebP, GIF, HEIC and AVIF images are allowed'),
  photo_unreadable: () => i18n._('this photo could not be read'),
  photo_too_many_pixels: p => withNumbers(p, ['max'], max =>
    i18n._('the photo has more than {max} megapixels', { max: formatNumber(max) })),
  file_not_found: () => i18n._('File not found'),
  request_too_large: p => withNumbers(p, ['max'], max =>
    i18n._('the request is too large: at most {size}', { size: formatMegabytes(max) })),
  cross_site: () => i18n._('Request refused: it comes from another site.'),
  sign_in_required: () => i18n._('Sign in to continue.'),
  photo_not_on_equipment: () => i18n._('Photo not found on this equipment'),
  photos_changed: () => i18n._('The photos have changed. Close and try again.'),
  search_too_short: p => withNumbers(p, ['min'], min =>
    i18n._('{count, plural, one {Type at least {amount} character} other {Type at least {amount} characters}}', counted(min))),
  search_too_long: p => withNumbers(p, ['max'], max =>
    i18n._('{count, plural, one {Type at most {amount} character} other {Type at most {amount} characters}}', counted(max))),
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
