import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { i18n } from '@lingui/core'
import { Trans } from '@lingui/react/macro'
import { AccountsApi, SpacesApi } from '@generated/api'
import type { Space } from '@generated/api/models/Space'
import { apiConfig } from '@/api/config'
import { ConfirmModal } from '@/components/ConfirmModal'
import { DrawingPicker } from '@/components/DrawingPicker'
import { SpaceGone } from '@/components/SpaceGone'
import { SpaceInvites } from '@/components/SpaceInvites'
import { SpaceMembers } from '@/components/SpaceMembers'
import { responseOf } from '@/lib/format'
import { accountViewOf } from '@/lib/passwordForm'
import { spacePath } from '@/lib/spaceAddress'
import { leaveSpace, memberRowsOf, runMemberAction } from '@/lib/spaceMembers'
import type { MemberAction, MemberRow } from '@/lib/spaceMembers'
import {
  addressHint, addressWarning, backHref, canSaveSpace, isOwner, isValidSlug, saveSpace, savedHash, spaceFormOf, wasJustSaved,
} from '@/lib/spaceSettings'
import type { SpaceForm } from '@/lib/spaceSettings'
import { MAX_SPACE_NAME, spaceGone } from '@/lib/spaces'

const spacesApi = new SpacesApi(apiConfig)
const accountsApi = new AccountsApi(apiConfig)

/** Everything the page shows, loaded together. */
interface Loaded {
  space: Space
  members: MemberRow[]
  me: string | null
}

/**
 * The space page (doc/gui/spaces.md, "Space page"): name and address for an
 * owner, the members with their roles, the invites for an owner, leaving, and
 * Delete for an owner. Every member sees it; the role decides what can change.
 */
