import { describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import {
  HOUR_METER_ROWS_SHOWN, hourBarOf, hourMeterRows, hourMetersSeeMoreText, hoursLeftInDueSoonWindow, moreWithinText,
  nextHourTask, othersWithinTenHours, overdueByHoursCount, overdueByHoursText, readingAgeWarning, readingLineParts,
  reminderLineText, sectionMeterEquipments,
} from '@/lib/hourMeterRows'
import type { HourMeterRow } from '@/lib/hourMeterRows'
import type { EquipmentRow, TaskRow } from '@/lib/rows'

// The rows of Home's Hour meters block (doc/gui/dashboard.md, "Hour
// meters"): the equipments covered and their order, the next work of each,
// the hours used and left, "at most", "and 2 more within 10 h", overdue by
// hours, no bar, no reading yet. Pages only render what these rules give.

const NOW = new Date('2026-12-25T12:00:00.000Z')
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000).toISOString()

function equipment(fields: Partial<EquipmentRow> = {}): EquipmentRow {
  return {
    id: 1,
    name: 'Main engine',
    tracksHours: true,
    hours: 1284,
    hoursUpdatedAt: daysAgo(2),
    ...fields,
  } as EquipmentRow
}

function task(fields: Partial<TaskRow> = {}): TaskRow {
  return {
    id: 1,
    equipmentId: 1,
    name: 'Oil change',
    hoursInterval: 100,
    dueStatus: 'ok',
    dueTrigger: 'hours',
    dueInHours: 41,
    ...fields,
  } as TaskRow
}

const setAside = { reason: 'part', since: '2026-12-01' } as TaskRow['setAside']

describe('hourMeterRows: what the section covers', () => {
  it('holds every equipment in service that tracks hours, whether its reading is old or not', () => {
    const rows = hourMeterRows([
      equipment({ id: 1, name: 'Fresh', hoursUpdatedAt: daysAgo(2) }),
      equipment({ id: 2, name: 'Old', hoursUpdatedAt: daysAgo(40) }),
      equipment({ id: 3, name: 'No meter', tracksHours: false, hours: null, hoursUpdatedAt: undefined }),
      equipment({ id: 4, name: 'Sold', decommissionedAt: '2026-01-01' }),
    ], [], NOW)
    // No task has hours left to show, so both rows come by name.
    expect(rows.map(r => r.name)).toEqual(['Fresh', 'Old'])
  })

  it('is empty without any, so the section is left out', () => {
    expect(hourMeterRows([equipment({ tracksHours: false }), equipment({ decommissionedAt: '2026-01-01' })], [], NOW)).toEqual([])
    expect(hourMeterRows([], [], NOW)).toEqual([])
  })
})

describe('hourMeterRows: the order', () => {
  it('reads the fewest hours left first, then those with no hours left to show, by name', () => {
    const rows = hourMeterRows([
      equipment({ id: 1, name: 'Watermaker' }),
      equipment({ id: 2, name: 'Main engine' }),
      equipment({ id: 3, name: 'Tender outboard', hours: null, hoursUpdatedAt: undefined }),
      equipment({ id: 4, name: 'Winch' }),
      equipment({ id: 5, name: 'Anchor windlass' }),
    ], [
      task({ id: 11, equipmentId: 1, name: 'Seals', hoursInterval: 2000, dueInHours: 1463 }),
      task({ id: 12, equipmentId: 2, name: 'Oil change', dueInHours: 41 }),
      task({ id: 13, equipmentId: 4, name: 'Grease', dueInHours: 5 }),
      // Done but never with a reading: no hours left to show, so no bar.
      task({ id: 14, equipmentId: 5, name: 'Chain', dueInHours: undefined, dueTrigger: undefined }),
    ], NOW)
    expect(rows.map(r => r.name)).toEqual(['Winch', 'Main engine', 'Watermaker', 'Anchor windlass', 'Tender outboard'])
  })

  it('reads equal hours left by name', () => {
    const rows = hourMeterRows([
      equipment({ id: 1, name: 'Main engine' }),
      equipment({ id: 2, name: 'Beta' }),
    ], [
      task({ id: 11, equipmentId: 1, dueInHours: 41 }),
      task({ id: 12, equipmentId: 2, dueInHours: 41 }),
    ], NOW)
    expect(rows.map(r => r.name)).toEqual(['Beta', 'Main engine'])
  })
})

