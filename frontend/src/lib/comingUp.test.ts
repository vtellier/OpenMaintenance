import { describe, expect, it } from 'vitest'
import { addDays } from '@/lib/calendar-date'
import { LATE_AXIS_MAX_DAYS, comingUpLineLabel, comingUpTimeline, namedAxisMonths, textSideOf } from '@/lib/comingUp'
import type { ComingUpAxis, ComingUpLine, ComingUpOptions, ComingUpTask } from '@/lib/comingUp'

// Coming up (doc/gui/dashboard.md, "Coming up"): the pure function from the
// tasks, the period and today to the lines, the late bars and the axis, each
// position a fraction of the axis (0 at its start, 1 at its end).

const TODAY = '2026-03-15'

function options(partial: Partial<ComingUpOptions> = {}): ComingUpOptions {
  return {
    period: partial.period ?? 3,
    today: partial.today ?? TODAY,
    showLate: partial.showLate ?? false,
    unfolded: partial.unfolded ?? false,
  }
}

describe('comingUpTimeline, the axis', () => {
  it('runs from today to the period end and names every month it touches', () => {
    const { axis } = comingUpTimeline([], options())
    expect(axis.start).toBe(TODAY)
    expect(axis.end).toBe('2026-06-15')
    expect(axis.today).toBe(0)
    // 92 days from Mar 15 to Jun 15; the 1sts fall on days 17, 47 and 78.
    expect(axis.months.map(m => m.label)).toEqual(['Mar', 'Apr', 'May', 'Jun'])
    expect(axis.months.map(m => m.position)).toEqual([0, 17 / 92, 47 / 92, 78 / 92])
  })

  it('leaves out a month that starts exactly on the end date', () => {
    const { axis } = comingUpTimeline([], options({ today: '2026-03-01' }))
    expect(axis.end).toBe('2026-06-01')
    expect(axis.months.map(m => m.label)).toEqual(['Mar', 'Apr', 'May'])
    expect(axis.months.map(m => m.position)).toEqual([0, 31 / 92, 61 / 92])
  })

  it('ends the period on the same day of the month, or its last day when that month is shorter', () => {
    expect(comingUpTimeline([], options({ today: '2026-01-31' })).axis.end).toBe('2026-04-30')
    expect(comingUpTimeline([], options({ today: '2023-11-30' })).axis.end).toBe('2024-02-29')
    expect(comingUpTimeline([], options({ today: '2026-08-31', period: 6 })).axis.end).toBe('2027-02-28')
    expect(comingUpTimeline([], options({ period: 12 })).axis.end).toBe('2027-03-15')
  })

  it('starts at the oldest late due date, 75 days back at most, and cuts an older bar at the edge', () => {
    const tasks: ComingUpTask[] = [
      { id: 1, name: 'Ancient', dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -90, nextDueDate: '2025-12-01', urgency: 1.5 },
      { id: 2, name: 'Recent', dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -45, nextDueDate: '2026-01-15', urgency: 1.2 },
    ]
    const { axis, lines } = comingUpTimeline(tasks, options({ today: '2026-03-01', showLate: true }))
    // The oldest due date is Dec 1, but the axis reaches back 75 days at most: Dec 16.
    expect(axis.start).toBe('2025-12-16')
    expect(axis.end).toBe('2026-06-01')
    // 167 days from Dec 16 to Jun 1; today is day 75.
    expect(axis.today).toBe(75 / 167)
    expect(axis.months.map(m => m.label)).toEqual(['Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May'])
    const ancient = lines.find(l => l.id === 1)
    expect(ancient?.kind).toBe('late-bar')
    expect(ancient?.bar?.from).toBe(0)
    expect(ancient?.bar?.to).toBe(75 / 167)
    const recent = lines.find(l => l.id === 2)
    expect(recent?.bar?.from).toBe(30 / 167)
    expect(recent?.bar?.to).toBe(75 / 167)
  })

  it('starts at the oldest late due date when it is within the 75 days', () => {
    const tasks: ComingUpTask[] = [
      { id: 1, name: 'Late', dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -45, nextDueDate: '2026-01-15', urgency: 1.5 },
    ]
    const { axis } = comingUpTimeline(tasks, options({ today: '2026-03-01', showLate: true }))
    expect(axis.start).toBe('2026-01-15')
    expect(axis.today).toBe(45 / 137)
  })

  it('does not reach back for a late task with no due date past, one overdue by its hours', () => {
    const tasks: ComingUpTask[] = [
      { id: 1, name: 'Impeller', dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -32, urgency: 1.2 },
      { id: 2, name: 'Date ahead', dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -10, nextDueDate: '2026-04-15', urgency: 1.1 },
    ]
    const { axis } = comingUpTimeline(tasks, options({ today: '2026-03-01', showLate: true }))
    expect(axis.start).toBe('2026-03-01')
    expect(axis.today).toBe(0)
  })
})

