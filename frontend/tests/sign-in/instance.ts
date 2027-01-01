import { execFileSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import path from 'node:path'
import { API } from '../target'

/**
 * The sign-in specs' own instance: a binary that `scripts/test-prod.sh` runs
 * from `OM_TEST_SERVER_DIR`, with its own database. Accounts are made with the
 * binary's `account add` command, as an operator does, and passwords through
 * the set-password API. Both use plain `fetch`/`execFile`, so no browser is
 * signed in by the set-up.
 */

const serverDir = process.env.OM_TEST_SERVER_DIR
if (!serverDir) throw new Error('OM_TEST_SERVER_DIR is not set: run the sign-in specs with `pnpm test:sign-in`.')
const binary = path.join(serverDir, 'openmaintenance')

/** The long password every account gets unless a spec chooses one. */
export const PASSWORD = 'correct horse battery staple'

let counter = 0

/** A username no other spec uses: 3 to 32 characters of a-z, 0-9, `.`, `_` and `-`. */
export function uniqueUsername(prefix: string): string {
  counter += 1
  return `${prefix}-${Date.now().toString(36)}-${counter}`
}

function runCommand(...args: string[]): string {
  return execFileSync(binary, args, { cwd: serverDir, encoding: 'utf8' })
}

/** The token of the set-password link a command printed. */
function tokenIn(output: string): string {
  const match = output.match(/\/set-password#([A-Za-z0-9_-]+)/)
  if (!match) throw new Error(`No set-password link in the command's output:\n${output}`)
  return match[1]
}

/** `openmaintenance account add`: the account's set-password token. Turns sign-in on. */
export function addAccount(username: string, options: { admin?: boolean } = {}): string {
  return tokenIn(runCommand('account', 'add', username, ...(options.admin ? ['--admin'] : [])))
}

/** `openmaintenance account reset-password`: a new set-password token; ends the account's sessions. */
export function resetPassword(username: string): string {
  return tokenIn(runCommand('account', 'reset-password', username))
}

/** Uses a set-password token, as the set-password page does, without signing a browser in. */
export async function choosePassword(token: string, password = PASSWORD): Promise<void> {
  const res = await fetch(`${API}/set-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, password }),
  })
  if (res.status !== 204) throw new Error(`POST /set-password: ${res.status} ${await res.text()}`)
}

/** An account that can sign in: made, with its password chosen. */
export async function createAccount(username: string, options: { admin?: boolean, password?: string } = {}): Promise<void> {
  await choosePassword(addAccount(username, options), options.password)
}

/** Signs an account in through the API with plain `fetch`, so no browser is signed in. Resolves to the session's `Cookie` header. */
export async function sessionCookie(username: string, password = PASSWORD): Promise<string> {
  const signIn = await fetch(`${API}/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  if (!signIn.ok) throw new Error(`POST /session: ${signIn.status} ${await signIn.text()}`)
  return signIn.headers.getSetCookie().map(c => c.split(';')[0]).join('; ')
}

/**
 * An account that can sign in and owns a space, made as a signed-in person does:
 * `account add` puts an account in no space. Resolves to the space's slug.
 */
export async function createAccountWithSpace(username: string, spaceName = 'Home'): Promise<string> {
  await createAccount(username)
  const cookie = await sessionCookie(username)
  const res = await fetch(`${API}/spaces`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ name: spaceName }),
  })
  if (res.status !== 201) throw new Error(`POST /spaces: ${res.status} ${await res.text()}`)
  return (await res.json()).slug
}

/**
 * A new account that joins the space at `slug` as a member, through an invite
 * its owner makes, as people do. Resolves when it is in.
 */
