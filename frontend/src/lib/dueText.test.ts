import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import type { Messages } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { messages as es } from '@/locales/es/messages'
import { comingUpTimeline } from '@/lib/comingUp'
import { dueLine } from '@/lib/dashboard'
import { dueTimingText } from '@/lib/dueTiming'
import { formatHours } from '@/lib/format'
import { formatCalendarDate } from '@/lib/locale'
import { overdueCountText, seeMoreText } from '@/lib/doNext'
import { cardDueSoonText, cardStatusLine, groupHeaderLine } from '@/lib/equipmentCard'
import type { CardTask } from '@/lib/equipmentCard'
import { moreWithinText, overdueByHoursText, reminderLineText } from '@/lib/hourMeterRows'
import type { HourMeterRow } from '@/lib/hourMeterRows'
import { readMetersMessage } from '@/lib/hourMeters'
import { nextDateText } from '@/lib/logWorkResult'
import { mayBeOverdueTitle } from '@/lib/mayBeOverdue'
import type { TaskRow } from '@/lib/rows'
import { buildTasksMarkdown } from '@/lib/taskExport'
import { dueIndicator } from '@/lib/taskRow'
import { atHours, timingText } from '@/lib/timingText'
import type { TimingInput } from '@/lib/timingText'

const NOW = new Date(2026, 11, 24, 12)
const DATE = '2026-12-09'
const COUNTS = [1, 2, 1000000]
const h = formatHours

type Forms = [string, string, string]

interface Language {
  locale: string
  messages: Messages
  date: string
  daysLate: Forms
  daysLateLong: Forms
  expired: Forms
  expiredLong: Forms
  over: (amount: string) => string
  overLong: (amount: string) => string
  overLongTotal: (amount: string) => string
  dueToday: [string, string]
  expiresToday: [string, string]
  dueNow: [string, string, string, string]
  mayBeOverdue: string
  lacks: Record<'expiry_date' | 'date_baseline' | 'hours_reading', [string, string]>
  noDate: [string, string]
  total: string
}

