import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import type { Messages } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { messages as es } from '@/locales/es/messages'
import {
  ageOfDays, ageText, atMostHoursLeftText, dueInHoursText, dueInText, expiresInText, expiresOnDateText, expiresOnText,
  hoursLeftText, inviteExpiryText, lastSeenAgeText, namedReadText, nextHoursText, nextOnDateText, nextOnText,
  readingLineText, readText, sameNumberText, spanOfDays, tryAgainText,
} from '@/lib/durationText'
import type { Age, Span } from '@/lib/durationText'
import { formatHours } from '@/lib/format'

const COUNTS = [0, 1, 2, 1000000]

type Forms = [string, string, string, string]

interface Language {
  locale: string
  messages: Messages
  today: Record<string, string>
  never: Record<string, string>
  yesterday: string
  days: Record<string, Forms>
  months: Record<string, Forms>
}

const TEXTS: Record<string, (age: Age) => string> = {
  age: age => ageText(age),
  read: age => readText(age),
  readSuffix: age => readingLineText('512 h', age).split(/<\/?0>/)[1],
  namedRead: age => namedReadText('Volvo', age),
  sameNumber: age => sameNumberText('512 h', age),
}

const LANGUAGES: Language[] = [
  {
    locale: 'en-US',
    messages: en,
    today: {
      age: 'today',
      read: 'read today',
      readSuffix: ', read today',
      namedRead: 'Volvo, read today',
      sameNumber: '512 h, read today. If it has not run since, save the same number.',
      lastSeen: 'Last seen today',
    },
    never: {
      age: 'never',
      read: 'read never',
      readSuffix: ', read never',
      namedRead: 'Volvo, read never',
      sameNumber: '512 h, read never. If it has not run since, save the same number.',
      lastSeen: 'Never',
    },
    yesterday: 'Last seen yesterday',
    days: {
      age: ['0 days ago', '1 day ago', '2 days ago', '1,000,000 days ago'],
      read: ['read 0 days ago', 'read 1 day ago', 'read 2 days ago', 'read 1,000,000 days ago'],
      readSuffix: [', read 0 days ago', ', read 1 day ago', ', read 2 days ago', ', read 1,000,000 days ago'],
      namedRead: ['Volvo, read 0 days ago', 'Volvo, read 1 day ago', 'Volvo, read 2 days ago', 'Volvo, read 1,000,000 days ago'],
      sameNumber: [
        '512 h, read 0 days ago. If it has not run since, save the same number.',
        '512 h, read 1 day ago. If it has not run since, save the same number.',
        '512 h, read 2 days ago. If it has not run since, save the same number.',
        '512 h, read 1,000,000 days ago. If it has not run since, save the same number.',
      ],
      lastSeen: ['Last seen 0 days ago', 'Last seen 1 day ago', 'Last seen 2 days ago', 'Last seen 1,000,000 days ago'],
    },
    months: {
      age: ['0 months ago', '1 month ago', '2 months ago', '1,000,000 months ago'],
      read: ['read 0 months ago', 'read 1 month ago', 'read 2 months ago', 'read 1,000,000 months ago'],
      readSuffix: [', read 0 months ago', ', read 1 month ago', ', read 2 months ago', ', read 1,000,000 months ago'],
      namedRead: ['Volvo, read 0 months ago', 'Volvo, read 1 month ago', 'Volvo, read 2 months ago', 'Volvo, read 1,000,000 months ago'],
      sameNumber: [
        '512 h, read 0 months ago. If it has not run since, save the same number.',
        '512 h, read 1 month ago. If it has not run since, save the same number.',
        '512 h, read 2 months ago. If it has not run since, save the same number.',
        '512 h, read 1,000,000 months ago. If it has not run since, save the same number.',
      ],
      lastSeen: ['Last seen 0 months ago', 'Last seen 1 month ago', 'Last seen 2 months ago', 'Last seen 1,000,000 months ago'],
    },
  },
  {
    locale: 'fr-FR',
    messages: fr,
    today: {
      age: "aujourd'hui",
      read: "relevé aujourd'hui",
      readSuffix: ", relevé aujourd'hui",
      namedRead: "Volvo, relevé aujourd'hui",
      sameNumber: "512 h, relevé aujourd'hui. S'il n'a pas tourné depuis, enregistrez le même nombre.",
      lastSeen: "Dernière visite aujourd'hui",
    },
    never: {
      age: 'jamais',
      read: 'jamais relevé',
      readSuffix: ', jamais relevé',
      namedRead: 'Volvo, jamais relevé',
      sameNumber: "512 h, jamais relevé. S'il n'a pas tourné depuis, enregistrez le même nombre.",
      lastSeen: 'Jamais',
    },
    yesterday: 'Dernière visite hier',
    days: {
      age: ['il y a 0 jour', 'il y a 1 jour', 'il y a 2 jours', 'il y a 1\u202f000\u202f000 de jours'],
      read: ['relevé il y a 0 jour', 'relevé il y a 1 jour', 'relevé il y a 2 jours', 'relevé il y a 1\u202f000\u202f000 de jours'],
      readSuffix: [', relevé il y a 0 jour', ', relevé il y a 1 jour', ', relevé il y a 2 jours', ', relevé il y a 1\u202f000\u202f000 de jours'],
      namedRead: ['Volvo, relevé il y a 0 jour', 'Volvo, relevé il y a 1 jour', 'Volvo, relevé il y a 2 jours', 'Volvo, relevé il y a 1\u202f000\u202f000 de jours'],
      sameNumber: [
        "512 h, relevé il y a 0 jour. S'il n'a pas tourné depuis, enregistrez le même nombre.",
        "512 h, relevé il y a 1 jour. S'il n'a pas tourné depuis, enregistrez le même nombre.",
        "512 h, relevé il y a 2 jours. S'il n'a pas tourné depuis, enregistrez le même nombre.",
        "512 h, relevé il y a 1\u202f000\u202f000 de jours. S'il n'a pas tourné depuis, enregistrez le même nombre.",
      ],
      lastSeen: ['Dernière visite il y a 0 jour', 'Dernière visite il y a 1 jour', 'Dernière visite il y a 2 jours', 'Dernière visite il y a 1\u202f000\u202f000 de jours'],
    },
    months: {
      age: ['il y a 0 mois', 'il y a 1 mois', 'il y a 2 mois', 'il y a 1\u202f000\u202f000 de mois'],
      read: ['relevé il y a 0 mois', 'relevé il y a 1 mois', 'relevé il y a 2 mois', 'relevé il y a 1\u202f000\u202f000 de mois'],
      readSuffix: [', relevé il y a 0 mois', ', relevé il y a 1 mois', ', relevé il y a 2 mois', ', relevé il y a 1\u202f000\u202f000 de mois'],
      namedRead: ['Volvo, relevé il y a 0 mois', 'Volvo, relevé il y a 1 mois', 'Volvo, relevé il y a 2 mois', 'Volvo, relevé il y a 1\u202f000\u202f000 de mois'],
      sameNumber: [
        "512 h, relevé il y a 0 mois. S'il n'a pas tourné depuis, enregistrez le même nombre.",
        "512 h, relevé il y a 1 mois. S'il n'a pas tourné depuis, enregistrez le même nombre.",
        "512 h, relevé il y a 2 mois. S'il n'a pas tourné depuis, enregistrez le même nombre.",
        "512 h, relevé il y a 1\u202f000\u202f000 de mois. S'il n'a pas tourné depuis, enregistrez le même nombre.",
      ],
      lastSeen: ['Dernière visite il y a 0 mois', 'Dernière visite il y a 1 mois', 'Dernière visite il y a 2 mois', 'Dernière visite il y a 1\u202f000\u202f000 de mois'],
    },
  },
  {
    locale: 'es-ES',
    messages: es,
    today: {
      age: 'hoy',
      read: 'leído hoy',
      readSuffix: ', leído hoy',
      namedRead: 'Volvo, leído hoy',
      sameNumber: '512 h, leído hoy. Si no ha funcionado desde entonces, guarda el mismo número.',
      lastSeen: 'Última visita hoy',
    },
    never: {
      age: 'nunca',
      read: 'nunca leído',
      readSuffix: ', nunca leído',
      namedRead: 'Volvo, nunca leído',
      sameNumber: '512 h, nunca leído. Si no ha funcionado desde entonces, guarda el mismo número.',
      lastSeen: 'Nunca',
    },
    yesterday: 'Última visita ayer',
    days: {
      age: ['hace 0 días', 'hace 1 día', 'hace 2 días', 'hace 1.000.000 de días'],
      read: ['leído hace 0 días', 'leído hace 1 día', 'leído hace 2 días', 'leído hace 1.000.000 de días'],
      readSuffix: [', leído hace 0 días', ', leído hace 1 día', ', leído hace 2 días', ', leído hace 1.000.000 de días'],
      namedRead: ['Volvo, leído hace 0 días', 'Volvo, leído hace 1 día', 'Volvo, leído hace 2 días', 'Volvo, leído hace 1.000.000 de días'],
      sameNumber: [
        '512 h, leído hace 0 días. Si no ha funcionado desde entonces, guarda el mismo número.',
        '512 h, leído hace 1 día. Si no ha funcionado desde entonces, guarda el mismo número.',
        '512 h, leído hace 2 días. Si no ha funcionado desde entonces, guarda el mismo número.',
        '512 h, leído hace 1.000.000 de días. Si no ha funcionado desde entonces, guarda el mismo número.',
      ],
      lastSeen: ['Última visita hace 0 días', 'Última visita hace 1 día', 'Última visita hace 2 días', 'Última visita hace 1.000.000 de días'],
    },
    months: {
      age: ['hace 0 meses', 'hace 1 mes', 'hace 2 meses', 'hace 1.000.000 de meses'],
      read: ['leído hace 0 meses', 'leído hace 1 mes', 'leído hace 2 meses', 'leído hace 1.000.000 de meses'],
      readSuffix: [', leído hace 0 meses', ', leído hace 1 mes', ', leído hace 2 meses', ', leído hace 1.000.000 de meses'],
      namedRead: ['Volvo, leído hace 0 meses', 'Volvo, leído hace 1 mes', 'Volvo, leído hace 2 meses', 'Volvo, leído hace 1.000.000 de meses'],
      sameNumber: [
        '512 h, leído hace 0 meses. Si no ha funcionado desde entonces, guarda el mismo número.',
        '512 h, leído hace 1 mes. Si no ha funcionado desde entonces, guarda el mismo número.',
        '512 h, leído hace 2 meses. Si no ha funcionado desde entonces, guarda el mismo número.',
        '512 h, leído hace 1.000.000 de meses. Si no ha funcionado desde entonces, guarda el mismo número.',
      ],
      lastSeen: ['Última visita hace 0 meses', 'Última visita hace 1 mes', 'Última visita hace 2 meses', 'Última visita hace 1.000.000 de meses'],
    },
  },
]