describe('the first three and See more', () => {
  it('shows three rows, then See N more, and Show fewer once unfolded', () => {
    expect(HOUR_METER_ROWS_SHOWN).toBe(3)
    expect(hourMetersSeeMoreText(2, false)).toBe('See 2 more')
    expect(hourMetersSeeMoreText(2, true)).toBe('Show fewer')
  })
})

describe('the reading line', () => {
  it('reads the reading and its age as two parts, or No reading yet', () => {
    expect(readingLineParts(equipment({ hours: 1284, hoursUpdatedAt: daysAgo(12) }), NOW)).toEqual({ text: '1,284\u00a0h', age: ', read 12 days ago' })
    expect(readingLineParts(equipment({ hours: 537, hoursUpdatedAt: daysAgo(2) }), NOW)).toEqual({ text: '537\u00a0h', age: ', read 2 days ago' })
    expect(readingLineParts(equipment({ hours: null, hoursUpdatedAt: undefined }), NOW)).toEqual({ text: 'No reading yet', age: '' })
  })

  it('is one message, so a translation may put the age before the reading', () => {
    const message = '{count, plural, one {{reading}<0>, read {amount} day ago</0>} other {{reading}<0>, read {amount} days ago</0>}}'
    const original = { [message]: (en as Record<string, unknown>)[message] } as typeof en
    i18n.load('en-US', { [message]: ['<0>Seen ', ['amount'], ' days ago</0>: ', ['reading']] })
    try {
      expect(readingLineParts(equipment({ hours: 537, hoursUpdatedAt: daysAgo(2) }), NOW)).toEqual({ text: '', age: 'Seen 2 days ago', after: ': 537\u00a0h' })
    } finally {
      i18n.load('en-US', original)
    }
  })

  it('takes the warning color after 7 days, not before', () => {
    expect(readingAgeWarning(equipment({ hoursUpdatedAt: daysAgo(8) }), NOW)).toBe(true)
    expect(readingAgeWarning(equipment({ hoursUpdatedAt: daysAgo(12) }), NOW)).toBe(true)
    // Exactly 7 days old is not yet after 7 days.
    expect(readingAgeWarning(equipment({ hoursUpdatedAt: daysAgo(7) }), NOW)).toBe(false)
    expect(readingAgeWarning(equipment({ hoursUpdatedAt: daysAgo(2) }), NOW)).toBe(false)
    // No reading, no age to warn about.
    expect(readingAgeWarning(equipment({ hours: null, hoursUpdatedAt: undefined }), NOW)).toBe(false)
  })
})

describe('nextHourTask: the next work', () => {
  it('is the task with the fewest hours left', () => {
    expect(nextHourTask([task({ id: 1, dueInHours: 41 }), task({ id: 2, name: 'Filter', dueInHours: 12 })])?.id).toBe(2)
  })

  it('leaves out overdue, set-aside, dateless and readingless tasks', () => {
    expect(nextHourTask([
      task({ id: 1, dueInHours: 5, dueStatus: 'overdue', dueTrigger: 'hours' }),
      task({ id: 2, dueInHours: 3, setAside }),
      task({ id: 3, dueInHours: 2, hoursInterval: undefined, monthsInterval: 6, dueTrigger: 'months' }),
      task({ id: 4, dueInHours: undefined, dueStatus: 'incomplete', missing: ['hours_reading'] }),
      task({ id: 5, dueInHours: 41 }),
    ])?.id).toBe(5)
  })

  it('counts a task counted in both months and hours, even on the timeline too', () => {
    const both = task({ id: 1, monthsInterval: 12, nextDueDate: '2027-06-01', dueStatus: 'due_soon', dueTrigger: 'months', dueInHours: 41 })
    expect(nextHourTask([both])?.id).toBe(1)
  })

  it('is null when no task has hours left to show: no bar', () => {
    expect(nextHourTask([])).toBeNull()
    expect(nextHourTask([task({ dueInHours: undefined })])).toBeNull()
    expect(nextHourTask([task({ dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -32 })])).toBeNull()
  })
})

