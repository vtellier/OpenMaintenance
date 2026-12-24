import type { ReactNode } from 'react'

interface ListRowProps {
  /** The address the row opens: the whole row is the link. */
  href: string
  /** The picture or icon at the start of the row. */
  thumbnail: ReactNode
  title: string
  /** The one line under the title. */
  subtitle: ReactNode
  /** The value on the right; left out when absent. */
  value?: ReactNode
}

/**
 * A list row of the new look (doc/gui/design.md, "Common parts"): picture or
 * icon, title, one line under it, a value on the right. The whole row is the
 * link.
 */
export function ListRow({ href, thumbnail, title, subtitle, value }: ListRowProps) {
  return (
    <a className="list-row" href={href}>
      <span className="list-row__thumb">{thumbnail}</span>
      <span className="list-row__text">
        <span className="list-row__title">{title}</span>
        <span className="list-row__subtitle">{subtitle}</span>
      </span>
      {value !== undefined && <span className="list-row__value">{value}</span>}
    </a>
  )
}
