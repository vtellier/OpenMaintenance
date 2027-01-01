import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import type { CalendarDate } from '@/lib/calendar-date'
import type { EquipmentRow, InterventionRow, TaskRow } from '@/lib/rows'
import {
  canSaveDetails, commonCommentLabel, expiryTasksOf, hourMeterEquipments, initialDetailsValues,
  jobKey, lowerReadingWarning, pastReadingHint, saveLabel, showsOwnComments, showsSharedNote,
  step2Jobs,
} from '@/lib/logWorkStep2'

// The rules of Log work's step 2, details (doc/gui/interventions.md, "Step 2:
// details"): the jobs and their equipments, the date, one hour-meter field per
// equipment with its warnings, the expiry dates, the comments, and when the
// Save button can be pressed. Pages only render them.

function task(fields: Partial<TaskRow> & { id: number, name: string }): TaskRow {
  return { equipmentId: 10, kind: 'interval', ...fields } as TaskRow
}

function equipment(fields: Partial<EquipmentRow> & { id: number, name: string }): EquipmentRow {
  return { tracksHours: false, hours: null, ...fields } as EquipmentRow
}

function replacement(fields: Partial<InterventionRow> & { equipmentId: number, date: CalendarDate }): InterventionRow {
  return { meterStart: 0, hoursAt: 1434, ...fields } as InterventionRow
}

const engine = equipment({ id: 10, name: 'Main Engine', tracksHours: true, hours: 512 })
const winch = equipment({ id: 11, name: 'Port Winch' })
const tender = equipment({ id: 12, name: 'Tender', tracksHours: true, hours: null })

const NOW: CalendarDate = '2026-06-24'

describe('step2Jobs: the jobs of step 2', () => {
  const tasks = [task({ id: 1, name: 'Oil change' }), task({ id: 2, name: 'Grease' })]

  it('lists the ticked tasks in the order they were ticked', () => {
    const jobs = step2Jobs(new Set([2, 1]), tasks, '', null)
    expect(jobs.map(job => jobKey(job))).toEqual(['task-2', 'task-1'])
  })

  it('appends the one-off repair last, when its text is not blank', () => {
    const jobs = step2Jobs(new Set([1]), tasks, 'Fixed the bilge pump', 11)
    expect(jobs.map(job => jobKey(job))).toEqual(['task-1', 'one-off'])
    const oneOff = jobs[1]
    expect(oneOff).toEqual({ kind: 'one-off', label: 'Fixed the bilge pump', equipmentId: 11 })
  })

  it('leaves out a ticked id the space no longer has, and a blank one-off text', () => {
    expect(step2Jobs(new Set([1, 99]), tasks, '   ', null).map(job => jobKey(job))).toEqual(['task-1'])
    expect(step2Jobs(new Set(), tasks, '', null)).toEqual([])
  })
})

describe('jobKey: the key that holds a job\'s own comment', () => {
  it('is the task\'s id for a task, and the one-off repair\'s own key', () => {
    expect(jobKey({ kind: 'task', task: task({ id: 7, name: 'Oil change' }) })).toBe('task-7')
    expect(jobKey({ kind: 'one-off', label: 'Fixed it', equipmentId: 10 })).toBe('one-off')
  })
})

describe('hourMeterEquipments: one hour-meter field per equipment among the jobs', () => {
  it('keeps the equipments that track hours, once each, in the order the jobs name them', () => {
    const jobs = step2Jobs(new Set([1, 2, 3]), [
      task({ id: 1, equipmentId: 11, name: 'Grease' }),
      task({ id: 2, equipmentId: 10, name: 'Oil change' }),
      task({ id: 3, equipmentId: 10, name: 'Impeller' }),
    ], 'Fixed the bilge pump', 12)
    expect(hourMeterEquipments(jobs, [engine, winch, tender]).map(e => e.id)).toEqual([10, 12])
  })

  it('leaves out the equipments that do not track hours', () => {
    const jobs = step2Jobs(new Set([1]), [task({ id: 1, equipmentId: 11, name: 'Grease' })], '', null)
    expect(hourMeterEquipments(jobs, [engine, winch])).toEqual([])
  })
})

describe('expiryTasksOf: the expiry tasks among the jobs', () => {
  it('keeps only the expiry tasks, the one-off repair never being one', () => {
    const jobs = step2Jobs(new Set([1, 2]), [
      task({ id: 1, name: 'Oil change', kind: 'interval' }),
      task({ id: 2, name: 'Flares', kind: 'expiry' }),
    ], 'Fixed the bilge pump', 10)
    expect(expiryTasksOf(jobs).map(t => t.id)).toEqual([2])
  })
})

describe('lowerReadingWarning: a reading below the current one', () => {
  const date: CalendarDate = '2026-06-24'

  it('warns that the equipment keeps its reading, and stays accepted', () => {
    expect(lowerReadingWarning(500, 512, date, 10, [])).toBe('Lower than the current 512\u00a0h. The equipment keeps its reading.')
  })

  it('is null when the reading is not below, or there is nothing to compare with', () => {
    expect(lowerReadingWarning(512, 512, date, 10, [])).toBeNull()
    expect(lowerReadingWarning(600, 512, date, 10, [])).toBeNull()
    expect(lowerReadingWarning(null, 512, date, 10, [])).toBeNull()
    expect(lowerReadingWarning(500, null, date, 10, [])).toBeNull()
  })

  it('is null for a date in an earlier counter period: a replaced counter is not compared with today\'s reading', () => {
    const interventions = [replacement({ equipmentId: 10, date: '2026-06-01' })]
    expect(lowerReadingWarning(500, 512, '2026-05-01', 10, interventions)).toBeNull()
    // A date in the current counter period still warns.
    expect(lowerReadingWarning(500, 512, '2026-06-24', 10, interventions)).toBe('Lower than the current 512\u00a0h. The equipment keeps its reading.')
    // The day of the replacement is on the new counter.
    expect(lowerReadingWarning(500, 512, '2026-06-01', 10, interventions)).toBe('Lower than the current 512\u00a0h. The equipment keeps its reading.')
  })
})

