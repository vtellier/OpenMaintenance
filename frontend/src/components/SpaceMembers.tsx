import { useCallback, useState } from 'react'
import { i18n } from '@lingui/core'
import { Trans } from '@lingui/react/macro'
import { ConfirmModal } from '@/components/ConfirmModal'
import { useEscapeToClose } from '@/hooks/useEscapeToClose'
import { roleText } from '@/lib/spaces'
import { memberActionInfoOf, memberActions } from '@/lib/spaceMembers'
import type { MemberAction, MemberRow } from '@/lib/spaceMembers'

/** An action that waits for the owner's confirmation, on one member. */
interface Pending {
  action: MemberAction
  username: string
}

interface SpaceMembersProps {
  spaceName: string
  rows: ReadonlyArray<MemberRow>
  /** Whether the account is an owner: only an owner has the menus. */
  iAmOwner: boolean
  /** True while an action runs: its menus and confirmation are disabled. */
  busy: boolean
  /** Applies the action. Resolves when it is done. */
  onAction: (action: MemberAction, username: string) => Promise<void>
}

/**
 * The members of a space (doc/gui/spaces.md, "Members"): owners first, each
 * with a menu (⋯) for an owner. Make owner, Make member on one's own row and
 * Remove ask first; Make member on another owner is applied at once.
 */
export function SpaceMembers({ spaceName, rows, iAmOwner, busy, onAction }: SpaceMembersProps) {
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)

  const closeMenu = useCallback(() => setMenuFor(null), [])
  useEscapeToClose(menuFor !== null, closeMenu)

  function chooseAction(username: string, action: MemberAction) {
    setMenuFor(null)
    if (memberActionInfoOf(action).confirmation) setPending({ action, username })
    else onAction(action, username)
  }

  async function onConfirm() {
    if (!pending || busy) return
    const { action, username } = pending
    setPending(null)
    await onAction(action, username)
  }

  const confirmation = pending ? memberActionInfoOf(pending.action).confirmation : null

  return (
    <>
      <div className="instance-list">
        {rows.map(row => {
          const actions = memberActions(row, iAmOwner)
          return (
            <div key={row.username} className="instance-row member-row">
              <div className="instance-row__main">
                <span className="instance-row__name">{row.username}</span>{' '}
                <span className="instance-row__meta">{roleText(row.role)}</span>
                {row.you && <>{' '}<span className="instance-row__meta"><Trans>(you)</Trans></span></>}
              </div>
              {actions.length > 0 && (
                <div className="instance-row__menu">
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={i18n._('Actions for {username}', { username: row.username })}
                    aria-expanded={menuFor === row.username}
                    onClick={() => setMenuFor(menuFor === row.username ? null : row.username)}
                  >{'⋯'}</button>
                  {menuFor === row.username && (
                    <>
                      <div className="menu__backdrop" onClick={() => setMenuFor(null)}></div>
                      <div className="menu">
                        {actions.map(action => (
                          <button
                            key={action}
                            type="button"
                            className={'menu__item' + (memberActionInfoOf(action).danger ? ' menu__item--danger' : '')}
                            disabled={busy}
                            onClick={() => chooseAction(row.username, action)}
                          >{memberActionInfoOf(action).label}</button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
      {pending && confirmation && (
        <ConfirmModal
          title={confirmation.title}
          text={confirmation.text(pending.username, spaceName)}
          confirmLabel={confirmation.confirmLabel}
          danger={memberActionInfoOf(pending.action).danger}
          busy={busy}
          onCancel={() => setPending(null)}
          onConfirm={onConfirm}
        />
      )}
    </>
  )
}