const LANGUAGES: Language[] = [
  {
    locale: 'en-US',
    messages: en,
    date: 'Dec 9',
    daysLate: ['1 day late', '2 days late', '1,000,000 days late'],
    daysLateLong: [
      '1 day late. It was due on Dec 9.', '2 days late. It was due on Dec 9.', '1,000,000 days late. It was due on Dec 9.',
    ],
    expired: ['Expired 1 day ago', 'Expired 2 days ago', 'Expired 1,000,000 days ago'],
    expiredLong: ['Expired 1 day ago, on Dec 9.', 'Expired 2 days ago, on Dec 9.', 'Expired 1,000,000 days ago, on Dec 9.'],
    over: amount => `${amount} over`,
    overLong: amount => `${amount} over. It was due at ${h(480)}.`,
    overLongTotal: amount => `${amount} over. It was due at ${h(480)} total.`,
    dueToday: ['Due today', 'Due today.'],
    expiresToday: ['Expires today', 'Expires today.'],
    dueNow: ['Due now', 'Due now.', `Due now, at ${h(480)}.`, `Due now, at ${h(480)} total.`],
    mayBeOverdue: 'May be overdue',
    lacks: {
      expiry_date: ['no expiry date', "It may have expired: the app doesn't know its expiry date."],
      date_baseline: ['never done, no in-service date', "It may be overdue: the app doesn't know when it was last done."],
      hours_reading: ['no hour meter reading', "It may be overdue: the app doesn't know the hour meter's reading."],
    },
    noDate: ['No date yet', "No date yet: log it once with the hour meter's reading."],
    total: `${h(480)} total`,
  },
  {
    locale: 'fr-FR',
    messages: fr,
    date: '9 déc.',
    daysLate: ['1 jour en retard', '2 jours en retard', '1\u202f000\u202f000 de jours en retard'],
    daysLateLong: [
      '1 jour en retard (échéance le 9 déc.).', '2 jours en retard (échéance le 9 déc.).',
      '1\u202f000\u202f000 de jours en retard (échéance le 9 déc.).',
    ],
    expired: ['Expiré il y a 1 jour', 'Expiré il y a 2 jours', 'Expiré il y a 1\u202f000\u202f000 de jours'],
    expiredLong: [
      'Expiré il y a 1 jour (le 9 déc.).', 'Expiré il y a 2 jours (le 9 déc.).',
      'Expiré il y a 1\u202f000\u202f000 de jours (le 9 déc.).',
    ],
    over: amount => `${amount} en retard`,
    overLong: amount => `${amount} en retard. Échéance à ${h(480)}.`,
    overLongTotal: amount => `${amount} en retard. Échéance à ${h(480)} au total.`,
    dueToday: ["À faire aujourd'hui", "À faire aujourd'hui."],
    expiresToday: ["Expire aujourd'hui", "Expire aujourd'hui."],
    dueNow: ['À faire maintenant', 'À faire maintenant.', `À faire maintenant, à ${h(480)}.`, `À faire maintenant, à ${h(480)} au total.`],
    mayBeOverdue: 'Peut être en retard',
    lacks: {
      expiry_date: ["pas de date d'expiration", "Elle peut avoir expiré\u00a0: l'application ne connaît pas sa date d'expiration."],
      date_baseline: [
        "jamais faite, pas de date de mise en service",
        "Elle peut être en retard\u00a0: l'application ne sait pas quand elle a été faite la dernière fois.",
      ],
      hours_reading: [
        "pas de relevé du compteur d'heures",
        "Elle peut être en retard\u00a0: l'application ne connaît pas le relevé du compteur d'heures.",
      ],
    },
    noDate: ["Aucune date pour l'instant", "Aucune date pour l'instant\u00a0: enregistrez-la une fois avec le relevé du compteur d'heures."],
    total: `${h(480)} au total`,
  },
  {
    locale: 'es-ES',
    messages: es,
    date: '9 dic',
    daysLate: ['1 día de retraso', '2 días de retraso', '1.000.000 de días de retraso'],
    daysLateLong: [
      '1 día de retraso. Vencía el 9 dic.', '2 días de retraso. Vencía el 9 dic.', '1.000.000 de días de retraso. Vencía el 9 dic.',
    ],
    expired: ['Caducó hace 1 día', 'Caducó hace 2 días', 'Caducó hace 1.000.000 de días'],
    expiredLong: ['Caducó hace 1 día, el 9 dic.', 'Caducó hace 2 días, el 9 dic.', 'Caducó hace 1.000.000 de días, el 9 dic.'],
    over: amount => `${amount} de retraso`,
    overLong: amount => `${amount} de retraso. Vencía a ${h(480)}.`,
    overLongTotal: amount => `${amount} de retraso. Vencía a ${h(480)} en total.`,
    dueToday: ['Hoy', 'Vence hoy.'],
    expiresToday: ['Caduca hoy', 'Caduca hoy.'],
    dueNow: ['Ahora', 'Vence ahora.', `Vence ahora, a ${h(480)}.`, `Vence ahora, a ${h(480)} en total.`],
    mayBeOverdue: 'Puede estar en retraso',
    lacks: {
      expiry_date: ['sin fecha de caducidad', 'Puede haber caducado: la aplicación no conoce su fecha de caducidad.'],
      date_baseline: [
        'nunca hecho, sin fecha de entrada en servicio',
        'Puede estar en retraso: la aplicación no sabe cuándo se hizo por última vez.',
      ],
      hours_reading: [
        'sin lectura del horómetro',
        'Puede estar en retraso: la aplicación no conoce la lectura del horómetro.',
      ],
    },
    noDate: ['Todavía no hay fecha', 'Todavía no hay fecha: regístrala una vez con la lectura del horómetro.'],
    total: `${h(480)} en total`,
  },
]

afterAll(() => {
  i18n.loadAndActivate({ locale: 'en-US', messages: en })
})

