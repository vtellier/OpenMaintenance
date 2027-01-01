import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { dueIndicator, triggerText } from '@/lib/taskRow'

// A task row on an equipment's Tasks tab (doc/gui/tasks.md, "Content").

afterEach(() => {
  vi.useRealTimers()
})

describe('triggerText', () => {
  it('reads both intervals with one "Every"', () => {
    expect(triggerText({ kind: 'interval', hoursInterval: 100, monthsInterval: 6 })).toBe('Every 100\u00a0h or 6 months')
  })

  it('reads an hours interval alone', () => {
    expect(triggerText({ kind: 'interval', hoursInterval: 250 })).toBe('Every 250\u00a0h')
  })

  it('reads a months interval alone', () => {
    expect(triggerText({ kind: 'interval', monthsInterval: 24 })).toBe('Every 24 months')
    expect(triggerText({ kind: 'interval', monthsInterval: 1 })).toBe('Every 1 month')
  })

  it('reads a task of no known kind as an interval task', () => {
    expect(triggerText({ hoursInterval: 50, monthsInterval: 12 })).toBe('Every 50\u00a0h or 12 months')
  })

  it('reads an expiry task as "Replace before its expiry date", whatever intervals it holds', () => {
    expect(triggerText({ kind: 'expiry', monthsInterval: 6 })).toBe('Replace before its expiry date')
  })

  it('is empty for an interval task with no interval', () => {
    expect(triggerText({ kind: 'interval', hoursInterval: 0 })).toBe('')
  })
})

describe('dueIndicator', () => {
  it('an overdue task is red, with its timing text', () => {
    expect(dueIndicator({ dueStatus: 'overdue', dueTrigger: 'hours', dueInHours: -32 }))
      .toEqual({ className: 'due-indicator due-indicator--overdue', text: '32\u00a0h over' })
  })

  it('a task due soon is amber, with its timing text', () => {
    expect(dueIndicator({ dueStatus: 'due_soon', dueTrigger: 'expiry', dueInDays: 12 }))
      .toEqual({ className: 'due-indicator due-indicator--due-soon', text: 'Due soon — Expires in 12 days' })
  })

  it('an OK task reads "OK" alone', () => {
    expect(dueIndicator({ dueStatus: 'ok', dueTrigger: 'months', dueInDays: 90 }))
      .toEqual({ className: 'due-indicator due-indicator--ok', text: 'OK' })
  })

  it('shows none for a task with no due status (a decommissioned equipment)', () => {
    expect(dueIndicator({})).toBeNull()
    expect(dueIndicator({ dueStatus: undefined, dueTrigger: 'months', dueInDays: -3 })).toBeNull()
  })
})

describe('triggerText resolves when called, so a language change changes it', () => {
  const FR = {
    'Replace before its expiry date': 'À remplacer avant sa date d’expiration',
    'Every {hours}': 'Tous les {hours}',
    '{count, plural, one {Every {amount} month} other {Every {amount} months}}':
      '{count, plural, one {Tous les {amount} mois} other {Tous les {amount} mois}}',
    '{count, plural, one {Every {hours} or {amount} month} other {Every {hours} or {amount} months}}':
      '{count, plural, one {Tous les {hours} ou {amount} mois} other {Tous les {hours} ou {amount} mois}}',
  }

  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: FR })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('resolves the trigger text in the language in use', () => {
    expect(triggerText({ kind: 'expiry' })).toBe('À remplacer avant sa date d’expiration')
    expect(triggerText({ kind: 'interval', hoursInterval: 250 })).toBe('Tous les 250\u00a0h')
    expect(triggerText({ kind: 'interval', monthsInterval: 1 })).toBe('Tous les 1 mois')
    expect(triggerText({ kind: 'interval', monthsInterval: 24 })).toBe('Tous les 24 mois')
    expect(triggerText({ kind: 'interval', hoursInterval: 100, monthsInterval: 6 })).toBe('Tous les 100\u00a0h ou 6 mois')
    expect(triggerText({ kind: 'interval', hoursInterval: 100, monthsInterval: 1 })).toBe('Tous les 100\u00a0h ou 1 mois')
  })
})
