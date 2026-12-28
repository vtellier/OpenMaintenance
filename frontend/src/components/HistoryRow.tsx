import { Icon } from '@/components/icons'
import { PhotoCount } from '@/components/PhotoCount'
import { detectLocale, formatCalendarDate } from '@/lib/locale'
import { photoThumbnailUrl } from '@/lib/photos'
import type { InterventionRow } from '@/lib/rows'

export interface HistoryRowProps {
  /** The job the row shows. */
  inv: InterventionRow
  /** What was done. */
  title: string
  /** The line under the title: the equipment and the start of the comment on
      History, the comment's start alone on an equipment's Done before. */
  subtitle: string
  /** The reading, on History only. */
  reading?: string
  /** The place, on History only. */
  place?: string
  /** Who did it, on History only. */
  by?: string
  /** The address of the job's past-work page, which the whole row opens. */
  href: string
  /** Called when the row is opened, before the full page load: History
      stashes the list's state. */
  onOpen?: () => void
}

/**
 * One row of a list of jobs (doc/gui/history.md, "History page"; doc/gui/
 * equipments.md, "Equipment page", "Done before"): its picture (first photo,
 * or a check mark, with the photo count from 2 photos up), what was done, the
 * line under it, its date on the right, and on History the reading, the place
 * and who did it. The whole row is a link that opens the past-work page and
 * carries no button: editing and deleting live on that page (#324, #356).
 */
export function HistoryRow({ inv, title, subtitle, reading, place, by, href, onOpen }: HistoryRowProps) {
  return (
    <a className="history-item" href={href} onClick={onOpen}>
      <span className="history-item__thumb">
        {inv.photoUrl != null && inv.photoUrl !== ''
          ? <img className="history-item__photo" src={photoThumbnailUrl(inv.photoUrl, 'small')} alt="" />
          : <span className="history-item__check"><Icon name="check" /></span>}
        <PhotoCount count={inv.photoCount} />
      </span>
      <span className="history-item__text">
        <span className="history-item__title">{title}</span>
        <span className="history-item__subtitle">{subtitle}</span>
      </span>
      {reading !== undefined && <span className="history-item__reading">{reading}</span>}
      {place !== undefined && <span className="history-item__place">{place}</span>}
      {by !== undefined && <span className="history-item__by">{by}</span>}
      <span className="history-item__date">{formatCalendarDate(inv.date, undefined, detectLocale())}</span>
    </a>
  )
}