describe.each(LANGUAGES)('due texts in $locale', language => {
  beforeAll(() => {
    i18n.loadAndActivate({ locale: language.locale, messages: language.messages })
  })

  const overdue = (task: TimingInput, totalHours = false) =>
    timingText({ dueStatus: 'overdue', nextDueDate: DATE, ...task }, { now: NOW, totalHours })

  it('says how many days late a task is, with its plural forms', () => {
    expect(COUNTS.map(n => dueTimingText({ dueTrigger: 'months', dueInDays: -n }))).toEqual(language.daysLate)
    expect(COUNTS.map(n => overdue({ dueTrigger: 'months', dueInDays: -n }))).toEqual(
      COUNTS.map((_, i) => ({ color: 'late', short: language.daysLate[i], long: language.daysLateLong[i] })),
    )
  })

  it('says how many days ago a task expired, with its plural forms', () => {
    expect(COUNTS.map(n => dueTimingText({ dueTrigger: 'expiry', dueInDays: -n }))).toEqual(language.expired)
    expect(COUNTS.map(n => overdue({ dueTrigger: 'expiry', dueInDays: -n }))).toEqual(
      COUNTS.map((_, i) => ({ color: 'late', short: language.expired[i], long: language.expiredLong[i] })),
    )
  })

  it('says how many hours over a task is', () => {
    expect(COUNTS.map(n => dueTimingText({ dueTrigger: 'hours', dueInHours: -n }))).toEqual(COUNTS.map(n => language.over(h(n))))
    const task = { dueTrigger: 'hours', nextDueHours: 480 } as const
    expect(COUNTS.map(n => overdue({ ...task, dueInHours: -n })?.long)).toEqual(COUNTS.map(n => language.overLong(h(n))))
    expect(overdue({ ...task, dueInHours: -2 }, true)?.long).toBe(language.overLongTotal(h(2)))
    expect(overdue({ dueTrigger: 'hours', dueInHours: -2 })).toEqual({ color: 'late', short: language.over(h(2)), long: language.over(h(2)) })
  })

  it('says that a task is due today or now', () => {
    expect([dueTimingText({ dueTrigger: 'months', dueInDays: 0 }), overdue({ dueTrigger: 'months', dueInDays: 0 })?.long])
      .toEqual(language.dueToday)
    expect([dueTimingText({ dueTrigger: 'expiry', dueInDays: 0 }), overdue({ dueTrigger: 'expiry', dueInDays: 0 })?.long])
      .toEqual(language.expiresToday)
    const task = { dueTrigger: 'hours', dueInHours: 0 } as const
    expect([
      dueTimingText(task),
      overdue(task)?.long,
      overdue({ ...task, nextDueHours: 480 })?.long,
      overdue({ ...task, nextDueHours: 480 }, true)?.long,
    ]).toEqual(language.dueNow)
  })

  it('names what an incomplete task lacks', () => {
    for (const code of ['expiry_date', 'date_baseline', 'hours_reading'] as const) {
      const task = { dueStatus: 'incomplete', missing: [code] } as const satisfies TimingInput
      const [short, long] = language.lacks[code]
      expect(dueTimingText({ ...task, missing: [code] })).toBe(short)
      expect(timingText({ ...task, missing: [code] })).toEqual({ color: 'warning', short: language.mayBeOverdue, long })
    }
  })

  it('says when a task has no date yet, and what the hours count', () => {
    const [short, long] = language.noDate
    expect(timingText({ dueStatus: 'ok' })).toEqual({ color: 'muted', short, long })
    expect(atHours(480, true)).toBe(language.total)
  })
})

const TODAY = '2026-03-15'
const LATER = '2026-04-20'
const later = (language: 'en' | 'fr' | 'es', region: string) => formatCalendarDate(LATER, NOW, { language, region })

interface Composite {
  locale: string
  messages: Messages
  dueSoonLine: string
  incompleteLine: string
  okLine: string
  statuses: [string, string, string, string]
  stillDaysLate: Forms
  stillExpired: Forms
  still: [string, string, string, string]
  next: [string, string, string]
  dateOrHours: string
}

