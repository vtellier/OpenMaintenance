import { i18n } from '@lingui/core'
import { ResponseError } from '@generated/api/runtime'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { failureOf, httpsRefusedMessage } from '@/lib/accountFailure'
import { createToken, emptyAgentForm } from '@/lib/agentTokens'
import { extractErrorMessage } from '@/lib/format'
import { cancelInvite, createInvite, removeAccount, setAdmin } from '@/lib/instance'
import { acceptInvite } from '@/lib/inviteForm'
import { changePassword, saveNewPassword } from '@/lib/passwordForm'
import { deleteEquipment } from '@/lib/equipmentForm'
import { deleteIntervention } from '@/lib/interventionForm'
import type { InterventionReading } from '@/lib/readingDoubt'
import { confirmSetup, disableSecondFactor } from '@/lib/secondFactor'
import { signIn, verifySessionCode } from '@/lib/signIn'
import { cancelSpaceInvite } from '@/lib/spaceInvites'
import { deleteTask, newTaskForm, saveTask } from '@/lib/taskForm'
import { writeFailureOf } from '@/lib/writeFailure'

beforeEach(() => i18n.loadAndActivate({ locale: 'fr-FR', messages: fr }))
afterEach(() => i18n.loadAndActivate({ locale: 'en-US', messages: en }))

const refusal = (status: number, code?: string, params?: object, headers: Record<string, string> = {}) =>
  new ResponseError(new Response(JSON.stringify({ error: 'The server sentence.', code, params }), { status, headers }))

const refuses = (err: unknown) => async (): Promise<never> => { throw err }

const tooShort = () => refusal(400, 'password_too_short', { min: 12 })
const tooShortText = 'Utilisez au moins 12 caractères.'
const form = { password: 'long enough password', repeat: 'long enough password' }

describe('the shared failure readers', () => {
  it('word a code, whatever the sentence of the server', async () => {
    expect(await extractErrorMessage(tooShort(), 'x')).toBe(tooShortText)
    expect(await writeFailureOf(tooShort())).toEqual({ kind: 'refused', reason: tooShortText, index: null })
    expect(await failureOf(tooShort(), { fallback: 'x' })).toEqual({ status: 400, message: tooShortText, code: 'password_too_short' })
    expect(await failureOf(tooShort(), { fallback: 'x', serverReason: false })).toMatchObject({ message: tooShortText })
  })

  it("show the server's sentence for a code the app does not know", async () => {
    const unknown = () => refusal(400, 'a_code_of_tomorrow')
    expect(await extractErrorMessage(unknown(), 'x')).toBe('The server sentence.')
    expect(await writeFailureOf(unknown())).toMatchObject({ reason: 'The server sentence.' })
    expect(await failureOf(unknown(), { fallback: 'x' })).toMatchObject({ message: 'The server sentence.' })
    expect(await failureOf(unknown(), { fallback: 'x', serverReason: false })).toMatchObject({ message: 'The server sentence.' })
    expect(await failureOf(refusal(400), { fallback: 'x', serverReason: false })).toMatchObject({ message: 'x' })
  })

  it("show the server's sentence for a code the app does not know on the writes with a fixed text", async () => {
    const unknown = () => refuses(refusal(409, 'a_code_of_tomorrow'))
    const server = 'The server sentence.'
    expect(await saveTask(newTaskForm(), { equipmentId: 1, taskId: null, tracksHours: false }, 's', { createTask: unknown(), updateTask: unknown() }))
      .toMatchObject({ failure: server })
    expect(await deleteTask(1, { deleteTask: unknown() })).toBe(server)
    expect(await deleteEquipment(1, { deleteEquipment: unknown() })).toBe(server)
    expect(await deleteIntervention({ id: 1 } as InterventionReading, { equipments: [], tasks: [], interventions: [] }, { deleteIntervention: unknown() }))
      .toEqual({ error: server })
    expect(await cancelSpaceInvite(1, { deleteInvite: unknown() })).toBe(server)
    expect(await signIn({ username: 'a', password: 'b' }, { createSession: unknown() })).toMatchObject({ message: server })
  })

  it('keep the sentence of the page for plain HTTP, and word another 403 by its code', async () => {
    const options = { fallback: 'x', https: httpsRefusedMessage(true) }
    expect(await failureOf(refusal(403, 'https_required'), options)).toMatchObject({
      message: 'Utilisez HTTPS pour vous connecter\u00a0: votre mot de passe traverserait le réseau sans être chiffré.',
    })
    expect(await failureOf(refusal(403, 'admin_only'), options)).toMatchObject({ message: 'Seul un administrateur peut faire cela.' })
    expect(httpsRefusedMessage()).toBe('Utilisez HTTPS\u00a0: votre mot de passe traverserait le réseau sans être chiffré.')
  })

  it('say how long to wait on any 429', async () => {
    expect(await failureOf(refusal(429, 'too_busy', undefined, { 'Retry-After': '5' }), { fallback: 'x' }))
      .toMatchObject({ message: 'Trop de tentatives. Réessayez dans 1 minute.' })
  })
})

