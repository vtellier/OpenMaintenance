import { describe, expect, it } from 'vitest'
import { loadLogWork } from '@/lib/logWork'

// What Log work in the navigation loads when it opens the present form
// (doc/gui/navigation.md, "Log work").
describe('loadLogWork', () => {
  const apis = {
    equipment: { listEquipments: async ({ slug }: { slug: string }) => [{ id: 1, name: slug + ' engine', commissionedAt: new Date('2024-03-10') }] },
    task: { listTasks: async () => [{ id: 2, equipmentId: 1, name: 'Oil' }] },
    intervention: { listInterventions: async () => [{ id: 3, taskId: 2, date: new Date('2026-02-03') }] },
  }

  it("loads the space's equipment, tasks and jobs as the form's rows", async () => {
    const result = await loadLogWork('boat', apis)

    if (!('data' in result)) throw new Error(result.error)
    expect(result.data.equipments).toMatchObject([{ id: 1, name: 'boat engine', commissionedAt: '2024-03-10' }])
    expect(result.data.tasks).toMatchObject([{ id: 2, name: 'Oil' }])
    expect(result.data.interventions).toMatchObject([{ id: 3, date: '2026-02-03' }])
  })

  it('says the form could not open when one of the three fails', async () => {
    const result = await loadLogWork('boat', { ...apis, task: { listTasks: async () => { throw new Error('offline') } } })

    expect(result).toEqual({ error: 'Could not open the form. Try again.' })
  })
})
