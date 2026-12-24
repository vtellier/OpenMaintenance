import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { descriptionText, detailHoursClassName, detailTabs, equipmentLoadError, hourMeterText } from '@/lib/equipmentDetail'
import { ResponseError } from '@generated/api/runtime'

// Equipment detail (doc/gui/equipments.md, "Equipment detail").

describe('detailTabs', () => {
  it('lists Maintenance program, History, Documents and Info, each a URL of its own', () => {
    expect(detailTabs('our-boat', 7, '').map(t => [t.label, t.href])).toEqual([
      ['Maintenance program', '/s/our-boat/equipments/7'],
      ['History', '/s/our-boat/equipments/7/history'],
      ['Documents', '/s/our-boat/equipments/7/documents'],
      ['Info', '/s/our-boat/equipments/7/info'],
    ])
  })

  it('marks the tab shown active, Maintenance program by default', () => {
    expect(detailTabs('our-boat', 7, '').map(t => t.className)).toEqual(['sub-tab active', 'sub-tab', 'sub-tab', 'sub-tab'])
    expect(detailTabs('our-boat', 7, 'documents').map(t => t.className)).toEqual(['sub-tab', 'sub-tab', 'sub-tab active', 'sub-tab'])
  })
})

describe('detailHoursClassName', () => {
  const now = new Date('2026-11-27T12:00:00Z')
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(now)
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  const daysAgo = (n: number) => new Date(now.getTime() - n * 864e5).toISOString()

  it('emphasizes a reading updated more than 30 days ago', () => {
    expect(detailHoursClassName({ hoursUpdatedAt: daysAgo(31) })).toBe('very-stale')
  })

  it('leaves a recent reading plain, a merely stale one too', () => {
    expect(detailHoursClassName({ hoursUpdatedAt: daysAgo(0) })).toBe('')
    expect(detailHoursClassName({ hoursUpdatedAt: daysAgo(10) })).toBe('')
  })

  it('emphasizes a reading never updated', () => {
    expect(detailHoursClassName({})).toBe('very-stale')
  })

  it('leaves it plain on a decommissioned equipment, as on its card', () => {
    const decommissioned = { hoursUpdatedAt: daysAgo(90), decommissionedAt: '2026-09-27' }
    expect(detailHoursClassName(decommissioned)).toBe('')
  })
})

describe('descriptionText', () => {
  it('reads the description, or "None"', () => {
    expect(descriptionText({ description: 'Backup power' })).toBe('Backup power')
    expect(descriptionText({ description: '' })).toBe('None')
    expect(descriptionText({})).toBe('None')
  })
})

describe('hourMeterText', () => {
  it('reads "Enabled" or "Disabled"', () => {
    expect(hourMeterText({ tracksHours: true })).toBe('Enabled')
    expect(hourMeterText({ tracksHours: false })).toBe('Disabled')
  })
})

describe('equipmentLoadError', () => {
  it('says not found when the server answers 404', () => {
    expect(equipmentLoadError(new ResponseError(new Response('{}', { status: 404 })))).toBe('Equipment not found.')
  })
  it('says the load failed for any other failure', () => {
    expect(equipmentLoadError(new ResponseError(new Response('{}', { status: 500 })))).toBe('Failed to load equipment')
    expect(equipmentLoadError(new TypeError('Failed to fetch'))).toBe('Failed to load equipment')
  })
})
