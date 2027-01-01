import { useCallback, useState } from 'react'
import { Trans } from '@lingui/react/macro'
import type { Space } from '@generated/api/models/Space'
import { NewSpaceModal } from '@/components/NewSpaceModal'
import { useEscapeToClose } from '@/hooks/useEscapeToClose'
import { spaceSettingsPath, switcherEntries, switchTarget } from '@/lib/spaces'

interface SpaceSwitcherProps {
  /** The account's spaces (two or more: the navigation decides). */
  spaces: ReadonlyArray<Space>
  /** The current space. */
  currentSlug: string | null
  /** The page's pathname, to open the same section in the space picked. */
  currentPath: string
}

/**
 * The space switcher of the navigation (doc/gui/navigation.md): the current
 * space's name and ▾, and a menu of the account's spaces, Space settings and
 * + New space. Escape or a click outside closes the menu.
 */
export function SpaceSwitcher({ spaces, currentSlug, currentPath }: SpaceSwitcherProps) {
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const entries = switcherEntries(spaces, currentSlug)
  const current = entries.find(e => e.current)

  const closeMenu = useCallback(() => setOpen(false), [])
  useEscapeToClose(open, closeMenu)

  function onNewSpace() {
    setOpen(false)
    setCreating(true)
  }

  return (
    <div className="space-switcher">
      <button
        type="button"
        className="space-switcher__button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="space-switcher__name">{current ? current.name : <Trans>Spaces</Trans>}</span>
        <span aria-hidden="true"> ▾</span>
      </button>
      {open && (
        <>
          <div className="menu__backdrop" onClick={() => setOpen(false)}></div>
          <div className="menu space-switcher__menu">
            {entries.map(e => (
              <a
                key={e.slug}
                className="menu__item"
                href={switchTarget(e.slug, currentPath)}
                aria-current={e.current ? 'true' : undefined}
              >
                <span className="space-switcher__check" aria-hidden="true">{e.current ? '✓' : ''}</span>
                {e.name}{e.hint !== null && <>{' '}<span className="space-switcher__hint">· {e.hint}</span></>}
              </a>
            ))}
            <div className="menu__separator" role="separator"></div>
            {currentSlug !== null && (
              <a className="menu__item" href={spaceSettingsPath(currentSlug)}><Trans>Space settings</Trans></a>
            )}
            <button type="button" className="menu__item" onClick={onNewSpace}><Trans>+ New space</Trans></button>
          </div>
        </>
      )}
      {creating && <NewSpaceModal onClose={() => setCreating(false)} />}
    </div>
  )
}