export async function createMember(slug: string, ownerUsername: string, username: string): Promise<void> {
  await createAccount(username)
  const owner = await sessionCookie(ownerUsername)
  const invite = await fetch(`${API}/spaces/${slug}/invites`, { method: 'POST', headers: { Cookie: owner } })
  if (invite.status !== 201) throw new Error(`POST /spaces/${slug}/invites: ${invite.status} ${await invite.text()}`)
  const { token } = await invite.json()
  const join = await fetch(`${API}/invite/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: await sessionCookie(username) },
    body: JSON.stringify({ token }),
  })
  if (join.status !== 200) throw new Error(`POST /invite/join: ${join.status} ${await join.text()}`)
}

/** The token of an invite into the space at `slug`, made through the API by one of its owners. */
export async function createSpaceInviteToken(slug: string, ownerUsername: string): Promise<string> {
  const res = await fetch(`${API}/spaces/${slug}/invites`, { method: 'POST', headers: { Cookie: await sessionCookie(ownerUsername) } })
  if (res.status !== 201) throw new Error(`POST /spaces/${slug}/invites: ${res.status} ${await res.text()}`)
  return (await res.json()).token
}

/** The token of the admin's invite (into no space), made through the API by an admin. */
export async function createAdminInviteToken(adminUsername: string): Promise<string> {
  const res = await fetch(`${API}/invites`, { method: 'POST', headers: { Cookie: await sessionCookie(adminUsername) } })
  if (res.status !== 201) throw new Error(`POST /invites: ${res.status} ${await res.text()}`)
  return (await res.json()).token
}

/** Cancels every pending invite into the space, as one of its owners. */
export async function cancelSpaceInvites(slug: string, ownerUsername: string): Promise<void> {
  const cookie = await sessionCookie(ownerUsername)
  const pending: { id: number }[] = await (await fetch(`${API}/spaces/${slug}/invites`, { headers: { Cookie: cookie } })).json()
  for (const invite of pending) {
    const res = await fetch(`${API}/invites/${invite.id}`, { method: 'DELETE', headers: { Cookie: cookie } })
    if (res.status !== 204) throw new Error(`DELETE /invites/${invite.id}: ${res.status} ${await res.text()}`)
  }
}

/** Turns an account's second factor on through the API, so no browser is signed in. */
export async function turnOnSecondFactor(username: string): Promise<void> {
  const Cookie = await sessionCookie(username)
  const post = async (path: string, body: unknown) => {
    const res = await fetch(`${API}/account/second-factor/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie },
      body: JSON.stringify(body),
    })
    if (!res.ok) throw new Error(`POST /account/second-factor/${path}: ${res.status} ${await res.text()}`)
    return res.json()
  }
  const { key } = await post('setup', { current_password: PASSWORD })
  await post('confirm', { code: totpCode(key) })
}

const base32Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/** Decodes the base32 setup key an app reads (RFC 4648, no padding). */
function base32Decode(input: string): Buffer {
  const out: number[] = []
  let bits = 0
  let value = 0
  for (const char of input.replace(/=+$/, '').toUpperCase()) {
    const index = base32Alphabet.indexOf(char)
    if (index === -1) throw new Error(`Not a base32 character: ${char}`)
    value = (value << 5) | index
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

/**
 * The 6-digit code an authenticator app shows for the base32 setup key
 * (RFC 6238: HMAC-SHA-1, 30 seconds, 6 digits) — what the second-factor
 * specs type where a person reads their phone.
 */
export function totpCode(key: string, when = Date.now()): string {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(when / 1000 / 30)))
  const sum = createHmac('sha1', base32Decode(key)).update(counter).digest()
  const offset = sum[sum.length - 1] & 0x0f
  const binary = ((sum[offset] & 0x7f) << 24) | (sum[offset + 1] << 16) | (sum[offset + 2] << 8) | sum[offset + 3]
  return String(binary % 1_000_000).padStart(6, '0')
}

/** An access token made through the API, so a spec can list and revoke it. Resolves to the token itself. */
export async function createAccessToken(username: string, body: { name: string, spaces: string[], level?: string, lifetime?: string }): Promise<string> {
  const res = await fetch(`${API}/account/tokens`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: await sessionCookie(username) },
    body: JSON.stringify({ ...body, current_password: PASSWORD }),
  })
  if (res.status !== 201) throw new Error(`POST /account/tokens: ${res.status} ${await res.text()}`)
  return (await res.json()).token
}

/** Set the account's language and region through the API. Resolves when set. */
export async function setAccountLocale(username: string, language: string | null, region: string | null): Promise<void> {
  const res = await fetch(`${API}/account/locale`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: await sessionCookie(username) },
    body: JSON.stringify({ language, region }),
  })
  if (res.status !== 204) throw new Error(`PUT /account/locale: ${res.status} ${await res.text()}`)
}
