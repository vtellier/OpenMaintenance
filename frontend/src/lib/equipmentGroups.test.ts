import { describe, expect, it } from 'vitest'
import { emptyGroupText, equipmentList, equipmentStatus, groupOptionLabel, groupStatus, interventionsFor, listBlocks, statusBadge } from '@/lib/equipmentGroups'

// Issue #112: the Equipments list shows group sections and ungrouped cards
// (doc/gui/equipments.md, "Layout").

type Lists = Parameters<typeof equipmentList>
const names = (entries: ReturnType<typeof equipmentList>) =>
  entries.map(e => e.kind === 'group'
    ? 'group ' + e.group.name + ' [' + e.equipments.map(eq => eq.name).join(', ') + ']'
    : e.equipment.name)

describe('equipmentList', () => {
  it('sorts groups and ungrouped equipments together, alphabetically ignoring case', () => {
    const groups: Lists[0] = [{ id: 1, name: 'Winches' }, { id: 2, name: 'safety gear' }]
    const equipments: Lists[1] = [
      { id: 1, name: 'Main engine' },
      { id: 2, name: 'Port winch', groupId: 1 },
      { id: 3, name: 'anchor' },
      { id: 4, name: 'Life jacket', groupId: 2 },
    ]
    expect(names(equipmentList(groups, equipments))).toEqual([
      'anchor',
      'Main engine',
      'group safety gear [Life jacket]',
      'group Winches [Port winch]',
    ])
  })

  it('sorts the equipments of a group alphabetically, ignoring case', () => {
    const groups: Lists[0] = [{ id: 1, name: 'Winches' }]
    const equipments: Lists[1] = [
      { id: 1, name: 'Starboard winch', groupId: 1 },
      { id: 2, name: 'cabin-top winch', groupId: 1 },
      { id: 3, name: 'Port winch', groupId: 1 },
    ]
    expect(names(equipmentList(groups, equipments))).toEqual([
      'group Winches [cabin-top winch, Port winch, Starboard winch]',
    ])
  })

  it('lists an empty group as a section with no equipment', () => {
    expect(names(equipmentList([{ id: 1, name: 'Sails' }], []))).toEqual(['group Sails []'])
  })

  it('puts a group before an equipment of the same name, and same-named equipments in creation order', () => {
    const groups: Lists[0] = [{ id: 1, name: 'Winches' }]
    const equipments: Lists[1] = [
      { id: 7, name: 'winches' },
      { id: 3, name: 'Winch', groupId: 1 },
      { id: 2, name: 'Winch', groupId: 1 },
    ]
    const list = equipmentList(groups, equipments)
    expect(names(list)).toEqual(['group Winches [Winch, Winch]', 'winches'])
    expect(list[0].kind === 'group' && list[0].equipments.map(eq => eq.id)).toEqual([2, 3])
  })

  it('shows an equipment whose group is unknown as ungrouped', () => {
    // e.g. its group was deleted in another tab since the list was loaded.
    expect(names(equipmentList([], [{ id: 1, name: 'Genoa', groupId: 9 }]))).toEqual(['Genoa'])
  })
})

// Issue #112: a section header shows the worst status among its equipments,
// derived like the card badges, so a collapsed group never hides an overdue
// equipment (doc/gui/equipments.md, "Section header").
describe('equipmentStatus', () => {
  it('is the worst status of the equipment\'s tasks, and none without a task', () => {
    expect(equipmentStatus([{ dueStatus: 'ok' }, { dueStatus: 'overdue' }, { dueStatus: 'due_soon' }], {})).toBe('overdue')
    expect(equipmentStatus([{ dueStatus: 'ok' }, { dueStatus: 'due_soon' }], {})).toBe('due_soon')
    expect(equipmentStatus([{ dueStatus: 'ok' }], {})).toBe('ok')
    expect(equipmentStatus([], {})).toBeNull()
  })
})

