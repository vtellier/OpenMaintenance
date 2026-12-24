// What Log work in the navigation loads when it opens the present form
// (doc/gui/navigation.md, "Log work"): the space's equipment, tasks and jobs.
import type { Equipment } from '@generated/api/models/Equipment'
import type { Intervention } from '@generated/api/models/Intervention'
import type { Task } from '@generated/api/models/Task'
import { apiToday } from '@/lib/calendar-date'
import { toEquipmentRow, toInterventionRow, toTaskRow } from '@/lib/rows'
import type { EquipmentRow, InterventionRow, TaskRow } from '@/lib/rows'

export interface LogWorkData {
  equipments: EquipmentRow[]
  tasks: TaskRow[]
  interventions: InterventionRow[]
}

export interface LogWorkApis {
  equipment: { listEquipments(req: { slug: string }): Promise<Equipment[]> }
  task: { listTasks(req: { slug: string, today: Date }): Promise<Task[]> }
  intervention: { listInterventions(req: { slug: string }): Promise<Intervention[]> }
}

/** Resolves to the form's data, or to what to say when it cannot be read. */
export async function loadLogWork(slug: string, apis: LogWorkApis): Promise<{ data: LogWorkData } | { error: string }> {
  try {
    const [equipments, tasks, interventions] = await Promise.all([
      apis.equipment.listEquipments({ slug }),
      apis.task.listTasks({ slug, today: apiToday() }),
      apis.intervention.listInterventions({ slug }),
    ])
    return {
      data: {
        equipments: equipments.map(toEquipmentRow),
        tasks: tasks.map(toTaskRow),
        interventions: interventions.map(toInterventionRow),
      },
    }
  } catch {
    return { error: 'Could not open the form. Try again.' }
  }
}
