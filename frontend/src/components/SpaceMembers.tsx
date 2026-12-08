import { useEffect, useState } from 'react'
import { ConfirmModal } from '@/components/ConfirmModal'
import { memberActionInfo, memberActions } from '@/lib/spaceMembers'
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

  useEffect(() => {
    if (menuFor === null) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setMenuFor(null)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [menuFor])

  function chooseAction(username: string, action: MemberAction) {
    setMenuFor(null)
    if (memberActionInfo[action].needsConfirmation) setPending({ action, username })
    else onAction(action, username)
  }

  async function onConfirm() {
    if (!pending || busy) return
    const { action, username } = pending
    setPending(null)
    await onAction(action, username)
  }

  return (
    <>
      <div className="instance-list">
        {rows.map(row => {
          const actions = memberActions(row, iAmOwner)
          return (
            <div key={row.username} className="instance-row member-row">
              <div className="instance-row__main">
                <span className="instance-row__name">{row.username}</span>{' '}
                <span className="instance-row__meta">{row.role}</span>
                {row.you && <>{' '}<span className="instance-row__meta">(you)</span></>}
              </div>
              {actions.length > 0 && (
                <div className="instance-row__menu">
                  <button
                    type="button"
                    className="btn btn--small"
                    aria-label={'Actions for ' + row.username}
                    aria-haspopup="menu"
                    aria-expanded={menuFor === row.username}
                    onClick={() => setMenuFor(menuFor === row.username ? null : row.username)}
                  >{'⋯'}</button>
                  {menuFor === row.username && (
                    <>
                      <div className="menu__backdrop" onClick={() => setMenuFor(null)}></div>
                      <div className="menu" role="menu">
                        {actions.map(action => (
                          <button
                            key={action}
                            type="button"
                            role="menuitem"
                            className={'menu__item' + (memberActionInfo[action].danger ? ' menu__item--danger' : '')}
                            disabled={busy}
                            onClick={() => chooseAction(row.username, action)}
                          >{memberActionInfo[action].label}</button>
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
      {pending && (
        <ConfirmModal
          title={memberActionInfo[pending.action].title}
          text={memberActionInfo[pending.action].text(pending.username, spaceName)}
          confirmLabel={memberActionInfo[pending.action].confirmLabel}
          danger={memberActionInfo[pending.action].danger}
          busy={busy}
          onCancel={() => setPending(null)}
          onConfirm={onConfirm}
        />
      )}
    </>
  )
}
