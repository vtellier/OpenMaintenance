import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { tooManyAttemptsMessage } from '@/lib/accountFailure'
import { dueTimingText } from '@/lib/dueTiming'
import { cardDueSoonText } from '@/lib/equipmentCard'
import { hourMeterReadText } from '@/lib/equipmentDetail'
import { formatHours } from '@/lib/format'
import { hourBarOf, readingLineParts } from '@/lib/hourMeterRows'
import { meterFieldLabel } from '@/lib/hourMeters'
import { readingNowText } from '@/lib/hoursForm'
import { expiresText, lastSeenText } from '@/lib/instance'
import { relativeTime } from '@/lib/timestamp'
import { timingText } from '@/lib/timingText'

const NOW = new Date('2026-06-22T12:00:00Z')
const MS_PER_HOUR = 60 * 60 * 1000
const MS_PER_DAY = 24 * MS_PER_HOUR
const ago = (days: number) => new Date(NOW.getTime() - days * MS_PER_DAY)
const ahead = (ms: number) => new Date(NOW.getTime() + ms)
const meter = (days: number) => ({ id: 1, name: 'Volvo', tracksHours: true, hours: 100, hoursUpdatedAt: ago(days).toISOString() })

beforeAll(() => {
  i18n.loadAndActivate({ locale: 'fr-FR', messages: fr })
})

afterAll(() => {
  i18n.loadAndActivate({ locale: 'en-US', messages: en })
})

beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('ages in French', () => {
  it('reads the time elapsed since a moment', () => {
    expect([0, 1, 2, 30000000].map(days => relativeTime(ago(days)))).toEqual([
      "aujourd'hui", 'il y a 1 jour', 'il y a 2 jours', 'il y a 1\u202f000\u202f000 de mois',
    ])
    expect(relativeTime(undefined)).toBe('jamais')
  })

  it('reads the age of an hour-meter reading wherever it shows', () => {
    expect(meterFieldLabel(meter(12), NOW)).toBe('Volvo, relevé il y a 12 jours')
    expect(meterFieldLabel({ id: 1, name: 'Volvo', tracksHours: true }, NOW)).toBe('Volvo, pas encore de relevé')
    expect(readingLineParts(meter(0), NOW).age).toBe(", relevé aujourd'hui")
    expect(hourMeterReadText(meter(90))).toBe('relevé il y a 3 mois')
    expect(readingNowText(100, ago(1).toISOString()))
      .toBe(`${formatHours(100)}, relevé il y a 1 jour. S'il n'a pas tourné depuis, enregistrez le même nombre.`)
  })

  it('says when an account was last seen', () => {
    expect(lastSeenText(null, NOW)).toBe('Jamais')
    expect([0, 1, 2, 61].map(days => lastSeenText(ago(days), NOW))).toEqual([
      "Dernière visite aujourd'hui", 'Dernière visite hier', 'Dernière visite il y a 2 jours', 'Dernière visite il y a 2 mois',
    ])
  })
})

describe('time left in French', () => {
  it('says when an invite expires', () => {
    expect([0, MS_PER_HOUR, 2 * MS_PER_HOUR, 2 * MS_PER_DAY, 1000000 * MS_PER_DAY].map(ms => expiresText(ahead(ms), NOW))).toEqual([
      'expirée', 'expire dans 1 heure', 'expire dans 2 heures', 'expire dans 2 jours', "expire dans 1\u202f000\u202f000 de jours",
    ])
  })

  it('says how long a refused account waits', () => {
    expect(tooManyAttemptsMessage('61')).toBe('Trop de tentatives. Réessayez dans 2 minutes.')
    expect(tooManyAttemptsMessage('60000000')).toBe('Trop de tentatives. Réessayez dans 1\u202f000\u202f000 de minutes.')
    expect(tooManyAttemptsMessage(null)).toBe('Trop de tentatives. Réessayez plus tard.')
  })

  it('says when a task that is not due comes next', () => {
    const locale = { language: 'fr', region: 'FR' } as const
    const task = { dueStatus: 'ok', dueTrigger: 'months', dueInDays: 12, nextDueDate: '2026-07-04' } as const
    expect(timingText(task, { now: NOW, locale })).toMatchObject({ short: '4 juil.', long: 'Prochaine échéance le 4 juil., dans 12 jours.' })
    expect(timingText({ ...task, dueTrigger: 'expiry', dueInDays: 90 }, { now: NOW, locale }))
      .toMatchObject({ short: 'Expire le 4 juil.', long: 'Expire le 4 juil., dans 3 mois.' })
    expect(timingText({ dueStatus: 'ok', dueTrigger: 'hours', dueInHours: 2, nextDueHours: 630 }, { totalHours: true }))
      .toMatchObject({
        short: `${formatHours(2)} restantes`,
        long: `Prochaine échéance à ${formatHours(630)} au total, ${formatHours(2)} restantes.`,
      })
  })

  it('reads the time left in the lists', () => {
    expect(dueTimingText({ dueTrigger: 'months', dueInDays: 12 })).toBe('dans 12 jours')
    expect(dueTimingText({ dueTrigger: 'expiry', dueInDays: 61 })).toBe('Expire dans 2 mois')
    expect(dueTimingText({ dueTrigger: 'hours', dueInHours: 8 })).toBe(`dans ${formatHours(8)}`)
    expect(cardDueSoonText({ dueTrigger: 'hours', dueInHours: 1 }, NOW)).toBe(`${formatHours(1)} restante`)
    expect(hourBarOf({ hoursInterval: 100, dueInHours: 41 }, false)?.leftText).toBe(`${formatHours(41)} restantes`)
    expect(hourBarOf({ hoursInterval: 100, dueInHours: 41 }, true)?.leftText).toBe(`au plus ${formatHours(41)} restantes`)
  })
})