describe('comingUpTimeline, the dated lines', () => {
  it('puts one line per task by date, a dot at its next due date and the date as its text', () => {
    const tasks: ComingUpTask[] = [
      { id: 1, name: 'Fuel filter', equipmentName: 'Engine', dueStatus: 'due_soon', dueTrigger: 'months', dueInDays: 17, nextDueDate: '2026-04-01', urgency: 0.9 },
      { id: 2, name: 'Fire extinguisher check', equipmentName: 'Boat', dueStatus: 'ok', dueTrigger: 'months', dueInDays: 47, nextDueDate: '2026-05-01', urgency: 0.5 },
      { id: 3, name: 'Beyond the period', dueStatus: 'ok', dueTrigger: 'months', dueInDays: 108, nextDueDate: '2026-07-01', urgency: 0.3 },
      { id: 4, name: 'Late', dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -14, nextDueDate: '2026-03-01', urgency: 1.4 },
      { id: 5, name: 'Unknown', dueStatus: 'incomplete', urgency: 1.1 },
      { id: 6, name: 'Parked', dueStatus: 'ok', dueTrigger: 'months', nextDueDate: '2026-04-05', setAside: { reason: 'part', since: '2026-03-01' } },
      { id: 7, name: 'No status', nextDueDate: '2026-04-05' },
    ]
    const { lines } = comingUpTimeline(tasks, options())
    expect(lines.map(l => l.id)).toEqual([1, 2])
    const [first, second] = lines
    expect(first.kind).toBe('due')
    expect(first.dot).toBe(17 / 92)
    expect(first.textAt).toBe(17 / 92)
    expect(first.text).toBe('Apr 1')
    expect(first.color).toBe('warning')
    expect(first.name).toBe('Fuel filter')
    expect(first.equipmentName).toBe('Engine')
    expect(second.kind).toBe('due')
    expect(second.dot).toBe(47 / 92)
    expect(second.text).toBe('May 1')
    expect(second.color).toBe('muted')
  })

  it('orders the lines by date, then by name, then by id', () => {
    const tasks: ComingUpTask[] = [
      { id: 9, name: 'Belt', dueStatus: 'ok', dueTrigger: 'months', nextDueDate: '2026-04-01' },
      { id: 5, name: 'Oil change', dueStatus: 'ok', dueTrigger: 'months', nextDueDate: '2026-04-01' },
      { id: 7, name: 'Anode', dueStatus: 'ok', dueTrigger: 'months', nextDueDate: '2026-03-20' },
      { id: 4, name: 'Oil change', dueStatus: 'ok', dueTrigger: 'months', nextDueDate: '2026-04-01' },
    ]
    const { lines } = comingUpTimeline(tasks, options())
    expect(lines.map(l => l.id)).toEqual([7, 9, 4, 5])
  })

  it('gives a set-aside task a hollow dot at its return date and none at its due date', () => {
    const tasks: ComingUpTask[] = [
      { id: 1, name: 'Life raft service', dueStatus: 'ok', dueTrigger: 'months', dueInDays: 26, nextDueDate: '2026-04-10', setAside: { reason: 'professional', since: '2026-03-01', until: '2026-04-20' } },
      { id: 2, name: 'Far return', dueStatus: 'ok', dueTrigger: 'months', nextDueDate: '2026-04-10', setAside: { reason: 'part', since: '2026-03-01', until: '2026-08-01' } },
      { id: 3, name: 'No return', dueStatus: 'ok', dueTrigger: 'months', nextDueDate: '2026-04-10', setAside: { reason: 'moment', since: '2026-03-01' } },
    ]
    const { lines } = comingUpTimeline(tasks, options())
    expect(lines.map(l => l.id)).toEqual([1])
    const line = lines[0]
    expect(line.kind).toBe('return')
    expect(line.dot).toBe(36 / 92)
    expect(line.textAt).toBe(36 / 92)
    expect(line.text).toBe('Apr 20, back on your list')
    expect(line.color).toBe('muted')
  })

  it('keeps a set-aside overdue task out of the late bars, its return dot only', () => {
    const tasks: ComingUpTask[] = [
      { id: 1, name: 'Parked late', dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -5, nextDueDate: '2026-03-10', urgency: 2, setAside: { reason: 'part', since: '2026-03-01', until: '2026-04-01' } },
    ]
    const { lines } = comingUpTimeline(tasks, options({ showLate: true }))
    expect(lines.map(l => l.id)).toEqual([1])
    expect(lines[0].kind).toBe('return')
    expect(lines[0].dot).toBe(17 / 92)
  })

  it('puts a task counted in both on one line: its dot, and its hours with the date', () => {
    const tasks: ComingUpTask[] = [
      { id: 1, name: 'Raw-water pump impeller', equipmentName: 'Main engine', dueStatus: 'due_soon', dueTrigger: 'months', dueInDays: 17, dueInHours: 118, nextDueDate: '2026-04-01', urgency: 0.9 },
    ]
    const { lines } = comingUpTimeline(tasks, options())
    expect(lines.map(l => l.id)).toEqual([1])
    expect(lines[0].kind).toBe('due')
    expect(lines[0].dot).toBe(17 / 92)
    expect(lines[0].text).toBe('Apr 1 or 118\u00a0h')
    expect(lines[0].color).toBe('warning')
  })

  it('leaves a task counted in both whose date is past the period off the timeline', () => {
    const tasks: ComingUpTask[] = [
      { id: 1, name: 'Far date', equipmentName: 'Main engine', dueStatus: 'ok', dueTrigger: 'months', dueInHours: 5, nextDueDate: '2026-09-01', urgency: 0.4 },
      { id: 2, name: 'Far date, soon by hours', equipmentName: 'Main engine', dueStatus: 'due_soon', dueTrigger: 'hours', dueInHours: 8, nextDueDate: '2026-09-01', urgency: 0.95 },
      { id: 3, name: 'Far date, no hours', equipmentName: 'Main engine', dueStatus: 'ok', dueTrigger: 'months', nextDueDate: '2026-09-01', urgency: 0.3 },
    ]
    const { lines } = comingUpTimeline(tasks, options())
    // No dot in the period, and no line under the timeline either: a task
    // counted in hours shows under Home's Hour meters block instead
    // (doc/gui/dashboard.md, "Coming up").
    expect(lines).toEqual([])
  })

  it('reads an expiry task as every screen does, with what the date is', () => {
    const tasks: ComingUpTask[] = [
      { id: 1, name: 'Fire extinguisher', dueStatus: 'due_soon', dueTrigger: 'expiry', dueInDays: 17, nextDueDate: '2026-04-01' },
    ]
    const { lines } = comingUpTimeline(tasks, options())
    expect(lines[0].text).toBe('Expires Apr 1')
    expect(lines[0].color).toBe('warning')
  })

  it('reads the date as every screen does, with its year across New Year when far out', () => {
    const tasks: ComingUpTask[] = [
      { id: 1, name: 'Soon', dueStatus: 'due_soon', dueTrigger: 'months', dueInDays: 26, nextDueDate: '2027-01-15' },
      { id: 2, name: 'Later', dueStatus: 'ok', dueTrigger: 'months', dueInDays: 132, nextDueDate: '2027-05-01' },
    ]
    const { lines, axis } = comingUpTimeline(tasks, options({ today: '2026-12-20', period: 6 }))
    expect(axis.end).toBe('2027-06-20')
    expect(axis.months.map(m => m.label)).toEqual(['Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'])
    expect(lines.map(l => l.text)).toEqual(['Jan 15', 'May 1, 2027'])
    expect(lines[0].dot).toBe(26 / 182)
    expect(lines[1].dot).toBe(132 / 182)
  })
})