afterAll(() => {
  i18n.loadAndActivate({ locale: 'en-US', messages: en })
})

describe.each(LANGUAGES)('ages in $locale', language => {
  beforeAll(() => {
    i18n.loadAndActivate({ locale: language.locale, messages: language.messages })
  })

  it.each(Object.keys(TEXTS))('says %s as one message, with its plural forms', name => {
    for (const unit of ['days', 'months'] as const) {
      expect(COUNTS.map(count => TEXTS[name]({ unit, count }))).toEqual(language[unit][name])
    }
    expect(TEXTS[name]({ unit: 'today' })).toBe(language.today[name])
    expect(TEXTS[name]({ unit: 'never' })).toBe(language.never[name])
  })

  it('says when an account was last seen', () => {
    for (const unit of ['days', 'months'] as const) {
      expect(COUNTS.map(count => lastSeenAgeText({ unit, count }))).toEqual(language[unit].lastSeen)
    }
    expect(lastSeenAgeText({ unit: 'today' })).toBe(language.today.lastSeen)
    expect(lastSeenAgeText({ unit: 'never' })).toBe(language.never.lastSeen)
    expect(lastSeenAgeText({ unit: 'yesterday' })).toBe(language.yesterday)
  })
})

describe('ageOfDays', () => {
  it('counts in days up to 60, then in months', () => {
    expect(ageOfDays(-1)).toEqual({ unit: 'today' })
    expect(ageOfDays(0)).toEqual({ unit: 'today' })
    expect(ageOfDays(1)).toEqual({ unit: 'days', count: 1 })
    expect(ageOfDays(60)).toEqual({ unit: 'days', count: 60 })
    expect(ageOfDays(61)).toEqual({ unit: 'months', count: 2 })
    expect(ageOfDays(30000000)).toEqual({ unit: 'months', count: 1000000 })
  })
})

