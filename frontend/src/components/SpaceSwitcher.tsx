import { useEffect, useState } from 'react'
import type { Space } from '@generated/api/models/Space'
import { NewSpaceModal } from '@/components/NewSpaceModal'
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

  useEffect(() => {
    if (!open) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  function onNewSpace() {
    setOpen(false)
    setCreating(true)
  }

  return (
    <div className="space-switcher">
      <button
        type="button"
        className="space-switcher__button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="space-switcher__name">{current ? current.name : 'Spaces'}</span>
        <span aria-hidden="true"> ▾</span>
      </button>
      {open && (
        <>
          <div className="menu__backdrop" onClick={() => setOpen(false)}></div>
          <div className="menu space-switcher__menu" role="menu">
            {entries.map(e => (
              <a
                key={e.slug}
                role="menuitem"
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
              <a role="menuitem" className="menu__item" href={spaceSettingsPath(currentSlug)}>Space settings</a>
            )}
            <button type="button" role="menuitem" className="menu__item" onClick={onNewSpace}>+ New space</button>
          </div>
        </>
      )}
      {creating && <NewSpaceModal onClose={() => setCreating(false)} />}
    </div>
  )
}
