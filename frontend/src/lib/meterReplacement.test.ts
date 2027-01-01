import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { canSave, formTitle, hoursWarning, prefill, questionAfterSave, showsHours, toRequest } from '@/lib/interventionForm'
import { counterHint, replacedEquipmentIds, replacementsOf } from '@/lib/meterReplacement'
import { readingDoubt, stillAsked } from '@/lib/readingDoubt'
import { buildTasksMarkdown } from '@/lib/taskExport'

// Issue #118: an hour-meter replacement is an exceptional intervention with a
// meterStart (doc/data-model.md, "Hour-meter replacement"). The example is the
// document's: replaced on 2014-05-27 at 1434 h, the new counter from 0 h.

const engine = { id: 1, name: 'Main Engine', tracksHours: true, hours: 1491 }
const other = { id: 2, name: 'Generator', tracksHours: true, hours: 80 }
const oil = { id: 10, equipmentId: 1, kind: 'interval' as const }
const oldOil = { id: 100, taskId: 10, equipmentId: 1, date: '2013-06-10', hoursAt: 1380 }
const replaced = { id: 101, equipmentId: 1, exceptionalLabel: 'Hour-meter replaced', date: '2014-05-27', hoursAt: 1434, meterStart: 0 }
const newOil = { id: 102, taskId: 10, equipmentId: 1, date: '2014-05-27', hoursAt: 2 }
const latestOil = { id: 103, taskId: 10, equipmentId: 1, date: '2026-05-01', hoursAt: 1491 }
const ctx = { equipments: [engine, other], tasks: [oil], interventions: [latestOil, replaced, oldOil, newOil] }

describe('the replacements of an equipment', () => {
  it('are its interventions with a meter start, 0 included, by date', () => {
    const second = { ...replaced, id: 104, date: '2010-01-01', meterStart: 5 }
    expect(replacementsOf([replaced, newOil, second], 1)).toEqual([second, replaced])
    expect(replacementsOf([replaced], 2)).toEqual([])
    expect(replacedEquipmentIds([replaced, newOil])).toEqual(new Set([1]))
  })
})

describe('the counter hint', () => {
  it('names the replacement that ends the counter period of the date', () => {
    expect(counterHint(ctx.interventions, 1, '2014-05-26')).toBe('Reading of the hour meter in use on that date, replaced on May 27, 2014 at 1,434\u00A0h.')
  })

  it('is not there from the day of the last replacement, on another equipment, or with no date', () => {
    expect(counterHint(ctx.interventions, 1, '2014-05-27')).toBeNull()
    expect(counterHint(ctx.interventions, 2, '2013-01-01')).toBeNull()
    expect(counterHint(ctx.interventions, 1, '')).toBeNull()
  })
})

describe('the form in replacement mode', () => {
  const opened = prefill({ replacement: { equipmentId: 1 } }, ctx)

  it('opens with the current reading, 0 h and the label', () => {
    expect(opened).toMatchObject({ editId: null, equipmentId: 1, taskId: null, isExceptional: true, exceptionalLabel: 'Hour meter replaced', hours: 1491, replacement: { meterStart: 0 } })
    expect(formTitle(opened)).toBe('Hour meter replaced')
    expect(prefill({ replacement: { equipmentId: 3 } }, { ...ctx, equipments: [{ id: 3, tracksHours: true }] }).hours).toBeNull()
  })

  it('opens an existing one with its own values', () => {
    const edited = prefill({ edit: { ...replaced, meterStart: 7 } }, ctx)
    expect(edited).toMatchObject({ editId: 101, hours: 1434, replacement: { meterStart: 7 } })
    expect(formTitle(edited)).toBe('Edit the hour meter replacement')
    expect(prefill({ edit: newOil }, ctx).replacement).toBeUndefined()
  })

  it('needs the date, the label and both readings, 0 or more', () => {
    const ok = { ...opened, date: '2014-05-27' }
    expect(canSave(ok, ctx)).toBe(true)
    expect(canSave({ ...ok, date: '' }, ctx)).toBe(false)
    expect(canSave({ ...ok, exceptionalLabel: ' ' }, ctx)).toBe(false)
    expect(canSave({ ...ok, hours: null }, ctx)).toBe(false)
    expect(canSave({ ...ok, replacement: { meterStart: null } }, ctx)).toBe(false)
    expect(canSave({ ...ok, replacement: { meterStart: -1 } }, ctx)).toBe(false)
  })

  it('sends both readings, also once the equipment no longer tracks hours', () => {
    const untracked = { ...ctx, equipments: [{ ...engine, tracksHours: false }] }
    const edited = prefill({ edit: replaced }, untracked)
    expect(showsHours(edited, untracked)).toBe(true)
    expect(toRequest(edited, untracked).interventionInput).toMatchObject({ equipmentId: 1, hoursAt: 1434, meterStart: 0 })
    expect(toRequest(prefill({ edit: newOil }, ctx), ctx).interventionInput.meterStart).toBeUndefined()
  })

  it('never warns that the reading is lower than the current one', () => {
    expect(hoursWarning({ ...opened, hours: 5 }, ctx)).toBeNull()
    expect(hoursWarning({ equipmentId: 1, hours: 5, date: '2013-01-01' }, ctx)).toBeNull()
    expect(hoursWarning({ equipmentId: 1, hours: 5, date: '2015-01-01' }, ctx)).toContain('1,491\u00a0h')
  })
})

