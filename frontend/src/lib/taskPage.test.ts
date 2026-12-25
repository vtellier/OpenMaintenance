import { describe, expect, it } from 'vitest'
import {
  deleteTaskQuestion, descriptionParts, doneHeading, mayBeOverdue, outOfServiceText, readsTotalHours, taskBackHref, taskBackLabel,
  taskDeletedHash, taskPageTiming, wasTaskDeleted,
} from '@/lib/taskPage'

// The rules of the task page (doc/gui/tasks.md, "Task page"; navigation.md,
// "Pages below a section"). Pages only render them.

const ORIGIN = 'http://localhost:5173'
const EQUIPMENT = '/s/my-space/equipments/12'

describe('taskBackHref', () => {
  it('leads to the page the task was opened from, when it was in the app', () => {
    expect(taskBackHref(ORIGIN + '/s/my-space/equipments/12', ORIGIN, EQUIPMENT)).toBe('/s/my-space/equipments/12')
    expect(taskBackHref(ORIGIN + '/s/my-space/?from=home', ORIGIN, EQUIPMENT)).toBe('/s/my-space/?from=home')
  })

  it('leads to the equipment when opened from outside the app', () => {
    expect(taskBackHref('', ORIGIN, EQUIPMENT)).toBe(EQUIPMENT)
    expect(taskBackHref('https://another-site.example/page', ORIGIN, EQUIPMENT)).toBe(EQUIPMENT)
    expect(taskBackHref('not a url', ORIGIN, EQUIPMENT)).toBe(EQUIPMENT)
  })

  it('does not lead back to the sign-in page or off the app', () => {
    expect(taskBackHref(ORIGIN + '/sign-in', ORIGIN, EQUIPMENT)).toBe(EQUIPMENT)
    expect(taskBackHref(ORIGIN + '//another-site.example', ORIGIN, EQUIPMENT)).toBe(EQUIPMENT)
  })
})

describe('taskBackLabel', () => {
  it('names the equipment when Back leads to it', () => {
    expect(taskBackLabel(EQUIPMENT, EQUIPMENT, 'Main engine')).toBe('Main engine')
    // A query string on the equipment's address does not change where Back leads.
    expect(taskBackLabel(EQUIPMENT + '?from=home', EQUIPMENT, 'Main engine')).toBe('Main engine')
  })

  it('names the in-app page Back leads to, not the equipment', () => {
    expect(taskBackLabel('/s/my-space/set-aside', EQUIPMENT, 'Main engine')).toBe("Can't do yet")
    expect(taskBackLabel('/s/my-space/', EQUIPMENT, 'Main engine')).toBe('Home')
    expect(taskBackLabel('/s/my-space', EQUIPMENT, 'Main engine')).toBe('Home')
    expect(taskBackLabel('/s/my-space/?from=home', EQUIPMENT, 'Main engine')).toBe('Home')
    expect(taskBackLabel('/s/my-space/equipments', EQUIPMENT, 'Main engine')).toBe('Equipment')
    expect(taskBackLabel('/s/my-space/history', EQUIPMENT, 'Main engine')).toBe('History')
  })

  it('names a page whose own name is not loaded by its kind, and an unknown path Back', () => {
    expect(taskBackLabel('/s/my-space/equipments/99', EQUIPMENT, 'Main engine')).toBe('Equipment')
    expect(taskBackLabel('/s/my-space/tasks/99', EQUIPMENT, 'Main engine')).toBe('Task')
    expect(taskBackLabel('/s/my-space/history/99', EQUIPMENT, 'Main engine')).toBe('History')
    expect(taskBackLabel('/settings', EQUIPMENT, 'Main engine')).toBe('Settings')
    expect(taskBackLabel('/no-such-page', EQUIPMENT, 'Main engine')).toBe('Back')
  })
})

describe('mayBeOverdue', () => {
  it('opens Give the missing dates first on an incomplete task in service', () => {
    expect(mayBeOverdue({ dueStatus: 'incomplete' }, false)).toBe(true)
  })

  it('does not on a task with a due status, nor on an out-of-service equipment', () => {
    expect(mayBeOverdue({ dueStatus: 'overdue' }, false)).toBe(false)
    expect(mayBeOverdue({ dueStatus: 'ok' }, false)).toBe(false)
    expect(mayBeOverdue({ dueStatus: 'incomplete' }, true)).toBe(false)
  })
})

