import { i18n } from '@lingui/core'
import { useState } from 'react'
import type { DetailedHTMLProps } from 'react'
import 'emoji-picker-element'
import type { EmojiClickEvent, I18n } from 'emoji-picker-element/shared'
import { emojiPickerOf } from '@/lib/emojiPicker'
import { DEFAULT_ICON, shownIcon } from '@/lib/equipmentForm'

// `<emoji-picker>` is a custom element, defined by the import above. React 19
// sets `data-source` as an attribute (it is no property of the element), and
// listens to its `emoji-click` event through `onemoji-click`: the event's
// name after `on`, dashes and case kept.
declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'emoji-picker': DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & {
        'data-source'?: string
        locale?: string
        i18n?: I18n
        'onemoji-click'?: (e: EmojiClickEvent) => void
      }
    }
  }
}

export interface IconPickerProps {
  /** The icon picked; the trigger shows `defaultIcon` when it is empty. */
  current: string
  onSelect: (icon: string) => void
  /**
   * 'button' (default): a labelled "Choose icon ▾" button, for forms.
   * 'avatar': the icon shown as a clickable avatar (the detail header).
   * 'menuitem': a plain "Change icon" item, for a menu (a group's section header).
   */
  variant?: 'button' | 'avatar' | 'menuitem'
  /** The icon Reset restores and the trigger shows when there is none: DEFAULT_ICON (🔧) unless given. */
  defaultIcon?: string
}

/**
 * A trigger showing the current icon; clicking it opens a full searchable
 * emoji picker (the `emoji-picker-element` web component) in a popover. There
 * is no text field: picking an emoji, or Reset, calls `onSelect` and closes
 * the popover, as does a click on the backdrop.
 */
export function IconPicker({ current, onSelect, variant = 'button', defaultIcon = DEFAULT_ICON }: IconPickerProps) {
  const [open, setOpen] = useState(false)

  function onEmojiClick(e: EmojiClickEvent) {
    const unicode = e.detail?.unicode
    if (unicode) onSelect(unicode)
    setOpen(false)
  }

  function onReset() {
    onSelect(defaultIcon)
    setOpen(false)
  }

  const onToggle = () => setOpen(o => !o)
  const picker = emojiPickerOf(i18n.locale)
  let trigger
  if (variant === 'menuitem') {
    trigger = <button type="button" className="menu__item" onClick={onToggle}>{i18n._('Change icon')}</button>
  } else if (variant === 'avatar') {
    trigger = (
      <button type="button" className="equipment-avatar equipment-avatar--lg icon-picker__avatar" title={i18n._('Change icon')} onClick={onToggle}>
        <span className="equipment-avatar__emoji">{shownIcon(current, defaultIcon)}</span>
      </button>
    )
  } else {
    trigger = (
      <button type="button" className="icon-picker__button" onClick={onToggle}>
        <span className="icon-picker__current">{shownIcon(current, defaultIcon)}</span>
        <span className="icon-picker__label">{i18n._('Choose icon')}</span>
        <span className="icon-picker__caret">▾</span>
      </button>
    )
  }

  return (
    <div className="icon-picker">
      {trigger}
      {open && (
        <>
          <div className="icon-picker__backdrop" onClick={() => setOpen(false)}></div>
          <div className="icon-picker__popover">
            <emoji-picker locale={picker.locale} i18n={picker.strings} data-source={picker.dataSource} onemoji-click={onEmojiClick}></emoji-picker>
            <button type="button" className="button button--secondary icon-picker__reset" onClick={onReset}>{i18n._('Reset to {icon}', { icon: defaultIcon })}</button>
          </div>
        </>
      )}
    </div>
  )
}