describe('pastReadingHint: the date moved to the past, the prefilled reading untouched', () => {
  it('asks to check what the counter showed that day', () => {
    expect(pastReadingHint('2026-06-20', false, 512, NOW)).toBe('This is today\'s reading. What did it show that day?')
  })

  it('is null when the date is today, the field was touched, or there is no reading to prefill', () => {
    expect(pastReadingHint(NOW, false, 512, NOW)).toBeNull()
    expect(pastReadingHint('2026-06-25', false, 512, NOW)).toBeNull()
    expect(pastReadingHint('2026-06-20', true, 512, NOW)).toBeNull()
    expect(pastReadingHint('2026-06-20', false, null, NOW)).toBeNull()
    expect(pastReadingHint('', false, 512, NOW)).toBeNull()
  })
})

describe('canSaveDetails: the Save button\'s disabled rule', () => {
  const expiry = task({ id: 2, name: 'Flares', kind: 'expiry' })

  it('needs the date, filled and not after today', () => {
    expect(canSaveDetails({ date: '', expiryDates: {} }, [], NOW)).toBe(false)
    expect(canSaveDetails({ date: '2026-06-25', expiryDates: {} }, [], NOW)).toBe(false)
    expect(canSaveDetails({ date: NOW, expiryDates: {} }, [], NOW)).toBe(true)
    expect(canSaveDetails({ date: '2026-06-20', expiryDates: {} }, [], NOW)).toBe(true)
  })

  it('needs the new expiry date of every expiry task among the jobs, any date past included', () => {
    expect(canSaveDetails({ date: NOW, expiryDates: {} }, [expiry], NOW)).toBe(false)
    expect(canSaveDetails({ date: NOW, expiryDates: { 2: '' } }, [expiry], NOW)).toBe(false)
    expect(canSaveDetails({ date: NOW, expiryDates: { 2: '2020-01-01' } }, [expiry], NOW)).toBe(true)
  })
})

describe('the texts of step 2', () => {
  it('names the count of jobs on the Save button', () => {
    expect(saveLabel(1)).toBe('Save 1 job')
    expect(saveLabel(3)).toBe('Save 3 jobs')
  })

  it('labels the common comment for all jobs with more than one job', () => {
    expect(commonCommentLabel(1)).toBe('Comment')
    expect(commonCommentLabel(2)).toBe('Comment for all jobs')
  })

  it('offers each job its own comment, and the note about what every job gets, with more than one job', () => {
    expect(showsOwnComments(1)).toBe(false)
    expect(showsOwnComments(2)).toBe(true)
    expect(showsSharedNote(1)).toBe(false)
    expect(showsSharedNote(2)).toBe(true)
  })
})

describe('initialDetailsValues: everything prefilled', () => {
  it('starts at today\'s date, with no reading, expiry date or comment entered', () => {
    expect(initialDetailsValues(NOW)).toEqual({
      date: NOW,
      hours: {},
      expiryDates: {},
      jobComments: {},
      openComments: {},
      comment: '',
      place: '',
      doneBy: '',
    })
  })
})

describe('the step 2 texts resolve when called, so a language change changes them', () => {
  const FR = {
    '{count, plural, one {Save {amount} job} other {Save {amount} jobs}}':
      '{count, plural, one {Enregistrer {amount} job} other {Enregistrer {amount} jobs}}',
    'Comment': 'Commentaire',
    'Comment for all jobs': 'Commentaire pour tous les jobs',
    'Lower than the current {hours}. The equipment keeps its reading.':
      'Inférieur à la lecture actuelle {hours}. L’équipement garde sa lecture.',
    "This is today's reading. What did it show that day?": 'C’est la lecture d’aujourd’hui. Que affichait-il ce jour-là?',
  }

  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: FR })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('resolves the Save button text with its plural forms', () => {
    expect(saveLabel(1)).toBe('Enregistrer 1 job')
    expect(saveLabel(3)).toBe('Enregistrer 3 jobs')
  })

  it('resolves the common comment label in the language in use', () => {
    expect(commonCommentLabel(1)).toBe('Commentaire')
    expect(commonCommentLabel(2)).toBe('Commentaire pour tous les jobs')
  })

  it('resolves the lower-reading warning with its value inside', () => {
    expect(lowerReadingWarning(500, 512, NOW, 10, []))
      .toBe('Inférieur à la lecture actuelle 512\u00a0h. L’équipement garde sa lecture.')
  })

  it('resolves the past-reading hint in the language in use', () => {
    expect(pastReadingHint('2026-06-20', false, 512, NOW)).toBe('C’est la lecture d’aujourd’hui. Que affichait-il ce jour-là?')
  })
})