type Text = (count: number) => string

const SPAN_TEXTS: Record<string, (span: Span) => string> = {
  dueIn: span => dueInText(span),
  expiresIn: span => expiresInText(span),
  nextOn: span => nextOnText('D', span),
  expiresOn: span => expiresOnText('D', span),
}

const COUNT_TEXTS: Record<string, Text> = {
  hoursLeft: count => hoursLeftText(count),
  atMostHoursLeft: count => atMostHoursLeftText(count),
  nextHoursAt: count => nextHoursText(count, 630, false),
  nextHoursAtTotal: count => nextHoursText(count, 630, true),
  nextHours: count => nextHoursText(count, null, false),
  inviteHours: count => inviteExpiryText({ unit: 'hours', count }),
  inviteDays: count => inviteExpiryText({ unit: 'days', count }),
  tryAgain: count => tryAgainText(count),
}

interface TimeLeftLanguage {
  locale: string
  messages: Messages
  spans: Record<'days' | 'months', Record<string, (n: string, i: number) => string>>
  counts: Record<string, (hours: string, amount: string, i: number) => string>
  fixed: Record<string, string>
}

const AMOUNTS: Record<string, string[]> = {
  'en-US': ['0', '1', '2', '1,000,000'],
  'fr-FR': ['0', '1', '2', '1\u202f000\u202f000'],
  'es-ES': ['0', '1', '2', '1.000.000'],
}

