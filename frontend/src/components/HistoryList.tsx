import { formatCalendarDate } from '@/lib/calendar-date'
import { buildInterventionMeta } from '@/lib/format'
import type { InterventionRow } from '@/lib/rows'

export interface HistoryListProps {
  /** The equipments with an hour-meter replacement (replacedEquipmentIds): their rows also show total hours. */
  replacedEquipments: ReadonlySet<number>
  /** The rows, in the order to list them (newest first). */
  interventions: InterventionRow[]
  /** The second column's heading: "Equipment / Task" on History, "Task" on an equipment's History tab. */
  taskHeading: string
  /** The second column of a row: interventionTaskLabel, what was done. */
  labelOf: (intervention: InterventionRow) => string
  /** The address of the intervention's past-work page, which the row's title opens. */
  hrefOf: (intervention: InterventionRow) => string
  onEdit: (intervention: InterventionRow) => void
  onDelete: (intervention: InterventionRow) => void
}

/**
 * A list of interventions with Edit and Del on each row: an equipment's Done
 * before (doc/gui/history.md). The row's title opens the job's past-work
 * page, where editing and deleting live (#324); `style.css` makes it a table
 * on a wide screen and cards on a phone; a row's full details show on hover
 * (its `title`).
 */
export function HistoryList({ replacedEquipments, interventions, taskHeading, labelOf, hrefOf, onEdit, onDelete }: HistoryListProps) {
  return (
    <div className="history-list">
      <div className="history-header">
        <span className="history-item__date">Date</span>
        <span className="history-item__task">{taskHeading}</span>
        <span className="history-item__meta">Details</span>
        <span className="history-item__actions-head"></span>
      </div>
      {interventions.map(inv => {
        const meta = buildInterventionMeta(inv, inv.equipmentId != null && replacedEquipments.has(inv.equipmentId))
        return (
          <div key={inv.id} className="history-item">
            <span className="history-item__date">{formatCalendarDate(inv.date)}</span>
            <span className="history-item__task"><a href={hrefOf(inv)}>{labelOf(inv)}</a></span>
            <span className="history-item__meta" title={meta}>{meta}</span>
            <div className="history-item__actions">
              <button className="button button--text" onClick={() => onEdit(inv)}>Edit</button>
              {/* Not red: the Del opens the confirm, whose own Delete is the
                  only red button (doc/gui/design.md, principle 4). */}
              <button className="button button--text" onClick={() => onDelete(inv)}>Del</button>
            </div>
          </div>
        )
      })}
    </div>
  )
}
