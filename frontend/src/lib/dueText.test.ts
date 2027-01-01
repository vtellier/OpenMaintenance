import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import type { Messages } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { messages as es } from '@/locales/es/messages'
import { dueTimingText } from '@/lib/dueTiming'
import { formatHours } from '@/lib/format'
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