describe('which counter is the reading on', () => {
  const question = { equipmentId: 1, equipmentName: 'Main Engine', reading: 1491, meterStart: 0, date: '2014-05-27' }

  it('is asked after the latest replacement is saved, logged or edited', () => {
    const logged = { ...prefill({ replacement: { equipmentId: 1 } }, ctx), date: '2014-05-27' }
    expect(questionAfterSave({ replacement: { equipmentId: 1 } }, logged, { ...ctx, interventions: [oldOil] })).toEqual(question)
    expect(questionAfterSave({ edit: replaced }, prefill({ edit: replaced }, ctx), ctx)).toEqual(question)
  })

  it('is not asked for a replacement that is not the latest', () => {
    const form = { ...prefill({ replacement: { equipmentId: 1 } }, ctx), date: '2010-01-01' }
    expect(questionAfterSave({ replacement: { equipmentId: 1 } }, form, ctx)).toBeNull()
  })

  it('stands only while the fresh reading is not the new first reading', () => {
    expect(stillAsked(question, [{ ...engine, hours: 1500 }])).toEqual({ ...question, reading: 1500 })
    expect(stillAsked(question, [{ ...engine, hours: undefined }])).toEqual({ ...question, reading: null })
    expect(stillAsked(question, [{ ...engine, hours: 0 }])).toBeNull()
    expect(stillAsked(question, [{ ...engine, tracksHours: false }])).toBeNull()
  })
})

describe('the reading in doubt with replacements', () => {
  it('ignores a reading of an earlier counter, and a replacement\'s own', () => {
    const at1434 = { ...ctx, equipments: [{ ...engine, hours: 1434 }], interventions: [{ ...oldOil, hoursAt: 1434 }, replaced] }
    expect(readingDoubt({ deleted: at1434.interventions[0] }, at1434)).toBeNull()
  })

  it('suggests the highest reading left on the counter in use now, else its first', () => {
    expect(readingDoubt({ deleted: latestOil }, ctx)?.suggested).toBe(2)
    const alone = { ...ctx, interventions: [oldOil, { ...replaced, meterStart: 3 }, latestOil] }
    expect(readingDoubt({ deleted: latestOil }, alone)?.suggested).toBe(3)
  })

  it('is not backed by the same reading on an earlier counter', () => {
    const same = { ...ctx, equipments: [{ ...engine, hours: 1380 }], interventions: [oldOil, replaced, { ...latestOil, hoursAt: 1380 }] }
    expect(readingDoubt({ deleted: same.interventions[2] }, same)).not.toBeNull()
  })

  it('counts a move before the latest replacement as no longer recording it', () => {
    const to = { equipmentId: 1, hoursAt: 1491 }
    expect(readingDoubt({ edited: latestOil, to: { ...to, date: '2013-12-01' } }, ctx)?.suggested).toBe(2)
    expect(readingDoubt({ edited: latestOil, to: { ...to, date: '2020-01-01' } }, ctx)).toBeNull()
  })

  it('is asked once the latest replacement is deleted, or moved before another one', () => {
    const doubt = { equipmentId: 1, equipmentName: 'Main Engine', reading: 1491, suggested: 1434, replacement: true }
    expect(readingDoubt({ deleted: replaced }, ctx)).toEqual(doubt)
    const first = { ...replaced, id: 90, date: '2010-01-01', hoursAt: 900 }
    const two = { ...ctx, interventions: [...ctx.interventions, first] }
    expect(readingDoubt({ deleted: first }, two)).toBeNull()
    const moved = { ...prefill({ edit: replaced }, two), date: '2009-01-01' }
    expect(questionAfterSave({ edit: replaced }, moved, two)).toEqual(doubt)
  })
})

describe('the task export', () => {
  it('labels the next due hours of the export as a total', () => {
    const tasks = [{ id: 10, name: 'Oil', nextDueHours: 3000 }]
    const markdown = (interventions: typeof ctx.interventions) => buildTasksMarkdown({ equipment: engine, tasks, interventions, exportedOn: '2026-12-23' })
    expect(markdown(ctx.interventions)).toContain('| 3,000\u00a0h total |')
    expect(markdown([newOil])).toContain('| 3,000\u00a0h |')
  })
})

describe('the counter hint resolves when called, so a language change changes it', () => {
  const FR = {
    'Reading of the hour meter in use on that date, replaced on {date} at {hours}.':
      'Lecture du compteur horaire en usage à cette date, remplacé le {date} à {hours}.',
  }

  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: FR })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('resolves the hint with its values inside', () => {
    expect(counterHint(ctx.interventions, 1, '2014-05-26'))
      .toBe('Lecture du compteur horaire en usage à cette date, remplacé le 27 mai 2014 à 1\u202f434\u00a0h.')
  })
})