const pick = (forms: Forms) => (i: number) => forms[i]

const EN_DAYS = pick(['days', 'day', 'days', 'days'])
const EN_MONTHS = pick(['months', 'month', 'months', 'months'])
const EN_HOURS = pick(['hours', 'hour', 'hours', 'hours'])
const EN_MINUTES = pick(['minutes', 'minute', 'minutes', 'minutes'])
const FR_DAYS = pick(['jour', 'jour', 'jours', 'de jours'])
const FR_MONTHS = pick(['mois', 'mois', 'mois', 'de mois'])
const FR_HOURS = pick(['heure', 'heure', 'heures', "d'heures"])
const FR_MINUTES = pick(['minute', 'minute', 'minutes', 'de minutes'])
const FR_LEFT = pick(['restante', 'restante', 'restantes', 'restantes'])
const ES_DAYS = pick(['días', 'día', 'días', 'de días'])
const ES_MONTHS = pick(['meses', 'mes', 'meses', 'de meses'])
const ES_HOURS = pick(['horas', 'hora', 'horas', 'de horas'])
const ES_MINUTES = pick(['minutos', 'minuto', 'minutos', 'de minutos'])
const ES_LEFT = pick(['quedan', 'queda', 'quedan', 'quedan'])

const enSpans = (unit: (i: number) => string) => ({
  dueIn: (n: string, i: number) => `in ${n} ${unit(i)}`,
  expiresIn: (n: string, i: number) => `Expires in ${n} ${unit(i)}`,
  nextOn: (n: string, i: number) => `Next on D, in ${n} ${unit(i)}.`,
  expiresOn: (n: string, i: number) => `Expires on D, in ${n} ${unit(i)}.`,
})

const frSpans = (unit: (i: number) => string) => ({
  dueIn: (n: string, i: number) => `dans ${n} ${unit(i)}`,
  expiresIn: (n: string, i: number) => `Expire dans ${n} ${unit(i)}`,
  nextOn: (n: string, i: number) => `Prochaine échéance le D, dans ${n} ${unit(i)}.`,
  expiresOn: (n: string, i: number) => `Expire le D, dans ${n} ${unit(i)}.`,
})

const esSpans = (unit: (i: number) => string) => ({
  dueIn: (n: string, i: number) => `en ${n} ${unit(i)}`,
  expiresIn: (n: string, i: number) => `Caduca en ${n} ${unit(i)}`,
  nextOn: (n: string, i: number) => `Próximo vencimiento el D, en ${n} ${unit(i)}.`,
  expiresOn: (n: string, i: number) => `Caduca el D, en ${n} ${unit(i)}.`,
})