describe('hourBarOf: the bar', () => {
  it('reads the hours used of the interval and the hours left', () => {
    const bar = hourBarOf({ hoursInterval: 100, dueInHours: 41 }, false)
    expect(bar?.usedText).toBe('59 of 100\u00a0h used')
    expect(bar?.leftText).toBe('41\u00a0h left')
    expect(bar?.fill).toBeCloseTo(0.59, 10)
    expect(bar?.warning).toBe(false)
  })

  it('is full when due', () => {
    expect(hourBarOf({ hoursInterval: 100, dueInHours: 0 }, false)?.fill).toBe(1)
    expect(hourBarOf({ hoursInterval: 100, dueInHours: -5 }, false)?.fill).toBe(1)
  })

  it('is null when the task has no hours left to show', () => {
    expect(hourBarOf({ hoursInterval: 100, dueInHours: undefined }, false)).toBeNull()
    expect(hourBarOf({ hoursInterval: undefined, dueInHours: 41 }, false)).toBeNull()
  })

  it('rounds the hours to the nearest whole hour', () => {
    const bar = hourBarOf({ hoursInterval: 100, dueInHours: 41.5 }, false)
    expect(bar?.leftText).toBe('42\u00a0h left')
    expect(bar?.usedText).toBe('58 of 100\u00a0h used')
  })

  it('never reads a negative hours used: a reading corrected below the baseline leaves more hours left than the interval', () => {
    // The due point moves past the interval, so the hours left exceed it:
    // the hours used clamp at 0, and the bar stays empty.
    const bar = hourBarOf({ hoursInterval: 100, dueInHours: 120 }, false)
    expect(bar?.usedText).toBe('0 of 100\u00a0h used')
    expect(bar?.fill).toBe(0)
  })

  it('takes the warning color when the hours left are in the due-soon window', () => {
    // Every 100 h: the last 10 h. Every 40 h: the last 8 h (20%).
    expect(hoursLeftInDueSoonWindow(10, 100)).toBe(true)
    expect(hoursLeftInDueSoonWindow(10.1, 100)).toBe(false)
    expect(hoursLeftInDueSoonWindow(8, 40)).toBe(true)
    expect(hoursLeftInDueSoonWindow(8.1, 40)).toBe(false)
    // The due point itself is overdue, not due soon.
    expect(hoursLeftInDueSoonWindow(0, 100)).toBe(false)
    expect(hourBarOf({ hoursInterval: 100, dueInHours: 10 }, false)?.warning).toBe(true)
    expect(hourBarOf({ hoursInterval: 100, dueInHours: 41 }, false)?.warning).toBe(false)
  })
})

describe('at most', () => {
  it('reads at most N h left with a reading older than 7 days', () => {
    expect(hourBarOf({ hoursInterval: 100, dueInHours: 41 }, true)?.leftText).toBe('at most 41\u00a0h left')
    expect(hourBarOf({ hoursInterval: 100, dueInHours: 41 }, false)?.leftText).toBe('41\u00a0h left')
  })

  it('applies on the row from the age of the reading, not before 7 days are past', () => {
    const own = [task({ id: 1, equipmentId: 1, dueInHours: 41 })]
    expect(hourMeterRows([equipment({ hoursUpdatedAt: daysAgo(12) })], own, NOW)[0].next?.leftText).toBe('at most 41\u00a0h left')
    expect(hourMeterRows([equipment({ hoursUpdatedAt: daysAgo(7) })], own, NOW)[0].next?.leftText).toBe('41\u00a0h left')
    expect(hourMeterRows([equipment({ hoursUpdatedAt: daysAgo(2) })], own, NOW)[0].next?.leftText).toBe('41\u00a0h left')
  })
})

describe('and N more within 10 h', () => {
  it('reads and N more within 10 h, or nothing', () => {
    expect(moreWithinText(0)).toBe('')
    expect(moreWithinText(1)).toBe('and 1 more within 10\u00a0h')
    expect(moreWithinText(2)).toBe('and 2 more within 10\u00a0h')
  })

  it('counts the other tasks that come within 10 h after the next work', () => {
    const own = [
      task({ id: 1, dueInHours: 41 }),
      task({ id: 2, dueInHours: 45 }),
      task({ id: 3, dueInHours: 51 }), // exactly 10 h after: within
      task({ id: 4, dueInHours: 52 }), // 11 h after: not within
      task({ id: 5, dueInHours: 44, dueStatus: 'overdue', dueTrigger: 'hours' }),
      task({ id: 6, dueInHours: 43, setAside }),
    ]
    expect(othersWithinTenHours(own, own[0])).toBe(2)
  })
})