describe('comingUpTimeline, the late lines', () => {
  const lateTasks: ComingUpTask[] = [
    { id: 1, name: 'Strip, clean and grease', dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -45, nextDueDate: '2026-01-15', urgency: 1.5 },
    { id: 2, name: 'Impeller', dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -32, urgency: 1.2 },
    { id: 3, name: 'Both late', dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -10, nextDueDate: '2026-04-15', urgency: 1.1 },
    { id: 4, name: 'Parked late', dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -10, nextDueDate: '2026-02-19', urgency: 2, setAside: { reason: 'part', since: '2026-02-01' } },
    { id: 5, name: 'Fuel filter', dueStatus: 'due_soon', dueTrigger: 'months', dueInDays: 19, nextDueDate: '2026-03-20', urgency: 0.9 },
  ]

  it('puts the late tasks of Do next first, in urgency order, each with a bar from its due date to today', () => {
    const { lines } = comingUpTimeline(lateTasks, options({ today: '2026-03-01', showLate: true }))
    expect(lines.map(l => l.id)).toEqual([1, 2, 3, 5])
    const [bar, dot, bothLate, due] = lines
    expect(bar.kind).toBe('late-bar')
    expect(bar.bar).toEqual({ from: 0, to: 45 / 137 })
    expect(bar.textAt).toBe(45 / 137)
    expect(bar.text).toBe('45 days late')
    expect(bar.color).toBe('late')
    // Overdue by its hours: no due date to bar from, a dot on today.
    expect(dot.kind).toBe('late-dot')
    expect(dot.dot).toBe(45 / 137)
    expect(dot.textAt).toBe(45 / 137)
    expect(dot.text).toBe('32\u00a0h over')
    expect(dot.color).toBe('late')
    // Overdue by its hours although it also carries a date ahead: a dot on today, no bar, no second line.
    expect(bothLate.kind).toBe('late-dot')
    expect(bothLate.dot).toBe(45 / 137)
    expect(bothLate.text).toBe('10\u00a0h over')
    expect(due.kind).toBe('due')
    expect(due.dot).toBe(64 / 137)
    expect(due.text).toBe('Mar 20')
    expect(due.color).toBe('warning')
  })

  it('leaves the late tasks off when they are not shown, and starts the axis at today', () => {
    const { lines, axis } = comingUpTimeline(lateTasks, options({ today: '2026-03-01' }))
    expect(lines.map(l => l.id)).toEqual([5])
    expect(axis.start).toBe('2026-03-01')
    expect(axis.today).toBe(0)
  })

  it('draws a dot on today for a late task due today, not a zero-width bar', () => {
    const tasks: ComingUpTask[] = [
      { id: 1, name: 'Due today', dueStatus: 'overdue', dueTrigger: 'months', dueInDays: 0, nextDueDate: '2026-03-01', urgency: 1 },
    ]
    const { lines, axis } = comingUpTimeline(tasks, options({ today: '2026-03-01', showLate: true }))
    expect(axis.start).toBe('2026-03-01')
    expect(lines.map(l => l.kind)).toEqual(['late-dot'])
    expect(lines[0].dot).toBe(axis.today)
    expect(lines[0].bar).toBeUndefined()
    expect(lines[0].textAt).toBe(axis.today)
    expect(lines[0].text).toBe('Due today')
    expect(lines[0].color).toBe('late')
  })

  it('bars only the late tasks Do next shows: its three cards, or all once unfolded', () => {
    const tasks: ComingUpTask[] = [
      { id: 1, name: 'One', dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -50, nextDueDate: '2026-01-10', urgency: 1.9 },
      { id: 2, name: 'Two', dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -40, nextDueDate: '2026-01-20', urgency: 1.7 },
      { id: 3, name: 'Three', dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -30, nextDueDate: '2026-01-30', urgency: 1.5 },
      { id: 4, name: 'Four', dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -20, nextDueDate: '2026-02-09', urgency: 1.3 },
      // The oldest due date on the least urgent task: only unfolded does the axis reach back to it.
      { id: 5, name: 'Five', dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -70, nextDueDate: '2025-12-21', urgency: 1.1 },
    ]
    const folded = comingUpTimeline(tasks, options({ today: '2026-03-01', showLate: true }))
    expect(folded.lines.map(l => l.id)).toEqual([1, 2, 3])
    expect(folded.axis.start).toBe('2026-01-10')
    const unfolded = comingUpTimeline(tasks, options({ today: '2026-03-01', showLate: true, unfolded: true }))
    expect(unfolded.lines.map(l => l.id)).toEqual([1, 2, 3, 4, 5])
    expect(unfolded.axis.start).toBe('2025-12-21')
  })
})

