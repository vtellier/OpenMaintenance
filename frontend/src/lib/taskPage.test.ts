import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import {
  deleteTaskQuestion, descriptionParts, doneHeading, doneRowSubtitle, doneRowTitle, nextDateLabel, outOfServiceText, readsTotalHours,
  taskBackLabel, taskDeletedHash, taskLoadError, taskPageTiming, wasTaskDeleted,
} from '@/lib/taskPage'

// The rules of the task page (doc/gui/tasks.md, "Task page"). Pages only
// render them. Back's href is the common rule of navigation.md, tested with
// the other navigation rules in navigation.test.ts; the label this page
// gives it is tested here.

const EQUIPMENT = '/s/my-space/equipments/12'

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
    // The Search page, with or without its words in the address.
    expect(taskBackLabel('/s/my-space/search', EQUIPMENT, 'Main engine')).toBe('Search')
    expect(taskBackLabel('/s/my-space/search?q=oil', EQUIPMENT, 'Main engine')).toBe('Search')
  })

  it('names a page whose own name is not loaded by its kind, and an unknown path Back', () => {
    expect(taskBackLabel('/s/my-space/equipments/99', EQUIPMENT, 'Main engine')).toBe('Equipment')
    expect(taskBackLabel('/s/my-space/tasks/99', EQUIPMENT, 'Main engine')).toBe('Task')
    expect(taskBackLabel('/s/my-space/history/99', EQUIPMENT, 'Main engine')).toBe('History')
    expect(taskBackLabel('/settings', EQUIPMENT, 'Main engine')).toBe('Settings')
    expect(taskBackLabel('/no-such-page', EQUIPMENT, 'Main engine')).toBe('Back')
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
    expect(taskPageTiming(overdue, false, false)?.long).toBe('32\u00a0h over. It was due at 3,000\u00a0h.')
    expect(taskPageTiming(overdue, true, false)?.long).toBe('32\u00a0h over. It was due at 3,000\u00a0h total.')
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

describe('doneRowSubtitle', () => {
  it('is the comment when there is one (doc/gui/tasks.md, "Task page")', () => {
    expect(doneRowSubtitle({ comments: 'Oil changed', location: 'Marina' })).toBe('Oil changed')
  })

  it('is the place when there is no comment', () => {
    expect(doneRowSubtitle({ location: 'Marina' })).toBe('Marina')
    expect(doneRowSubtitle({ comments: '', location: 'Marina' })).toBe('Marina')
    expect(doneRowSubtitle({ comments: null, location: 'Marina' })).toBe('Marina')
  })

  it('is "No comment" when there is neither', () => {
    expect(doneRowSubtitle({})).toBe('No comment')
    expect(doneRowSubtitle({ comments: null, location: null })).toBe('No comment')
    expect(doneRowSubtitle({ comments: '', location: '' })).toBe('No comment')
  })
})

describe('taskLoadError', () => {
  it('says the load failed and to try again', () => {
    expect(taskLoadError()).toBe('Could not load the task. Try again.')
  })
})

describe('doneRowTitle', () => {
  const NOW = new Date(2026, 11, 24, 12)

  it('is the date alone when the job has no hour reading', () => {
    expect(doneRowTitle({ date: '2026-12-09', hoursAt: null }, NOW)).toBe('Dec 9')
    expect(doneRowTitle({ date: '2026-12-09' }, NOW)).toBe('Dec 9')
  })

  it('is the date and the reading as one text when the job has one', () => {
    expect(doneRowTitle({ date: '2026-12-09', hoursAt: 480 }, NOW)).toBe('Dec 9 at 480\u00a0h')
    expect(doneRowTitle({ date: '2026-12-09', hoursAt: 3000 }, NOW)).toBe('Dec 9 at 3,000\u00a0h')
  })
})

describe('nextDateLabel', () => {
  it('reads Expires on for an expiry task and Next by date otherwise', () => {
    expect(nextDateLabel('expiry')).toBe('Expires on')
    expect(nextDateLabel('interval')).toBe('Next by date')
    expect(nextDateLabel(undefined)).toBe('Next by date')
  })
})

describe('the task page texts resolve when called, so a language change changes them', () => {
  const FR = {
    'Could not load the task. Try again.': 'Impossible de charger la tâche. Réessayez.',
    'Home': 'Accueil',
    "Can't do yet": 'Pas encore faisable',
    'Task': 'Tâche',
    'No comment': 'Sans commentaire',
    '{name} is out of service: this task is no longer due.': '{name} est hors service : cette tâche n’est plus due.',
    '{date} at {hours}': '{date} à {hours}',
    'Expires on': 'Expire le',
    'Next by date': 'Prochaine par date',
    '{count, plural, =0 {Never logged} one {Done once} other {Done {amount} times}}':
      '{count, plural, =0 {Jamais fait} one {Fait une fois} other {Fait {amount} fois}}',
    "{count, plural, =0 {Delete this task? All its photos go with it. This can't be undone.} one {Delete this task? Its {amount} logged job and all photos go with it. This can't be undone.} other {Delete this task? Its {amount} logged jobs and all photos go with it. This can't be undone.}}":
      '{count, plural, =0 {Supprimer cette tâche ? Toutes ses photos partent avec elle. C’est irréversible.} one {Supprimer cette tâche ? Son job enregistré et toutes les photos partent avec elle. C’est irréversible.} other {Supprimer cette tâche ? Ses {amount} jobs enregistrés et toutes les photos partent avec elle. C’est irréversible.}}',
  }

  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: FR })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('resolves the load error in the language in use', () => {
    expect(taskLoadError()).toBe('Impossible de charger la tâche. Réessayez.')
  })

  it('resolves the names Back gives in the language in use', () => {
    expect(taskBackLabel('/s/my-space/', EQUIPMENT, 'Main engine')).toBe('Accueil')
    expect(taskBackLabel('/s/my-space/set-aside', EQUIPMENT, 'Main engine')).toBe('Pas encore faisable')
    expect(taskBackLabel('/s/my-space/tasks/99', EQUIPMENT, 'Main engine')).toBe('Tâche')
  })

  it('resolves the done heading with its plural forms', () => {
    expect(doneHeading(0)).toBe('Jamais fait')
    expect(doneHeading(1)).toBe('Fait une fois')
    expect(doneHeading(3)).toBe('Fait 3 fois')
  })

  it('resolves the delete question as one message with its plural forms', () => {
    expect(deleteTaskQuestion(0)).toBe('Supprimer cette tâche ? Toutes ses photos partent avec elle. C’est irréversible.')
    expect(deleteTaskQuestion(1)).toBe('Supprimer cette tâche ? Son job enregistré et toutes les photos partent avec elle. C’est irréversible.')
    expect(deleteTaskQuestion(2)).toBe('Supprimer cette tâche ? Ses 2 jobs enregistrés et toutes les photos partent avec elle. C’est irréversible.')
  })

  it('resolves the other texts in the language in use', () => {
    expect(doneRowSubtitle({})).toBe('Sans commentaire')
    expect(outOfServiceText('Main engine')).toBe('Main engine est hors service : cette tâche n’est plus due.')
    expect(doneRowTitle({ date: '2026-12-09', hoursAt: 480 }, new Date(2026, 11, 24, 12))).toBe('9 déc. à 480\u00a0h')
    expect(doneRowTitle({ date: '2026-12-09', hoursAt: null }, new Date(2026, 11, 24, 12))).toBe('9 déc.')
    expect(nextDateLabel('expiry')).toBe('Expire le')
    expect(nextDateLabel('interval')).toBe('Prochaine par date')
  })
})