describe('overdue by hours', () => {
  it('reads N overdue by hours, in Do next, or nothing', () => {
    expect(overdueByHoursText(0)).toBe('')
    expect(overdueByHoursText(1)).toBe('1 overdue by hours, in Do next')
    expect(overdueByHoursText(2)).toBe('2 overdue by hours, in Do next')
  })

  it('counts the tasks overdue by their hours that are in Do next', () => {
    expect(overdueByHoursCount([
      task({ id: 1, dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -32 }),
      task({ id: 2, dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -5 }),
      task({ id: 3, dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -15, dueInHours: undefined }),
      task({ id: 4, dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -5, setAside }),
      task({ id: 5, dueStatus: 'ok', dueTrigger: 'hours', dueInHours: 41 }),
    ])).toBe(2)
  })

  it('never stands behind a bar, and stands alone when no other task has hours left', () => {
    const rows = hourMeterRows([equipment({ id: 1 })], [
      task({ id: 1, equipmentId: 1, dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -32 }),
    ], NOW)
    expect(rows[0].next).toBeNull()
    expect(rows[0].overdueText).toBe('1 overdue by hours, in Do next')
  })

  it('stands under the bar of the next task when there is one', () => {
    const rows = hourMeterRows([equipment({ id: 1 })], [
      task({ id: 1, equipmentId: 1, dueInHours: 41 }),
      task({ id: 2, equipmentId: 1, dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -32 }),
      task({ id: 3, equipmentId: 1, dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -5 }),
    ], NOW)
    expect(rows[0].next?.taskId).toBe(1)
    expect(rows[0].overdueText).toBe('2 overdue by hours, in Do next')
  })
})

describe('no bar, no reading yet', () => {
  it('has the name and the reading only when no task has hours left to show', () => {
    const rows = hourMeterRows([equipment({ id: 1 })], [
      task({ id: 1, equipmentId: 1, hoursInterval: undefined, monthsInterval: 6, dueInHours: undefined, dueTrigger: 'months' }),
    ], NOW)
    expect(rows[0].next).toBeNull()
    expect(rows[0].readingText).toBe('1,284\u00a0h')
    expect(rows[0].readingAge).toBe(', read 2 days ago')
    expect(rows[0].overdueText).toBe('')
  })

  it('reads No reading yet and no bar while the equipment has no reading', () => {
    const rows = hourMeterRows([equipment({ id: 1, hours: null, hoursUpdatedAt: undefined })], [
      task({ id: 1, equipmentId: 1, dueInHours: undefined, dueStatus: 'incomplete', missing: ['hours_reading'] }),
    ], NOW)
    expect(rows[0].readingText).toBe('No reading yet')
    expect(rows[0].readingAge).toBe('')
    expect(rows[0].readingWarning).toBe(false)
    expect(rows[0].next).toBeNull()
  })
})