describe('comingUpTimeline, the tasks counted in hours', () => {
  it('leaves each task counted in hours only off the timeline, under Home\'s Hour meters block instead', () => {
    const tasks: ComingUpTask[] = [
      { id: 1, name: 'Raw-water pump impeller', equipmentName: 'Main engine', dueStatus: 'ok', dueTrigger: 'hours', dueInHours: 118, urgency: 0.4 },
      { id: 2, name: 'Oil change', equipmentName: 'Main engine', dueStatus: 'due_soon', dueTrigger: 'hours', dueInHours: 8, urgency: 0.95 },
      { id: 3, name: 'Overdue hours', dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -32, urgency: 1.3 },
      { id: 4, name: 'Parked hours', dueStatus: 'ok', dueTrigger: 'hours', dueInHours: 50, setAside: { reason: 'part', since: '2026-03-01' } },
      { id: 5, name: 'No date yet', dueStatus: 'ok', urgency: 0.1 },
    ]
    const { lines } = comingUpTimeline(tasks, options())
    // Nobody knows when the hours will be reached: not on the timeline, nor
    // listed under it — they show under Home's Hour meters block instead
    // (doc/gui/dashboard.md, "Coming up").
    expect(lines).toEqual([])
  })

  it('shows an hours-overdue task as a dot on today when the late tasks are shown', () => {
    const tasks: ComingUpTask[] = [
      { id: 1, name: 'Impeller', equipmentName: 'Main engine', dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -32, urgency: 1.3 },
    ]
    const shown = comingUpTimeline(tasks, options({ showLate: true }))
    expect(shown.lines.map(l => l.kind)).toEqual(['late-dot'])
    const hidden = comingUpTimeline(tasks, options())
    expect(hidden.lines).toEqual([])
  })
})