const COMPOSITES: Composite[] = [
  {
    locale: 'en-US',
    messages: en,
    dueSoonLine: `Due soon — in ${h(80)}`,
    incompleteLine: 'May be overdue — no expiry date',
    okLine: 'OK',
    statuses: ['Overdue, 3 days late', `Due soon, Expires ${later('en', 'US')}`, 'May be overdue', `OK, ${later('en', 'US')}`],
    stillDaysLate: ['Still 1 day late', 'Still 2 days late', 'Still 1,000,000 days late'],
    stillExpired: ['Still expired 1 day ago', 'Still expired 2 days ago', 'Still expired 1,000,000 days ago'],
    still: ['Still due today', 'Still expires today', `Still ${h(5)} over`, 'Still due now'],
    next: [`Next: ${later('en', 'US')} or ${h(612)}`, `Next: ${later('en', 'US')}`, `Next: ${h(612)}`],
    dateOrHours: `${later('en', 'US')} or ${h(40)}`,
  },
  {
    locale: 'fr-FR',
    messages: fr,
    dueSoonLine: `Bientôt dû — dans ${h(80)}`,
    incompleteLine: "Peut être en retard — pas de date d'expiration",
    okLine: 'OK',
    statuses: ['En retard, 3 jours en retard', `Bientôt dû, Expire le ${later('fr', 'FR')}`, 'Peut être en retard', `OK, ${later('fr', 'FR')}`],
    stillDaysLate: ['Toujours en retard de 1 jour', 'Toujours en retard de 2 jours', 'Toujours en retard de 1\u202f000\u202f000 de jours'],
    stillExpired: ['Toujours expiré depuis 1 jour', 'Toujours expiré depuis 2 jours', 'Toujours expiré depuis 1\u202f000\u202f000 de jours'],
    still: ["Toujours à faire aujourd'hui", "Expire toujours aujourd'hui", `Toujours en retard de ${h(5)}`, 'Toujours à faire maintenant'],
    next: [
      `Prochaine échéance\u00a0: ${later('fr', 'FR')} ou ${h(612)}`, `Prochaine échéance\u00a0: ${later('fr', 'FR')}`, `Prochaine échéance\u00a0: ${h(612)}`,
    ],
    dateOrHours: `${later('fr', 'FR')} ou ${h(40)}`,
  },
  {
    locale: 'es-ES',
    messages: es,
    dueSoonLine: `Próximo a vencer — en ${h(80)}`,
    incompleteLine: 'Puede estar en retraso — sin fecha de caducidad',
    okLine: 'OK',
    statuses: ['En retraso, 3 días de retraso', `Próximo a vencer, Caduca el ${later('es', 'ES')}`, 'Puede estar en retraso', `OK, ${later('es', 'ES')}`],
    stillDaysLate: ['Todavía 1 día de retraso', 'Todavía 2 días de retraso', 'Todavía 1.000.000 de días de retraso'],
    stillExpired: ['Sigue caducado desde hace 1 día', 'Sigue caducado desde hace 2 días', 'Sigue caducado desde hace 1.000.000 de días'],
    still: ['Todavía vence hoy', 'Todavía caduca hoy', `Todavía ${h(5)} de retraso`, 'Todavía vence ahora'],
    next: [
      `Próximo vencimiento: ${later('es', 'ES')} o ${h(612)}`, `Próximo vencimiento: ${later('es', 'ES')}`, `Próximo vencimiento: ${h(612)}`,
    ],
    dateOrHours: `${later('es', 'ES')} o ${h(40)}`,
  },
]

const row = (fields: Partial<TaskRow>): TaskRow => ({ id: 1, equipmentId: 10, name: 'A', kind: 'interval', ...fields }) as TaskRow