export function SpacePage({ slug }: { slug: string }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  // The space is gone since the page opened: deleted, or the account removed.
  const [gone, setGone] = useState(false)
  // Null until the space has loaded.
  const [form, setForm] = useState<SpaceForm | null>(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(() => wasJustSaved(window.location.hash))
  const [nameError, setNameError] = useState<string | null>(null)
  const [addressError, setAddressError] = useState<string | null>(null)
  // What the last members action or leave said when it failed, under the list.
  const [actionError, setActionError] = useState<string | null>(null)
  const [acting, setActing] = useState(false)
  const [confirmLeave, setConfirmLeave] = useState(false)
  // Counts the reloads, so that an older answer never overwrites a newer one.
  const reloads = useRef(0)
  const nameId = useId()
  const addressId = useId()

  // The flag is read once; the address goes back to the plain one.
  useEffect(() => {
    if (window.location.hash === savedHash) window.history.replaceState(null, '', window.location.pathname + window.location.search)
  }, [])

  const reload = useCallback(async (signal?: AbortSignal) => {
    const call = ++reloads.current
    try {
      const [spaces, members, session] = await Promise.all([
        spacesApi.listSpaces({ signal }),
        spacesApi.listSpaceMembers({ slug }, { signal }),
        accountsApi.getSession({ signal }),
      ])
      if (signal?.aborted || call !== reloads.current) return
      const space = spaces.find(s => s.slug === slug)
      if (!space) {
        setGone(true)
        return
      }
      const view = accountViewOf(session)
      const me = view?.kind === 'signed-in' ? view.username : null
      setLoaded({ space, members: memberRowsOf(members, me), me })
      setForm(f => f ?? spaceFormOf(space))
      setLoadError(null)
    } catch (err: unknown) {
      if (signal?.aborted || call !== reloads.current) return
      if (responseOf(err)?.status === 404) {
        setGone(true)
        return
      }
      setLoadError(i18n._('Could not load the space.'))
    }
  }, [slug])

  useEffect(() => {
    const controller = new AbortController()
    reload(controller.signal)
    return () => {
      controller.abort()
      reloads.current += 1
    }
  }, [reload])

  async function onSave() {
    if (saving || !loaded || !form || !canSaveSpace(loaded.space, form)) return
    setSaving(true)
    setSaved(false)
    setNameError(null)
    setAddressError(null)
    const result = await saveSpace(slug, form, spacesApi)
    if ('space' in result) {
      // The page moves to the new address, replacing the old one, and loads there: the
      // navigation shows the new name. A hash alone does not load, so a page that
      // stays where it is reloads itself.
      const target = spacePath(result.space.slug, '/space') + savedHash
      if (result.space.slug === slug) {
        window.history.replaceState(null, '', target)
        window.location.reload()
      } else {
        window.location.replace(target)
      }
      return
    }
    if ('lost' in result) {
      // No longer an owner: the page reloads as a member sees it.
      if (result.lost === 'not-found') {
        setGone(true)
        return
      }
      window.location.reload()
      return
    }
    if (result.field === 'address') setAddressError(result.error)
    else setNameError(result.error)
    setSaving(false)
  }

  /** Applies a member action: shows the reason under the list when it fails, and reloads either way (the roles may have changed). */
  async function onMemberAction(action: MemberAction, username: string) {
    if (acting) return
    setActing(true)
    setActionError(null)
    setSaved(false)
    const failure = await runMemberAction(action, slug, username, spacesApi)
    if (failure !== null) setActionError(failure)
    await reload()
    setActing(false)
  }

  async function onLeave() {
    if (acting || !loaded?.me) return
    setConfirmLeave(false)
    setActing(true)
    setActionError(null)
    const failure = await leaveSpace(slug, loaded.me, spacesApi)
    if (failure === null) {
      // `/` opens another space, or Create your first space.
      window.location.href = '/'
      return
    }
    if (failure === spaceGone) {
      setGone(true)
      setActing(false)
      return
    }
    setActionError(failure)
    setActing(false)
  }

  let content: ReactNode
  if (gone) content = <SpaceGone />
  else if (loadError) content = <div className="flash flash--error" role="alert">{loadError}</div>
  else if (!loaded || !form) content = <p className="page__empty"><Trans>Loading...</Trans></p>
  else {
    const { space, members } = loaded
    const iAmOwner = isOwner(space)
    const warning = addressWarning(space, form)
    const address = window.location.origin + '/s/' + space.slug
    content = (
      <>
        <h1>{space.name}</h1>

        <section className="settings-section">
          <h2 className="settings-section__title"><Trans>Name and address</Trans></h2>
          {iAmOwner ? (
            <form className="space-form" onSubmit={e => { e.preventDefault(); onSave() }}>
              <div className="form-field">
                <label className="form-field__label" htmlFor={nameId}><Trans>Name</Trans></label>
                <input id={nameId} value={form.name} maxLength={MAX_SPACE_NAME} onChange={e => setForm({ ...form, name: e.target.value })} />
                {nameError && <p className="form-field__error" role="alert">{nameError}</p>}
              </div>
              <div className="form-field">
                <label className="form-field__label" htmlFor={addressId}><Trans>Address</Trans></label>
                <div className="address-field">
                  <span className="address-field__prefix">{window.location.origin}/s/</span>
                  <input
                    id={addressId}
                    value={form.slug}
                    maxLength={40}
                    autoCapitalize="none"
                    spellCheck={false}
                    aria-invalid={isValidSlug(form.slug) ? undefined : 'true'}
                    onChange={e => setForm({ ...form, slug: e.target.value })}
                  />
                </div>
                <p className="form-field__hint">{addressHint()}</p>
                {addressError && <p className="form-field__error" role="alert">{addressError}</p>}
                {warning && <div className="flash flash--warning">{warning}</div>}
              </div>
              <div className="form-field">
                <span className="form-field__label"><Trans>Drawing</Trans></span>
                <DrawingPicker value={form.drawing} onChange={drawing => setForm({ ...form, drawing })} label={i18n._('Drawing')} />
              </div>
              <div className="form__actions">
                {saved && <span className="form-field__saved" role="status"><Trans>Saved.</Trans></span>}
                <button type="submit" className="button button--main" disabled={saving || !canSaveSpace(space, form)}>
                  {saving ? <Trans>Saving...</Trans> : <Trans>Save</Trans>}
                </button>
              </div>
            </form>
          ) : (
            <>
              <p className="settings-about__line"><Trans>Name: {space.name}</Trans></p>
              <p className="settings-about__line"><Trans>Address: {address}</Trans></p>
            </>
          )}
        </section>

        <section className="settings-section">
          <h2 className="settings-section__title"><Trans>Members</Trans></h2>
          <SpaceMembers spaceName={space.name} rows={members} iAmOwner={iAmOwner} busy={acting} onAction={onMemberAction} />
          {actionError && <div className="flash flash--error" role="alert">{actionError}</div>}
        </section>

        {iAmOwner && (
          <section className="settings-section">
            <SpaceInvites slug={slug} name={space.name} />
          </section>
        )}

        <div className="form__actions space-danger">
          <button type="button" className="button button--secondary button--named" onClick={() => setConfirmLeave(true)} disabled={acting}><Trans>Leave {space.name}</Trans></button>
          {iAmOwner && <a className="button button--danger button--named" href={spacePath(slug, '/space/delete')}><Trans>Delete {space.name}</Trans></a>}
        </div>

        {confirmLeave && (
          <ConfirmModal
            title={i18n._('Leave {name}', { name: space.name })}
            text={i18n._('Leave {name}? You lose access to its data. An owner can invite you back.', { name: space.name })}
            confirmLabel={i18n._('Leave')}
            danger={true}
            busy={acting}
            onCancel={() => setConfirmLeave(false)}
            onConfirm={onLeave}
          />
        )}
      </>
    )
  }

  return (
    <section className="page">
      <a href={backHref(document.referrer, window.location.origin)} className="back-link"><Trans>&larr; Back</Trans></a>
      {content}
    </section>
  )
}