describe('comingUpTimeline', () => {
  it('answers no lines but the axis when there is nothing in the period', () => {
    const result = comingUpTimeline([], options())
    expect(result.lines).toEqual([])
    expect(result.axis.start).toBe(TODAY)
    expect(result.axis.end).toBe('2026-06-15')
  })

  it('does not reorder the tasks it is given', () => {
    const tasks: ComingUpTask[] = [
      { id: 2, name: 'B', dueStatus: 'ok', dueTrigger: 'months', nextDueDate: '2026-05-01' },
      { id: 1, name: 'A', dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -3, nextDueDate: '2026-03-12', urgency: 1.2 },
    ]
    comingUpTimeline(tasks, options({ showLate: true }))
    expect(tasks.map(t => t.id)).toEqual([2, 1])
  })
})

describe('LATE_AXIS_MAX_DAYS', () => {
  it('is the 75 days the axis reaches back for the late bars at most', () => {
    expect(LATE_AXIS_MAX_DAYS).toBe(75)
  })
})

describe('namedAxisMonths', () => {
  const months = (positions: number[]): ComingUpAxis['months'] =>
    positions.map((position, index) => ({ label: 'M' + index, position }))
  const span = (count: number) => Array.from({ length: count }, (_, index) => index / count)

  it('names every month on a computer while they are far enough apart', () => {
    // 13 months over a year: about 0.08 of the axis between two 1sts.
    expect(namedAxisMonths(months(span(13)), false).map(m => m.label)).toEqual(months(span(13)).map(m => m.label))
  })

  it('names every month on a phone while they do not touch', () => {
    expect(namedAxisMonths(months(span(4)), true).map(m => m.label)).toEqual(['M0', 'M1', 'M2', 'M3'])
    expect(namedAxisMonths(months(span(7)), true).map(m => m.label)).toEqual(['M0', 'M1', 'M2', 'M3', 'M4', 'M5', 'M6'])
    // 8 months are 0.125 of the axis apart: they do not touch, so all are named.
    expect(namedAxisMonths(months(span(8)), true).map(m => m.label)).toEqual(months(span(8)).map(m => m.label))
  })

  it("leaves the start's month out when it would touch the next 1st, and names the 1sts", () => {
    // The start near a month end: the start's month at 0, the next 1st two days later.
    // Naming the start's month would push that 1st out and skip a month between
    // two named ones — 'Dec, Feb, Mar' on a phone — so the start's month is the
    // one left out (issue #357).
    const near = months([0, 2 / 90, 33 / 90, 61 / 90])
    expect(namedAxisMonths(near, true).map(m => m.label)).toEqual(['M1', 'M2', 'M3'])
    expect(namedAxisMonths(near, false).map(m => m.label)).toEqual(['M1', 'M2', 'M3'])
  })

  it('on a computer too: the start\'s month left out, no month skipped between two named ones', () => {
    // The start two days before a 1st over five months: 'Oct, Dec, Jan' today
    // becomes the 1sts all named (issue #357).
    const near = months([0, 2 / 150, 32 / 150, 63 / 150, 93 / 150])
    expect(namedAxisMonths(near, false).map(m => m.label)).toEqual(['M1', 'M2', 'M3', 'M4'])
    expect(namedAxisMonths(near, true).map(m => m.label)).toEqual(['M1', 'M2', 'M3', 'M4'])
  })

  it('never skips a month between two named ones unless all are thinned out evenly', () => {
    // Whatever the positions, the named indices form an arithmetic progression.
    const sets = [
      [0, 2 / 90, 33 / 90, 61 / 90],
      [0, 0.05, 0.12, 0.19, 0.26, 0.33, 0.4],
      [0, 0.02, 0.1, 0.18, 0.26, 0.34, 0.42, 0.5],
      span(13),
      span(8),
    ]
    for (const positions of sets) {
      for (const isPhone of [true, false]) {
        const all = months(positions)
        const indices = namedAxisMonths(all, isPhone).map(m => all.indexOf(m))
        const stride = indices.length > 1 ? indices[1] - indices[0] : 1
        expect(
          indices.every((index, j) => j === 0 || index - indices[j - 1] === stride),
          `positions ${positions} phone=${isPhone}`,
        ).toBe(true)
      }
    }
  })

  it('names every second month from the next on a phone over a year, where the start would touch the next 1st', () => {
    // Issue #361, answer 3: the start's month would touch the next 1st, so it
    // is never named — the names start at the next month.
    expect(namedAxisMonths(months(span(13)), true).map(m => m.label)).toEqual(['M1', 'M3', 'M5', 'M7', 'M9', 'M11'])
  })

  it("keeps the positions, and leaves the start's month out when it would touch the next", () => {
    const named = namedAxisMonths(months(span(13)), true)
    expect(named[0].label).toBe('M1')
    expect(named[0].position).toBe(1 / 13)
    expect(named.map(m => m.position)).toEqual([1 / 13, 3 / 13, 5 / 13, 7 / 13, 9 / 13, 11 / 13])
  })

  it("on 26 December, a phone over a year names Jan Mar May Jul Sep Nov, never the start's December", () => {
    // Issue #361, answer 3: December starts 5 days before the next 1st, so it
    // would touch it and is never named; among the even thinnings naming the
    // most months, the one starting at the earliest month wins — January, not
    // February.
    const { axis } = comingUpTimeline([], options({ period: 12, today: '2026-12-26' }))
    expect(namedAxisMonths(axis.months, true).map(m => m.label)).toEqual(['Jan', 'Mar', 'May', 'Jul', 'Sep', 'Nov'])
  })

  it('follows the rule over every day of a year, both widths, the three periods, with and without a late task', () => {
    // Issue #361, answer 3 (doc/gui/dashboard.md, "Coming up", "The axis"):
    // the named months sit far enough apart, form an even thinning, leave the
    // start's month out when it would touch the next, and no other even
    // thinning names more months, or as many from an earlier month.
    for (let day = 0; day < 365; day++) {
      const today = addDays('2026-01-01', day)
      for (const isPhone of [true, false]) {
        for (const period of [3, 6, 12] as const) {
          for (const showLate of [false, true]) {
            const tasks: ComingUpTask[] = showLate
              ? [{ id: 1, name: 'Matrix Late', dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -20, nextDueDate: addDays(today, -20), urgency: 1.5 }]
              : []
            const { axis } = comingUpTimeline(tasks, options({ period, today, showLate }))
            const months = axis.months
            const named = namedAxisMonths(months, isPhone)
            const minGap = isPhone ? 30 / 300 : 30 / 560
            const where = `today ${today}, phone ${isPhone}, period ${period}, late ${showLate}`
            const indices = named.map(m => months.indexOf(m))
            // An even thinning: the named indices form an arithmetic progression.
            const step = indices.length > 1 ? indices[1] - indices[0] : 1
            expect(indices.every((index, j) => j === 0 || index - indices[j - 1] === step), where).toBe(true)
            // Far enough apart to read.
            expect(
              indices.every((index, j) => j === 0 || months[index].position - months[indices[j - 1]].position >= minGap),
              where,
            ).toBe(true)
            // The start's month would touch the next: it is never named.
            const startTouches = months.length > 1 && months[1].position - months[0].position < minGap
            if (startTouches) expect(indices.includes(0), where).toBe(false)
            // No other even thinning names more months, or as many from an earlier month.
            const firstMin = startTouches ? 1 : 0
            let most = 0
            let earliest = months.length
            for (let first = firstMin; first < months.length; first++) {
              for (let stride = 1; stride <= months.length; stride++) {
                const candidate: number[] = []
                for (let index = first; index < months.length; index += stride) candidate.push(index)
                const apart = candidate.every(
                  (index, j) => j === 0 || months[index].position - months[candidate[j - 1]].position >= minGap,
                )
                if (!apart) continue
                if (candidate.length > most) {
                  most = candidate.length
                  earliest = first
                } else if (candidate.length === most && first < earliest) {
                  earliest = first
                }
              }
            }
            expect(named.length, where).toBe(most)
            if (startTouches) expect(indices[0], where).toBe(earliest)
          }
        }
      }
    }
  }, 30000)
})