describe.each(COMPOSITES)('due texts inside another text in $locale', language => {
  beforeAll(() => {
    i18n.loadAndActivate({ locale: language.locale, messages: language.messages })
  })

  it('puts the status before the timing text on a task line', () => {
    expect(dueLine({ dueStatus: 'due_soon', dueTrigger: 'hours', dueInHours: 80 }).text).toBe(language.dueSoonLine)
    expect(dueLine({ dueStatus: 'incomplete', dueTrigger: 'expiry', missing: ['expiry_date'] }).text).toBe(language.incompleteLine)
    expect(dueIndicator({ dueStatus: 'ok' })?.text).toBe(language.okLine)
  })

  it('writes the status cell of the Markdown export', () => {
    const tasks = [
      row({ id: 1, dueStatus: 'overdue', dueTrigger: 'months', dueInDays: -3, nextDueDate: '2026-12-21' }),
      row({ id: 2, dueStatus: 'due_soon', dueTrigger: 'expiry', dueInDays: 22, nextDueDate: LATER }),
      row({ id: 3, dueStatus: 'incomplete', missing: ['date_baseline'] }),
      row({ id: 4, dueStatus: 'ok', dueTrigger: 'months', dueInDays: 100, nextDueDate: LATER }),
    ]
    const markdown = buildTasksMarkdown({ equipment: { name: 'E' }, tasks, interventions: [], exportedOn: '2026-12-24' })

    const cells = markdown.split('\n').slice(4).map(line => line.split(' | ')[1])
    expect(cells).toEqual(language.statuses)
  })

  it('says how late a task logged with an old date still is, with its plural forms', () => {
    const still = (fields: Partial<TaskRow>) => nextDateText(row({ dueStatus: 'overdue', nextDueDate: DATE, ...fields }), NOW)
    expect(COUNTS.map(n => still({ dueTrigger: 'months', dueInDays: -n }))).toEqual(language.stillDaysLate)
    expect(COUNTS.map(n => still({ dueTrigger: 'expiry', dueInDays: -n }))).toEqual(language.stillExpired)
    expect([
      still({ dueTrigger: 'months', dueInDays: 0 }),
      still({ dueTrigger: 'expiry', dueInDays: 0 }),
      still({ dueTrigger: 'hours', dueInHours: -5 }),
      still({ dueTrigger: 'hours', dueInHours: 0 }),
    ]).toEqual(language.still)
  })

  it('says the next date and hours of a saved task', () => {
    const next = (fields: Partial<TaskRow>) => nextDateText(row({ dueStatus: 'ok', ...fields }), NOW)
    expect([
      next({ nextDueDate: LATER, nextDueHours: 612 }),
      next({ nextDueDate: LATER }),
      next({ nextDueHours: 612 }),
    ]).toEqual(language.next)
  })

  it('joins the date and the hours of a coming task', () => {
    const task = { id: 1, name: 'A', dueStatus: 'ok', dueTrigger: 'months', dueInDays: 36, dueInHours: 40, nextDueDate: LATER } as const
    const { lines } = comingUpTimeline([task], { period: 3, today: TODAY, showLate: false, unfolded: false })
    expect(lines.map(line => line.text)).toEqual([language.dateOrHours])
  })
})

const many = (task: CardTask, count: number): CardTask[] => Array<CardTask>(count).fill(task)
const due = (count: number) => Array.from({ length: count }, (_, id) => ({ id, name: 'Volvo' }))

interface Counts {
  locale: string
  messages: Messages
  overdue: Forms
  mayBeOverdue: Forms
  title: Forms
  seeMore: Forms
  showFewer: string
  byHours: Forms
  within: Forms
  updated: [string, string]
  moreOverdue: Forms
  dueForReading: [string, string]
  reminder: [string, string]
  countDue: [string, string]
  dueSoon: string
  nothingLate: string
}