const TIME_LEFT: TimeLeftLanguage[] = [
  {
    locale: 'en-US',
    messages: en,
    spans: { days: enSpans(EN_DAYS), months: enSpans(EN_MONTHS) },
    counts: {
      hoursLeft: h => `${h} left`,
      atMostHoursLeft: h => `at most ${h} left`,
      nextHoursAt: h => `Next at ${formatHours(630)}, ${h} left.`,
      nextHoursAtTotal: h => `Next at ${formatHours(630)} total, ${h} left.`,
      nextHours: h => `Next ${h} left.`,
      inviteHours: (_, n, i) => `expires in ${n} ${EN_HOURS(i)}`,
      inviteDays: (_, n, i) => `expires in ${n} ${EN_DAYS(i)}`,
      tryAgain: (_, n, i) => `Too many attempts. Try again in ${n} ${EN_MINUTES(i)}.`,
    },
    fixed: {
      nextOn: 'Next on D.', expiresOn: 'Expires on D.', nextOnDate: 'Next on D', expiresOnDate: 'Expires D',
      dueInHours: `in ${formatHours(8)}`, expired: 'expired', later: 'Too many attempts. Try again later.',
    },
  },
  {
    locale: 'fr-FR',
    messages: fr,
    spans: { days: frSpans(FR_DAYS), months: frSpans(FR_MONTHS) },
    counts: {
      hoursLeft: (h, _, i) => `${h} ${FR_LEFT(i)}`,
      atMostHoursLeft: (h, _, i) => `au plus ${h} ${FR_LEFT(i)}`,
      nextHoursAt: (h, _, i) => `Prochaine échéance à ${formatHours(630)}, ${h} ${FR_LEFT(i)}.`,
      nextHoursAtTotal: (h, _, i) => `Prochaine échéance à ${formatHours(630)} au total, ${h} ${FR_LEFT(i)}.`,
      nextHours: (h, _, i) => `Prochaine échéance, ${h} ${FR_LEFT(i)}.`,
      inviteHours: (_, n, i) => `expire dans ${n} ${FR_HOURS(i)}`,
      inviteDays: (_, n, i) => `expire dans ${n} ${FR_DAYS(i)}`,
      tryAgain: (_, n, i) => `Trop de tentatives. Réessayez dans ${n} ${FR_MINUTES(i)}.`,
    },
    fixed: {
      nextOn: 'Prochaine échéance le D.', expiresOn: 'Expire le D.', nextOnDate: 'Prochaine échéance le D', expiresOnDate: 'Expire le D',
      dueInHours: `dans ${formatHours(8)}`, expired: 'expirée', later: 'Trop de tentatives. Réessayez plus tard.',
    },
  },
  {
    locale: 'es-ES',
    messages: es,
    spans: { days: esSpans(ES_DAYS), months: esSpans(ES_MONTHS) },
    counts: {
      hoursLeft: (h, _, i) => `${ES_LEFT(i)} ${h}`,
      atMostHoursLeft: (h, _, i) => `como mucho ${ES_LEFT(i)} ${h}`,
      nextHoursAt: (h, _, i) => `Próximo vencimiento a ${formatHours(630)}, ${ES_LEFT(i)} ${h}.`,
      nextHoursAtTotal: (h, _, i) => `Próximo vencimiento a ${formatHours(630)} en total, ${ES_LEFT(i)} ${h}.`,
      nextHours: (h, _, i) => `Próximo vencimiento, ${ES_LEFT(i)} ${h}.`,
      inviteHours: (_, n, i) => `caduca en ${n} ${ES_HOURS(i)}`,
      inviteDays: (_, n, i) => `caduca en ${n} ${ES_DAYS(i)}`,
      tryAgain: (_, n, i) => `Demasiados intentos. Vuelve a intentarlo en ${n} ${ES_MINUTES(i)}.`,
    },
    fixed: {
      nextOn: 'Próximo vencimiento el D.', expiresOn: 'Caduca el D.', nextOnDate: 'Próximo vencimiento el D', expiresOnDate: 'Caduca el D',
      dueInHours: `en ${formatHours(8)}`, expired: 'caducada', later: 'Demasiados intentos. Vuelve a intentarlo más tarde.',
    },
  },
]

describe.each(TIME_LEFT)('time left in $locale', language => {
  beforeAll(() => {
    i18n.loadAndActivate({ locale: language.locale, messages: language.messages })
  })

  const amounts = AMOUNTS[language.locale]

  it.each(Object.keys(SPAN_TEXTS))('says %s in days and months as one message, with its plural forms', name => {
    for (const unit of ['days', 'months'] as const) {
      expect(COUNTS.map(count => SPAN_TEXTS[name]({ unit, count })))
        .toEqual(amounts.map((n, i) => language.spans[unit][name](n, i)))
    }
  })

  it.each(Object.keys(COUNT_TEXTS))('says %s as one message, with its plural forms', name => {
    expect(COUNTS.map(count => COUNT_TEXTS[name](count)))
      .toEqual(COUNTS.map((count, i) => language.counts[name](formatHours(count), amounts[i], i)))
  })

  it('says the sentences that count nothing', () => {
    expect({
      nextOn: nextOnText('D', null),
      expiresOn: expiresOnText('D', null),
      nextOnDate: nextOnDateText('D'),
      expiresOnDate: expiresOnDateText('D'),
      dueInHours: dueInHoursText(8),
      expired: inviteExpiryText(null),
      later: tryAgainText(null),
    }).toEqual(language.fixed)
  })
})

describe('spanOfDays', () => {
  it('counts in days up to 60, then in months', () => {
    expect(spanOfDays(0)).toEqual({ unit: 'days', count: 0 })
    expect(spanOfDays(60)).toEqual({ unit: 'days', count: 60 })
    expect(spanOfDays(61)).toEqual({ unit: 'months', count: 2 })
  })
})
