import { describe, expect, it } from 'vitest'
import { dueLine, isDue } from '@/lib/dashboard'

// The Dashboard's due-task rules shared with other screens (doc/gui/
// dashboard.md).

describe('isDue', () => {
  it('lists overdue and due soon tasks, never OK ones or ones with no due status', () => {
    expect(isDue({ dueStatus: 'overdue' })).toBe(true)
    expect(isDue({ dueStatus: 'due_soon' })).toBe(true)
    expect(isDue({ dueStatus: 'ok' })).toBe(false)
    // A decommissioned equipment's tasks have no due status.
    expect(isDue({})).toBe(false)
  })
})

describe('dueLine', () => {
  it('an overdue task is red, with its timing text alone', () => {
    // The word table of the new look: "15 days late" instead of "Overdue — 15d ago".
    expect(dueLine({ dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -3 }))
      .toEqual({ className: 'due-indicator due-indicator--overdue', text: '3 days late' })
  })

  it('a task due soon is amber, with its status label and timing text', () => {
    expect(dueLine({ dueStatus: 'due_soon', dueTrigger: 'hours', dueInHours: 80 }))
      .toEqual({ className: 'due-indicator due-indicator--due-soon', text: 'Due soon — in 80\u00a0h' })
  })

  it('an incomplete task is not red, and names what it lacks (#103)', () => {
    expect(dueLine({ dueStatus: 'incomplete', dueTrigger: 'expiry', missing: ['expiry_date'] }))
      .toEqual({ className: 'due-indicator due-indicator--incomplete', text: 'May be overdue — no expiry date' })
  })
})