const COUNT_LANGUAGES: Counts[] = [
  {
    locale: 'en-US',
    messages: en,
    overdue: ['1 overdue', '2 overdue', '1,000,000 overdue'],
    mayBeOverdue: ['1 may be overdue', '2 may be overdue', '1,000,000 may be overdue'],
    title: ['1 task may be overdue', '2 tasks may be overdue', '1,000,000 tasks may be overdue'],
    seeMore: ['See 1 more overdue', 'See 2 more overdue', 'See 1,000,000 more overdue'],
    showFewer: 'Show fewer',
    byHours: ['1 overdue by hours, in Do next', '2 overdue by hours, in Do next', '1,000,000 overdue by hours, in Do next'],
    within: [`and 1 more within ${h(10)}`, `and 2 more within ${h(10)}`, `and 1,000,000 more within ${h(10)}`],
    updated: ['Hour meter updated.', 'Hour meters updated.'],
    moreOverdue: ['1 more overdue.', '2 more overdue.', '1,000,000 more overdue.'],
    dueForReading: ['Volvo is due for a reading.', 'Volvo is due for a reading. If it has run since, fewer hours are left than shown.'],
    reminder: ['2 are due for a reading.', '2 are due for a reading. If they have run since, fewer hours are left than shown.'],
    countDue: ['1,000,000 are due for a reading.', '1,000,000 are due for a reading. If they have run since, fewer hours are left than shown.'],
    dueSoon: 'Due soon',
    nothingLate: 'Nothing late',
  },
  {
    locale: 'fr-FR',
    messages: fr,
    overdue: ['1 en retard', '2 en retard', '1\u202f000\u202f000 en retard'],
    mayBeOverdue: ['1 peut être en retard', '2 peuvent être en retard', '1\u202f000\u202f000 peuvent être en retard'],
    title: [
      '1 tâche peut être en retard', '2 tâches peuvent être en retard', '1\u202f000\u202f000 de tâches peuvent être en retard',
    ],
    seeMore: ['Voir 1 autre en retard', 'Voir 2 autres en retard', 'Voir 1\u202f000\u202f000 d\'autres en retard'],
    showFewer: 'Voir moins',
    byHours: [
      '1 en retard en heures, dans «\u00a0À faire en priorité\u00a0»', '2 en retard en heures, dans «\u00a0À faire en priorité\u00a0»',
      '1\u202f000\u202f000 en retard en heures, dans «\u00a0À faire en priorité\u00a0»',
    ],
    within: [`et 1 autre d'ici ${h(10)}`, `et 2 autres d'ici ${h(10)}`, `et 1\u202f000\u202f000 d\'autres d'ici ${h(10)}`],
    updated: ["Compteur d'heures mis à jour.", "Compteurs d'heures mis à jour."],
    moreOverdue: ['1 autre en retard.', '2 autres en retard.', '1\u202f000\u202f000 d\'autres en retard.'],
    dueForReading: ['Volvo attend un relevé.', "Volvo attend un relevé. S'il a tourné depuis, il reste moins d'heures qu'affiché."],
    reminder: ['2 attendent un relevé.', "2 attendent un relevé. S'ils ont tourné depuis, il reste moins d'heures qu'affiché."],
    countDue: [
      '1\u202f000\u202f000 attendent un relevé.',
      "1\u202f000\u202f000 attendent un relevé. S'ils ont tourné depuis, il reste moins d'heures qu'affiché.",
    ],
    dueSoon: 'Bientôt dû',
    nothingLate: 'Rien en retard',
  },
  {
    locale: 'es-ES',
    messages: es,
    overdue: ['1 en retraso', '2 en retraso', '1.000.000 en retraso'],
    mayBeOverdue: ['1 puede estar en retraso', '2 pueden estar en retraso', '1.000.000 pueden estar en retraso'],
    title: [
      '1 tarea puede estar en retraso', '2 tareas pueden estar en retraso', '1.000.000 de tareas pueden estar en retraso',
    ],
    seeMore: ['Ver 1 más en retraso', 'Ver 2 más en retraso', 'Ver 1.000.000 más en retraso'],
    showFewer: 'Ver menos',
    byHours: [
      '1 en retraso por horas, en «Lo primero»', '2 en retraso por horas, en «Lo primero»',
      '1.000.000 en retraso por horas, en «Lo primero»',
    ],
    within: [`y 1 más en las próximas ${h(10)}`, `y 2 más en las próximas ${h(10)}`, `y 1.000.000 más en las próximas ${h(10)}`],
    updated: ['Horómetro actualizado.', 'Horómetros actualizados.'],
    moreOverdue: ['1 más en retraso.', '2 más en retraso.', '1.000.000 más en retraso.'],
    dueForReading: ['Volvo necesita una lectura.', 'Volvo necesita una lectura. Si ha funcionado desde entonces, quedan menos horas de las indicadas.'],
    reminder: ['2 necesitan una lectura.', '2 necesitan una lectura. Si han funcionado desde entonces, quedan menos horas de las indicadas.'],
    countDue: [
      '1.000.000 necesitan una lectura.',
      '1.000.000 necesitan una lectura. Si han funcionado desde entonces, quedan menos horas de las indicadas.',
    ],
    dueSoon: 'Próximo a vencer',
    nothingLate: 'Nada en retraso',
  },
]

