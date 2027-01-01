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
import { detectLocale, formatCalendarDate } from '@/lib/locale'
import { nextDateText } from '@/lib/logWorkResult'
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
      expiry_date: ["pas de date d'expiration", "Il peut avoir expiré : l'application ne connaît pas sa date d'expiration."],
      date_baseline: [
        "jamais fait, pas de date d'entrée en service",
        "Il peut être en retard : l'application ne sait pas quand il a été fait la dernière fois.",
      ],
      hours_reading: [
        "pas de relevé du compteur d'heures",
        "Il peut être en retard : l'application ne connaît pas le relevé du compteur d'heures.",
      ],
    },
    noDate: ["Aucune date pour l'instant", "Aucune date pour l'instant : enregistrez-le une fois avec le relevé du compteur d'heures."],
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

  const [lang, region] = language.locale.split('-')
  const locale = { language: lang, region } as NonNullable<Parameters<typeof timingText>[1]>['locale']
  const overdue = (task: TimingInput, totalHours = false) =>
    timingText({ dueStatus: 'overdue', nextDueDate: DATE, ...task }, { now: NOW, locale, totalHours })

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
const shown = (date: string) => formatCalendarDate(date, NOW, detectLocale())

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
    statuses: ['Overdue, 3 days late', `Due soon, Expires ${shown(LATER)}`, 'May be overdue', `OK, ${shown(LATER)}`],
    stillDaysLate: ['Still 1 day late', 'Still 2 days late', 'Still 1,000,000 days late'],
    stillExpired: ['Still expired 1 day ago', 'Still expired 2 days ago', 'Still expired 1,000,000 days ago'],
    still: ['Still due today', 'Still expires today', `Still ${h(5)} over`, 'Still due now'],
    next: [`Next: ${shown(LATER)} or ${h(612)}`, `Next: ${shown(LATER)}`, `Next: ${h(612)}`],
    dateOrHours: `${shown(LATER)} or ${h(40)}`,
  },
  {
    locale: 'fr-FR',
    messages: fr,
    dueSoonLine: `Bientôt dû — dans ${h(80)}`,
    incompleteLine: "Peut être en retard — pas de date d'expiration",
    okLine: 'OK',
    statuses: ['En retard, 3 jours en retard', `Bientôt dû, Expire le ${shown(LATER)}`, 'Peut être en retard', `OK, ${shown(LATER)}`],
    stillDaysLate: ['Toujours en retard de 1 jour', 'Toujours en retard de 2 jours', 'Toujours en retard de 1\u202f000\u202f000 de jours'],
    stillExpired: ['Toujours expiré depuis 1 jour', 'Toujours expiré depuis 2 jours', 'Toujours expiré depuis 1\u202f000\u202f000 de jours'],
    still: ["Toujours à faire aujourd'hui", "Expire toujours aujourd'hui", `Toujours en retard de ${h(5)}`, 'Toujours à faire maintenant'],
    next: [
      `Prochaine échéance : ${shown(LATER)} ou ${h(612)}`, `Prochaine échéance : ${shown(LATER)}`, `Prochaine échéance : ${h(612)}`,
    ],
    dateOrHours: `${shown(LATER)} ou ${h(40)}`,
  },
  {
    locale: 'es-ES',
    messages: es,
    dueSoonLine: `Próximo a vencer — en ${h(80)}`,
    incompleteLine: 'Puede estar en retraso — sin fecha de caducidad',
    okLine: 'OK',
    statuses: ['En retraso, 3 días de retraso', `Próximo a vencer, Caduca el ${shown(LATER)}`, 'Puede estar en retraso', `OK, ${shown(LATER)}`],
    stillDaysLate: ['Todavía 1 día de retraso', 'Todavía 2 días de retraso', 'Todavía 1.000.000 de días de retraso'],
    stillExpired: ['Sigue caducado desde hace 1 día', 'Sigue caducado desde hace 2 días', 'Sigue caducado desde hace 1.000.000 de días'],
    still: ['Todavía vence hoy', 'Todavía caduca hoy', `Todavía ${h(5)} de retraso`, 'Todavía vence ahora'],
    next: [
      `Próximo vencimiento: ${shown(LATER)} o ${h(612)}`, `Próximo vencimiento: ${shown(LATER)}`, `Próximo vencimiento: ${h(612)}`,
    ],
    dateOrHours: `${shown(LATER)} o ${h(40)}`,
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
