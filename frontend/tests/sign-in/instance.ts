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
