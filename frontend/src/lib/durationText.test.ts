import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import type { Messages } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { messages as es } from '@/locales/es/messages'
import {
  ageOfDays, ageText, lastSeenAgeText, namedReadText, readSuffixText, readText, sameNumberText,
} from '@/lib/durationText'
import type { Age } from '@/lib/durationText'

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
  readSuffix: age => readSuffixText(age),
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