describe('equipmentStatus of an incomplete equipment (#103)', () => {
  const noReading = { missing: ['hours_reading' as const] }

  it('an incomplete task ranks between overdue and due soon', () => {
    expect(equipmentStatus([{ dueStatus: 'due_soon' }, { dueStatus: 'incomplete' }], {})).toBe('incomplete')
    expect(equipmentStatus([{ dueStatus: 'overdue' }, { dueStatus: 'incomplete' }], {})).toBe('overdue')
  })

  it('its own missing reading counts, with no task at all', () => {
    expect(equipmentStatus([], noReading)).toBe('incomplete')
    expect(equipmentStatus([{ dueStatus: 'due_soon' }], noReading)).toBe('incomplete')
    expect(equipmentStatus([{ dueStatus: 'overdue' }], noReading)).toBe('overdue')
  })
})

describe('groupStatus', () => {
  it('is the worst status among its equipments', () => {
    expect(groupStatus(['ok', 'overdue', 'incomplete', 'due_soon'])).toBe('overdue')
    expect(groupStatus(['ok', 'incomplete', 'due_soon'])).toBe('incomplete')
    expect(groupStatus(['ok', 'due_soon'])).toBe('due_soon')
  })

  it('ignores equipments with no task', () => {
    expect(groupStatus([null, 'ok'])).toBe('ok')
  })

  it('is none when no equipment has a task, or the group is empty', () => {
    expect(groupStatus([null, null])).toBeNull()
    expect(groupStatus([])).toBeNull()
  })
})

// Issue #112: the History equipment filter also offers the groups; a group
// shows the interventions of all the equipments in it now
// (doc/gui/history.md, "Filters").
describe('interventionsFor', () => {
  const equipments = [
    { id: 1, name: 'Port winch', groupId: 10 },
    { id: 2, name: 'Starboard winch', groupId: 10 },
    { id: 3, name: 'Main engine' },
    { id: 4, name: 'Genoa', groupId: 20 },
  ]
  const tasks = [
    { id: 100, equipmentId: 1 },
    { id: 200, equipmentId: 2 },
    { id: 300, equipmentId: 3 },
  ]
  // A standard intervention is matched through its task (rows stored before
  // schema v3 have no equipment_id); an exceptional one by its equipment.
  const interventions = [
    { id: 1, taskId: 100 },
    { id: 2, taskId: 200, equipmentId: 2 },
    { id: 3, taskId: 300 },
    { id: 4, equipmentId: 2, exceptionalLabel: 'Replaced a pawl spring' },
    { id: 5, equipmentId: 3, exceptionalLabel: 'Replaced a belt' },
  ]
  const ids = (filter: Parameters<typeof interventionsFor>[1]) =>
    interventionsFor(interventions, filter, equipments, tasks).map(inv => inv.id)

  it('keeps every intervention without a filter', () => {
    expect(ids(null)).toEqual([1, 2, 3, 4, 5])
  })

  it('keeps the interventions of one equipment', () => {
    expect(ids({ equipmentId: 2 })).toEqual([2, 4])
  })

  it('keeps the interventions of all the equipments of a group', () => {
    expect(ids({ groupId: 10 })).toEqual([1, 2, 4])
  })

  it('keeps nothing for a group whose equipments have no intervention, or an empty group', () => {
    expect(ids({ groupId: 20 })).toEqual([])
    expect(ids({ groupId: 30 })).toEqual([])
  })
})

// Issue #113: decommissioned equipments are hidden from the Equipments list
// unless "Show decommissioned" is checked; shown, they are in their group, in
// the usual order (doc/gui/equipments.md, "Decommissioned equipments").
describe('equipmentList with decommissioned equipments', () => {
  const groups: Lists[0] = [{ id: 1, name: 'Tenders' }, { id: 2, name: 'Winches' }]
  const equipments: Lists[1] = [
    { id: 1, name: 'Main engine' },
    { id: 2, name: 'Old dinghy', groupId: 1, decommissionedAt: '2024-09-30' },
    { id: 3, name: 'Old outboard', decommissionedAt: '2024-09-30' },
    { id: 4, name: 'New dinghy', groupId: 1 },
    { id: 5, name: 'Port winch', groupId: 2, decommissionedAt: '2025-03-01' },
  ]

  it('hides them by default, and a section counts the ones it hides', () => {
    const list = equipmentList(groups, equipments)
    expect(names(list)).toEqual(['Main engine', 'group Tenders [New dinghy]', 'group Winches []'])
    expect(list.map(e => e.kind === 'group' ? e.hidden : null)).toEqual([null, 1, 1])
  })

  it('shows them in their group, in the usual order, when asked', () => {
    const list = equipmentList(groups, equipments, { showDecommissioned: true })
    expect(names(list)).toEqual([
      'Main engine',
      'Old outboard',
      'group Tenders [New dinghy, Old dinghy]',
      'group Winches [Port winch]',
    ])
    expect(list.map(e => e.kind === 'group' ? e.hidden : null)).toEqual([null, null, 0, 0])
  })

  it('treats an empty decommissioning date as in service', () => {
    expect(names(equipmentList([], [{ id: 1, name: 'Genoa', decommissionedAt: '' }]))).toEqual(['Genoa'])
  })
})

