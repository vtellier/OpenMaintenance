import type { ReactNode } from 'react'

interface CardProps {
  /** The address the card opens. */
  href: string
  /** The picture on top: a photo, or the emoji on its mint background. */
  picture: ReactNode
  title: string
  /** The one line under the title. */
  line: ReactNode
  /** Dimmed: an out-of-service equipment's card (doc/gui/equipments.md, "Card"). */
  dimmed?: boolean
  /** The actions under the text, outside the link, e.g. the main button. */
  children?: ReactNode
  /** The tour step that points at this card, as a `data-tour` key (doc/gui/dashboard.md, "Tour"). */
  tour?: string
}

/**
 * A card of the new look (doc/gui/design.md, "Common parts"): picture on
 * top, title, one line.
 */
export function Card({ href, picture, title, line, dimmed, children, tour }: CardProps) {
  return (
    <article className={dimmed ? 'card card--dimmed' : 'card'} data-tour={tour}>
      <a className="card__link" href={href}>
        <span className="card__picture">{picture}</span>
        <div className="card__body">
          <h3 className="card__title">{title}</h3>
          <p className="card__line">{line}</p>
        </div>
      </a>
      {children !== undefined && <div className="card__actions">{children}</div>}
    </article>
  )
}
