import { useCallback, useState } from 'react'
import { Icon } from '@/components/icons'
import { MenuList } from '@/components/MenuList'
import { useEscapeToClose } from '@/hooks/useEscapeToClose'
import type { MenuItem } from '@/lib/menuItems'

interface MoreMenuProps {
  /** The accessible name of the ⋯ button, e.g. "More actions for Main engine". */
  label: string
  items: ReadonlyArray<MenuItem>
  /** Called when the menu opens or closes, so a parent can suspend its own keys while it is open. */
  onOpenChange?: (open: boolean) => void
}

/**
 * The ⋯ menu of the new look (doc/gui/design.md, "Common parts"): the rarer
 * actions behind an icon button that carries its name, Delete last. Escape
 * or a click outside closes it, as the app's other menus do.
 */
export function MoreMenu({ label, items, onOpenChange }: MoreMenuProps) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => {
    setOpen(false)
    onOpenChange?.(false)
  }, [onOpenChange])
  useEscapeToClose(open, close)

  return (
    <div className="more-menu">
      <button
        type="button"
        className="icon-button"
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => {
          setOpen(!open)
          onOpenChange?.(!open)
        }}
      >
        <Icon name="more" />
      </button>
      {open && (
        <>
          <div className="menu__backdrop" onClick={close}></div>
          <MenuList label={label} items={items} onClose={close} />
        </>
      )}
    </div>
  )
}
