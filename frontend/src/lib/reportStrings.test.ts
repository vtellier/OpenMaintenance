import { describe, expect, it } from 'vitest'
import { REPORT_LANGS, reportKeys, reportText } from '@/lib/reportStrings'

// The report's own strings (doc/gui/report.md, "Language and formats").

describe('report strings', () => {
  it('lists the four report languages', () => {
    expect(REPORT_LANGS).toEqual(['en', 'fr', 'es', 'de'])
  })

  it.each(REPORT_LANGS)('has every key, none empty, in %s', lang => {
    expect(reportKeys.length).toBeGreaterThan(0)
    for (const key of reportKeys) {
      expect(reportText(lang, key, { date: 'D', hours: 'H', n: 'N' }).trim(), `${lang}.${key}`).not.toBe('')
    }
  })

  it('fills the placeholders', () => {
    expect(reportText('en', 'asOf', { date: 'May 26, 2025' })).toBe('As of May 26, 2025')
    expect(reportText('fr', 'asOf', { date: '26 mai 2025' })).toBe('État au 26 mai 2025')
    expect(reportText('de', 'asOf', { date: '26. Mai 2025' })).toBe('Stand: 26. Mai 2025')
    expect(reportText('es', 'hourMeter', { hours: '2 h' })).toBe('Horómetro 2 h')
  })

  it('keeps a value and its unit together with a no-break space', () => {
    expect(reportText('en', 'daysLate', { n: '187' })).toBe('187 d')
    expect(reportText('fr', 'daysLate', { n: '187' })).toBe('187 j')
    expect(reportText('de', 'dueInDays', { n: '12' })).toBe('in 12 T')
    expect(reportText('en', 'dueInHours', { n: '8' })).toBe('in 8 h')
  })

  it('puts a no-break space before the colon in French', () => {
    expect(reportText('fr', 'noteOverdue')).toBe('Retard : jours (ou heures) écoulés depuis l\'échéance de la tâche.')
    expect(reportText('fr', 'noteUnknown')).toMatch(/^Date inconnue : /)
    expect(reportText('en', 'noteHours')).toBe('Hour-meter: reading at the task\'s last intervention.')
  })

  it('translates the headings and the never-logged cell', () => {
    expect(reportText('fr', 'workToDo')).toBe('Travaux à effectuer')
    expect(reportText('fr', 'dateUnknown')).toBe('Date inconnue')
    expect(reportText('es', 'noTaskSelected')).toBe('Ninguna tarea seleccionada.')
    expect(reportText('de', 'colDoneBy')).toBe('Ausgeführt von')
  })
})