describe('the account flows, in French', () => {
  it('sign-in and its code step', async () => {
    expect(await signIn({ username: 'a', password: 'b' }, { createSession: refuses(refusal(401, 'wrong_credentials')) }))
      .toMatchObject({ message: "Nom d'utilisateur ou mot de passe incorrect." })
    expect(await verifySessionCode('000000', { secondFactorCode: refuses(refusal(400, 'wrong_code')) }))
      .toMatchObject({ message: "Code incorrect. Si vous venez d'utiliser un code, attendez le suivant." })
  })

  it('set password, change password and the invite', async () => {
    expect(await saveNewPassword('t', form, { setPassword: refuses(refusal(404, 'link_expired')) })).toMatchObject({
      message: 'Ce lien a expiré ou a déjà été utilisé. Demandez-en un nouveau à la personne qui gère cette instance OpenMaintenance.',
    })
    expect(await changePassword({ currentPassword: 'c', newPassword: form.password, repeat: form.repeat },
      { changePassword: refuses(tooShort()) })).toMatchObject({ message: tooShortText })
    expect(await acceptInvite('t', { username: 'carol', ...form }, { useInvite: refuses(refusal(400, 'username_taken')) }))
      .toEqual({ kind: 'failed', field: 'username', message: "Ce nom d'utilisateur est déjà pris." })
  })

  it('the second factor', async () => {
    expect(await confirmSetup('000000', { confirmSecondFactor: refuses(refusal(404, 'no_setup_open')) }))
      .toMatchObject({ message: 'La configuration a expiré. Recommencez.', restart: true })
    expect(await confirmSetup('000000', { confirmSecondFactor: refuses(refusal(400, 'wrong_code')) })).toMatchObject({
      message: "Code incorrect. Vérifiez que l'application affiche OpenMaintenance et que l'horloge de votre téléphone est à l'heure.",
    })
    expect(await disableSecondFactor('p', '000000', { disableSecondFactor: refuses(refusal(404, 'second_factor_off')) }))
      .toMatchObject({ message: 'Le deuxième facteur est désactivé.' })
  })

  it('the accounts and the invites of the instance', async () => {
    const api = (err: unknown) => ({ setAccountAdmin: refuses(err), deleteAccount: refuses(err), createInvite: refuses(err), deleteInvite: refuses(err) })
    expect(await setAdmin('bob', true, api(refusal(409, 'last_admin')))).toBe("L'instance a besoin d'au moins un administrateur.")
    expect(await setAdmin('bob', true, api(refusal(404, 'no_such_account')))).toBe("Ce compte n'existe plus.")
    expect(await removeAccount('bob', api(refusal(409, 'last_admin')))).toBe("L'instance a besoin d'au moins un administrateur.")
    expect(await createInvite('o', api(refusal(403, 'admin_only')))).toEqual({ message: 'Seul un administrateur peut faire cela.' })
    expect(await cancelInvite(1, api(refusal(404, 'no_such_invite')))).toBeNull()
  })

  it('the access tokens', async () => {
    expect(await createToken(emptyAgentForm, { createAccessToken: refuses(refusal(409, 'too_many_tokens', { max: 20 })) }))
      .toMatchObject({ message: "Vous avez déjà 20 jetons d'accès\u00a0: révoquez-en un d'abord." })
  })
})
