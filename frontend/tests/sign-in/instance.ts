import { execFileSync } from 'node:child_process'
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