// Issue #113: the tasks of a decommissioned equipment have no due status, so
// its card has no status badge and it never adds to its group's
// (doc/gui/equipments.md, "Section header").
describe('statuses of a decommissioned equipment', () => {
  it('gives no card badge when no task has a due status', () => {
    expect(equipmentStatus([{}, { dueStatus: undefined }], {})).toBeNull()
  })

  it('adds nothing to its group\'s badge', () => {
    expect(groupStatus([null, 'due_soon'])).toBe('due_soon')
    expect(groupStatus([null])).toBeNull()
  })
})

// The Group picker and the History filter list a group by its icon and name
// (doc/gui/equipments.md, "The Group picker").
describe('groupOptionLabel', () => {
  it('gives the icon, a space, then the name', () => {
    expect(groupOptionLabel({ icon: '⚙️', name: 'Winches' })).toBe('⚙️ Winches')
  })

  it('gives the default group icon when the group has none', () => {
    expect(groupOptionLabel({ name: 'Sails' })).toBe('🗂️ Sails')
    expect(groupOptionLabel({ icon: '', name: 'Sails' })).toBe('🗂️ Sails')
  })
})

describe('listBlocks', () => {
  const blocks = (entries: ReturnType<typeof equipmentList>) =>
    listBlocks(entries).map(b => b.kind === 'group' ? 'group ' + b.group.name : 'cards ' + b.equipments.map(eq => eq.name).join(', '))

  it('puts consecutive ungrouped cards in one grid, between the sections, in the order given', () => {
    const groups = [{ id: 1, name: 'Engines' }, { id: 2, name: 'Sails' }]
    const equipments = [
      { id: 10, name: 'Anchor' }, { id: 11, name: 'Bilge pump' }, { id: 12, name: 'Main engine', groupId: 1 },
      { id: 13, name: 'Radar' }, { id: 14, name: 'Zinc anode' },
    ]

    expect(blocks(equipmentList(groups, equipments))).toEqual(['cards Anchor, Bilge pump', 'group Engines', 'cards Radar', 'group Sails', 'cards Zinc anode'])
  })

  it('keeps a section, its equipments and its hidden count as equipmentList gives them', () => {
    const entries = equipmentList([{ id: 1, name: 'Engines' }], [{ id: 12, name: 'Old engine', groupId: 1, decommissionedAt: '2024-01-01' }])

    expect(listBlocks(entries)).toEqual([{ kind: 'group', group: { id: 1, name: 'Engines' }, equipments: [], hidden: 1 }])
  })

  it('has no block for an empty list', () => {
    expect(listBlocks([])).toEqual([])
  })
})

describe('emptyGroupText', () => {
  it('says when the hidden equipments are all decommissioned, otherwise that there is none', () => {
    expect(emptyGroupText(2)).toBe('All the equipment of this group is out of service.')
    expect(emptyGroupText(0)).toBe('No equipment in this group.')
  })
})

describe('statusBadge', () => {
  it('labels and colors each status', () => {
    expect(statusBadge('overdue')).toEqual({ label: 'Overdue', className: 'due-indicator due-indicator--overdue' })
    expect(statusBadge('incomplete')).toEqual({ label: 'May be overdue', className: 'due-indicator due-indicator--incomplete' })
    expect(statusBadge('due_soon')).toEqual({ label: 'Due soon', className: 'due-indicator due-indicator--due-soon' })
    expect(statusBadge('ok')).toEqual({ label: 'OK', className: 'due-indicator due-indicator--ok' })
  })
})
