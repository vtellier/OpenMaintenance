import type { ReactNode } from 'react'
import { Icon } from '@/components/icons'

interface PageTopBarProps {
  /** Where Back leads, and the name of where it leads. */
  back: { href: string; label: string }
  /** The actions on the right, in order: Edit, then the ⋯ menu. */
  children?: ReactNode
}

/**
 * The page top bar of the new look (doc/gui/design.md, "Common parts";
 * navigation.md, "Pages below a section"): on a page below a section, Back
 * with the name of where it leads, then Edit and the ⋯ menu.
 */
export function PageTopBar({ back, children }: PageTopBarProps) {
  return (
    <div className="topbar">
      <a className="topbar__back" href={back.href}>
        <Icon name="back" size={20} />
        <span className="topbar__back-label">{back.label}</span>
      </a>
      {children !== undefined && <div className="topbar__actions">{children}</div>}
    </div>
  )
}