describe('textSideOf', () => {
  it('puts the text right of its mark except near the right edge, where it sits left so it is never cut', () => {
    expect(textSideOf(0)).toBe('right')
    expect(textSideOf(0.5)).toBe('right')
    expect(textSideOf(0.62)).toBe('right')
    expect(textSideOf(0.63)).toBe('left')
    expect(textSideOf(0.9)).toBe('left')
    expect(textSideOf(1)).toBe('left')
  })
})

describe('comingUpLineLabel', () => {
  const line = (partial: Partial<ComingUpLine>): ComingUpLine => ({
    id: 1,
    name: 'Fuel filter',
    equipmentName: 'Main engine',
    kind: 'due',
    dot: 0.2,
    textAt: 0.2,
    text: 'Apr 1',
    color: 'warning',
    ...partial,
  })

  it('reads the task, its equipment and its text', () => {
    expect(comingUpLineLabel(line({}))).toBe('Fuel filter (Main engine), Apr 1')
    expect(comingUpLineLabel(line({ kind: 'late-bar', text: '61 days late', color: 'late' }))).toBe(
      'Fuel filter (Main engine), 61 days late',
    )
  })

  it('leaves the equipment out when the list did not give it', () => {
    expect(comingUpLineLabel(line({ equipmentName: '' }))).toBe('Fuel filter, Apr 1')
  })
})
