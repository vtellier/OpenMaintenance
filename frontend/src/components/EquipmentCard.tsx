import { Card } from '@/components/Card'
import { isDecommissioned } from '@/lib/decommissioning'
import { cardStatusLine } from '@/lib/equipmentCard'
import { equipmentThumbnail } from '@/lib/equipmentDetail'
import { shownIcon } from '@/lib/equipmentForm'
import type { EquipmentRow, TaskRow } from '@/lib/rows'
import { spacePath } from '@/lib/spaceAddress'

interface EquipmentCardProps {
  slug: string
  eq: EquipmentRow
  /** The equipment's tasks. */
  tasks: TaskRow[]
}

/**
 * An equipment's card (doc/gui/equipments.md, "Card"): its photo or emoji,
 * its name and the one line on how it stands; it opens the equipment page.
 * Shared by the Equipments list and Home's Equipment section.
 */
export function EquipmentCard({ slug, eq, tasks }: EquipmentCardProps) {
  const line = cardStatusLine(tasks, eq)
  // A card shows the medium copy (doc/file-storage.md, "Small copies of photos").
  const thumbnail = equipmentThumbnail(eq, 'medium')

  return (
    <Card
      href={spacePath(slug, '/equipments/' + eq.id)}
      picture={thumbnail.kind === 'equipment-photo'
        ? <img src={thumbnail.url} alt={eq.name ?? ''} />
        : <span className="card__emoji" aria-hidden="true">{shownIcon(eq.icon)}</span>}
      title={eq.name ?? ''}
      line={<span className={'text-' + line.color}>{line.text}</span>}
      dimmed={isDecommissioned(eq)}
    />
  )
}
