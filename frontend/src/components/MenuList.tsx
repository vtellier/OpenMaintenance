import { orderMenuItems, type MenuItem } from '@/lib/menuItems'

interface MenuListProps {
  /** The name of the menu, after its ⋯ button. */
  label: string
  items: ReadonlyArray<MenuItem>
  /** Called when an item is picked, so the menu closes. */
  onClose: () => void
}

/**
 * The list of the ⋯ menu of the new look (doc/gui/design.md, "Common
 * parts"): the rarer actions, Delete last (lib/menuItems.ts). It reuses the
 * app's menu classes; the delete is not red here — red waits for the dialog
 * that confirms it.
 */
export function MenuList({ label, items, onClose }: MenuListProps) {
  return (
    <div className="menu" role="menu" aria-label={label}>
      {orderMenuItems(items).map(item =>
        item.href !== undefined ? (
          <a key={item.label} className="menu__item" role="menuitem" href={item.href} download={item.download} onClick={onClose}>
            {item.label}
          </a>
        ) : (
          <button
            key={item.label}
            type="button"
            className="menu__item"
            role="menuitem"
            onClick={() => {
              onClose()
              item.onSelect?.()
            }}
          >
            {item.label}
          </button>
        ),
      )}
    </div>
  )
}