describe('readsTotalHours', () => {
  it('reads total hours once the equipment has an hour-meter replacement, 0 included', () => {
    expect(readsTotalHours([])).toBe(false)
    expect(readsTotalHours([{}])).toBe(false)
    expect(readsTotalHours([{ meterStart: 0 }])).toBe(true)
    expect(readsTotalHours([{}, { meterStart: 1434 }])).toBe(true)
  })
})

describe('taskPageTiming', () => {
  const overdue = { dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -32, nextDueHours: 3000 } as const

  it('gives no timing on an out-of-service equipment, whose tasks are never due', () => {
    expect(taskPageTiming(overdue, true, true)).toBeNull()
  })

  it('gives the long timing text otherwise, in total hours when they are read so', () => {
    expect(taskPageTiming(overdue, false, false)?.long).toBe('32 h over. It was due at 3,000 h.')
    expect(taskPageTiming(overdue, true, false)?.long).toBe('32 h over. It was due at 3,000 h total.')
  })
})

describe('deleteTaskQuestion', () => {
  it('says what goes away and that it cannot be undone', () => {
    expect(deleteTaskQuestion(3)).toBe("Delete this task? Its 3 logged jobs and all photos go with it. This can't be undone.")
  })

  it('reads one logged job in the singular', () => {
    expect(deleteTaskQuestion(1)).toBe("Delete this task? Its 1 logged job and all photos go with it. This can't be undone.")
  })

  it('names only the photos when nothing was logged', () => {
    expect(deleteTaskQuestion(0)).toBe("Delete this task? All its photos go with it. This can't be undone.")
  })
})

describe('doneHeading', () => {
  it('counts the task\'s logged jobs', () => {
    expect(doneHeading(0)).toBe('Never logged')
    expect(doneHeading(1)).toBe('Done once')
    expect(doneHeading(3)).toBe('Done 3 times')
  })
})

describe('outOfServiceText', () => {
  it('says the equipment is out of service and the task no longer due', () => {
    expect(outOfServiceText('Main engine')).toBe('Main engine is out of service: this task is no longer due.')
  })
})

describe('the mark of a deleted task', () => {
  it('is read on the equipment page the delete moves to', () => {
    expect(wasTaskDeleted(taskDeletedHash)).toBe(true)
    expect(wasTaskDeleted('')).toBe(false)
    expect(wasTaskDeleted('#saved')).toBe(false)
  })
})

describe('descriptionParts', () => {
  it('keeps a plain description as one part', () => {
    expect(descriptionParts('Drain the oil warm.')).toEqual([{ text: 'Drain the oil warm.', href: null, start: 0 }])
    expect(descriptionParts('')).toEqual([])
  })

  it('makes a web address a link, and keeps the line breaks', () => {
    expect(descriptionParts('See https://example.com/manual\nthen drain.')).toEqual([
      { text: 'See ', href: null, start: 0 },
      { text: 'https://example.com/manual', href: 'https://example.com/manual', start: 4 },
      { text: '\nthen drain.', href: null, start: 30 },
    ])
  })

  it('links an http address too, and several addresses', () => {
    expect(descriptionParts('http://a.example and https://b.example')).toEqual([
      { text: 'http://a.example', href: 'http://a.example', start: 0 },
      { text: ' and ', href: null, start: 16 },
      { text: 'https://b.example', href: 'https://b.example', start: 21 },
    ])
  })

  it('leaves the trailing punctuation of the sentence out of the link', () => {
    expect(descriptionParts('See https://example.com/manual.')).toEqual([
      { text: 'See ', href: null, start: 0 },
      { text: 'https://example.com/manual', href: 'https://example.com/manual', start: 4 },
      { text: '.', href: null, start: 30 },
    ])
    expect(descriptionParts('(see https://example.com/a).')).toEqual([
      { text: '(see ', href: null, start: 0 },
      { text: 'https://example.com/a', href: 'https://example.com/a', start: 5 },
      { text: ').', href: null, start: 26 },
    ])
  })

  it('keeps a balanced closing bracket in the address', () => {
    expect(descriptionParts('See https://example.com/a_(b).')).toEqual([
      { text: 'See ', href: null, start: 0 },
      { text: 'https://example.com/a_(b)', href: 'https://example.com/a_(b)', start: 4 },
      { text: '.', href: null, start: 29 },
    ])
  })
})