describe.each(COUNT_LANGUAGES)('due counts in $locale', language => {
  beforeAll(() => {
    i18n.loadAndActivate({ locale: language.locale, messages: language.messages })
  })

  const late: CardTask = { id: 1, name: 'A', dueStatus: 'overdue' }
  const unknown: CardTask = { id: 2, name: 'B', dueStatus: 'incomplete' }

  it('counts the late tasks of Do next, cards and group headers', () => {
    expect(COUNTS.map(n => overdueCountText(n))).toEqual(language.overdue)
    expect(COUNTS.map(n => cardStatusLine(many(late, n), {}, NOW).text)).toEqual(language.overdue)
    expect(COUNTS.map(n => groupHeaderLine([{ tasks: many(late, n), equipment: {} }])?.text)).toEqual(language.overdue)
    expect(COUNTS.map(n => seeMoreText(n, false))).toEqual(language.seeMore)
    expect(seeMoreText(2, true)).toBe(language.showFewer)
    expect(overdueCountText(0)).toBe('')
  })

  it('counts the tasks that may be overdue', () => {
    expect(COUNTS.map(n => mayBeOverdueTitle(n))).toEqual(language.title)
    expect(COUNTS.map(n => cardStatusLine(many(unknown, n), {}, NOW).text)).toEqual(language.mayBeOverdue)
    expect(COUNTS.map(n => groupHeaderLine([{ tasks: many(unknown, n), equipment: {} }])?.text)).toEqual(language.mayBeOverdue)
  })

  it('says how an equipment with nothing late stands', () => {
    const soon: CardTask = { id: 3, name: 'C', dueStatus: 'due_soon' }
    expect(cardDueSoonText(soon, NOW)).toBe(language.dueSoon)
    expect(groupHeaderLine([{ tasks: [soon], equipment: {} }])?.text).toBe(language.dueSoon)
    expect(cardStatusLine([{ id: 4, name: 'D', dueStatus: 'ok' }], {}, NOW).text).toBe(language.nothingLate)
  })

  it('counts what the hour meter lines say is late or close', () => {
    expect(COUNTS.map(n => overdueByHoursText(n))).toEqual(language.byHours)
    expect(COUNTS.map(n => moreWithinText(n))).toEqual(language.within)
    expect([overdueByHoursText(0), moreWithinText(0)]).toEqual(['', ''])
  })

  it('says what reading the meters changed', () => {
    const [one, several] = language.updated
    expect([readMetersMessage(1, 0), readMetersMessage(2, 0)]).toEqual([one, several])
    expect(COUNTS.map(n => readMetersMessage(2, n))).toEqual(language.moreOverdue.map(text => `${several} ${text}`))
  })

  it('reminds of the readings that are due', () => {
    const shownLeft = [{ equipmentId: 0, next: {} }] as HourMeterRow[]
    expect([reminderLineText(due(1), []), reminderLineText(due(1), shownLeft)]).toEqual(language.dueForReading)
    expect([reminderLineText(due(2), []), reminderLineText(due(2), shownLeft)]).toEqual(language.reminder)
    expect([reminderLineText(due(1000000), []), reminderLineText(due(1000000), shownLeft)]).toEqual(language.countDue)
  })
})