describe('hourMeterRows: as the spec draws the block', () => {
  it('reads the example of doc/gui/dashboard.md, "Hour meters"', () => {
    const rows = hourMeterRows([
      equipment({ id: 1, name: 'Main engine', hours: 1284, hoursUpdatedAt: daysAgo(12) }),
      equipment({ id: 2, name: 'Watermaker', hours: 537, hoursUpdatedAt: daysAgo(2) }),
    ], [
      task({ id: 11, equipmentId: 1, name: 'Oil change', hoursInterval: 100, dueInHours: 41 }),
      task({ id: 12, equipmentId: 1, name: 'Fuel filter', hoursInterval: 100, dueInHours: 45 }),
      task({ id: 13, equipmentId: 1, name: 'Impeller', hoursInterval: 100, dueInHours: 51 }),
      task({ id: 21, equipmentId: 2, name: 'High-pressure pump seals', hoursInterval: 2000, dueInHours: 1463 }),
    ], NOW)
    expect(rows.map(r => r.name)).toEqual(['Main engine', 'Watermaker'])
    const [engine, watermaker] = rows
    expect(engine.readingText).toBe('1,284\u00a0h')
    expect(engine.readingAge).toBe(', read 12 days ago')
    expect(engine.readingWarning).toBe(true)
    expect(engine.next).toMatchObject({
      taskId: 11,
      name: 'Oil change',
      usedText: '59 of 100\u00a0h used',
      leftText: 'at most 41\u00a0h left',
      moreText: 'and 2 more within 10\u00a0h',
      warning: false,
    })
    expect(engine.next?.fill).toBeCloseTo(0.59, 10)
    expect(engine.overdueText).toBe('')
    expect(watermaker.readingText).toBe('537\u00a0h')
    expect(watermaker.readingAge).toBe(', read 2 days ago')
    expect(watermaker.readingWarning).toBe(false)
    expect(watermaker.next).toMatchObject({
      taskId: 21,
      name: 'High-pressure pump seals',
      usedText: '537 of 2,000\u00a0h used',
      leftText: '1,463\u00a0h left',
      moreText: '',
      warning: false,
    })
  })
})

describe('reminderLineText: the reminder line at the top of the section', () => {
  const bar = {
    taskId: 11, name: 'Oil change', usedText: '59 of 100\u00a0h used', leftText: '41\u00a0h left',
    fill: 0.59, warning: false, moreText: '',
  }

  function row(fields: Partial<HourMeterRow> = {}): HourMeterRow {
    return {
      equipmentId: 1,
      name: 'Main engine',
      readingText: '1,284\u00a0h',
      readingAge: ', read 12 days ago',
      readingWarning: true,
      next: null,
      overdueText: '',
      ...fields,
    }
  }

  it('names the one meter due, with the second sentence when it shows hours left', () => {
    expect(reminderLineText([{ id: 1, name: 'Main engine' }], [row({ next: bar })])).toBe(
      'Main engine is due for a reading. If it has run since, fewer hours are left than shown.',
    )
  })

  it('counts the meters due, with the second sentence when one of them shows hours left', () => {
    const due = [{ id: 1, name: 'Main engine' }, { id: 2, name: 'Tender outboard' }]
    expect(reminderLineText(due, [row({ next: bar }), row({ equipmentId: 2, name: 'Tender outboard' })])).toBe(
      '2 are due for a reading. If they have run since, fewer hours are left than shown.',
    )
  })

  it('drops the second sentence when none of the due meters shows hours left', () => {
    expect(reminderLineText([{ id: 1, name: 'Main engine' }], [row()])).toBe('Main engine is due for a reading.')
    expect(reminderLineText([{ id: 1, name: 'Main engine' }, { id: 2, name: 'Tender' }], [row(), row({ equipmentId: 2 })])).toBe(
      '2 are due for a reading.',
    )
    // A bar on a meter that is not due does not bring the second sentence back.
    expect(reminderLineText([{ id: 1, name: 'Main engine' }], [row(), row({ equipmentId: 2, next: bar })])).toBe(
      'Main engine is due for a reading.',
    )
  })
})

describe('sectionMeterEquipments: what Update opens the form for', () => {
  function row(equipmentId: number): HourMeterRow {
    return {
      equipmentId,
      name: 'Meter',
      readingText: '100\u00a0h',
      readingAge: ', read today',
      readingWarning: false,
      next: null,
      overdueText: '',
    }
  }

  it('holds every equipment of the section, in the rows order', () => {
    const equipments = [
      equipment({ id: 1, name: 'Main engine' }),
      equipment({ id: 2, name: 'Watermaker' }),
      equipment({ id: 3, name: 'Tender outboard' }),
    ]
    expect(sectionMeterEquipments(equipments, [row(2), row(1), row(3)]).map(eq => eq.name)).toEqual([
      'Watermaker',
      'Main engine',
      'Tender outboard',
    ])
  })

  it('drops a row whose equipment the list did not give', () => {
    expect(sectionMeterEquipments([equipment({ id: 2 })], [row(2), row(9)]).map(eq => eq.id)).toEqual([2])
  })
})
