import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  aboutRows, allPhotosText, doneBeforeRows, equipmentThumbnail,
  hourMeterReadClassName, hourMeterReadText, hourMeterReadingText,
  partIdOfTab, photoGridVisible, showsAllPhotosButton, taskRowSubtitle, taskRowsInOrder, taskRowThumbnail,
  equipmentLoadError, equipmentPageMenu,
} from '@/lib/equipmentDetail'
import { ResponseError } from '@generated/api/runtime'

// The equipment page (doc/gui/equipments.md, "Equipment page"): everything
// about one equipment on one page, with no tabs — its nine parts, the
// hour-meter block, the task rows of the maintenance program, Done before,
// the photo grid and About. The old tab addresses open the page at a part.
// Pages only render these rules.

describe('partIdOfTab', () => {
  it('maps the old tab addresses to the part they open the page at', () => {
    expect(partIdOfTab('')).toBeNull()
    expect(partIdOfTab('history')).toBe('done-before')
    expect(partIdOfTab('documents')).toBe('documents')
    expect(partIdOfTab('info')).toBe('about')
  })
})

describe('hourMeterReadingText', () => {
  it('reads the reading, "No reading yet" without one', () => {
    expect(hourMeterReadingText({ tracksHours: true, hours: 512 }, false)).toBe('512\u00a0h')
    expect(hourMeterReadingText({ tracksHours: true, hours: null }, false)).toBe('No reading yet')
    expect(hourMeterReadingText({ tracksHours: true }, false)).toBe('No reading yet')
  })

  it('follows the total once the equipment has an hour-meter replacement', () => {
    expect(hourMeterReadingText({ tracksHours: true, hours: 1491, hoursTotal: 2925 }, true)).toBe('1,491\u00a0h, 2,925\u00a0h in total')
    // Without a replacement, no total even when the API gives one.
    expect(hourMeterReadingText({ tracksHours: true, hours: 1491, hoursTotal: 2925 }, false)).toBe('1,491\u00a0h')
  })
})

describe('hourMeterReadText and hourMeterReadClassName', () => {
  const now = new Date('2026-11-27T12:00:00Z')
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(now)
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  const daysAgo = (n: number) => new Date(now.getTime() - n * 864e5).toISOString()

  it('reads when the reading was taken', () => {
    expect(hourMeterReadText({ hoursUpdatedAt: daysAgo(12) })).toBe('read 12 days ago')
    expect(hourMeterReadText({ hoursUpdatedAt: daysAgo(0) })).toBe('read today')
  })

  it('takes the warning color after 7 days, on an equipment in service', () => {
    expect(hourMeterReadClassName({ hoursUpdatedAt: daysAgo(8) })).toBe('text-warning')
    expect(hourMeterReadClassName({ hoursUpdatedAt: daysAgo(7) })).toBe('')
    expect(hourMeterReadClassName({ hoursUpdatedAt: daysAgo(0) })).toBe('')
  })

  it('takes the warning color when the reading was never updated', () => {
    expect(hourMeterReadClassName({})).toBe('text-warning')
  })

  it('stays plain on a decommissioned equipment', () => {
    expect(hourMeterReadClassName({ hoursUpdatedAt: daysAgo(90), decommissionedAt: '2026-09-27' })).toBe('')
  })
})

describe('taskRowSubtitle', () => {
  it('reads the interval text', () => {
    expect(taskRowSubtitle({ kind: 'interval', hoursInterval: 100, monthsInterval: 6 })).toBe('Every 100\u00a0h or 6 months')
    expect(taskRowSubtitle({ kind: 'expiry' })).toBe('Replace before its expiry date')
  })

  it('adds "· set aside" on a set-aside task', () => {
    expect(taskRowSubtitle({ kind: 'interval', monthsInterval: 6, setAside: { reason: 'professional' } })).toBe('Every 6 months · set aside')
  })
})

describe('taskRowsInOrder', () => {
  const task = (id: number, name: string, dueStatus: 'overdue' | 'due_soon' | 'ok' | undefined, urgency?: number) => ({ id, name, dueStatus, urgency })

  it('lists the tasks in urgency order on an equipment in service', () => {
    const rows = [
      task(1, 'OK task', 'ok'),
      task(2, 'Overdue task', 'overdue', 2),
      task(3, 'Due soon task', 'due_soon', 1),
    ]
    expect(taskRowsInOrder(rows, false).map(t => t.name)).toEqual(['Overdue task', 'Due soon task', 'OK task'])
  })

  it('lists them in name order on a decommissioned equipment', () => {
    const rows = [
      task(1, 'Zinc anode', 'overdue', 2),
      task(2, 'Engine oil', undefined),
      task(3, 'Engine oil', undefined),
    ]
    expect(taskRowsInOrder(rows, true).map(t => t.id)).toEqual([2, 3, 1])
  })
})

describe('taskRowThumbnail', () => {
  it("takes the task's first photo when it has one", () => {
    expect(taskRowThumbnail({ photoUrl: '/api/tasks/4/files/a.png' }, {}, 'small')).toEqual({ kind: 'task-photo', url: '/api/tasks/4/files/a.png?size=small' })
  })

  it("falls back to the equipment's photo, then to its emoji", () => {
    expect(taskRowThumbnail({}, { photo: { url: '/api/equipments/4/photo/b.png', missing: false } }, 'small'))
      .toEqual({ kind: 'equipment-photo', url: '/api/equipments/4/photo/b.png?size=small' })
    // A photo missing on the server falls back to the emoji, as no photo would.
    expect(taskRowThumbnail({}, { photo: { url: '/api/equipments/4/photo/b.png', missing: true } }, 'small')).toEqual({ kind: 'emoji' })
    expect(taskRowThumbnail({}, {}, 'small')).toEqual({ kind: 'emoji' })
  })

  it('asks for the copy at the size the screen shows the row at (#356)', () => {
    expect(taskRowThumbnail({ photoUrl: '/api/tasks/4/files/a.png' }, {}, 'medium')).toEqual({ kind: 'task-photo', url: '/api/tasks/4/files/a.png?size=medium' })
    expect(taskRowThumbnail({}, { photo: { url: '/api/equipments/4/photo/b.png', missing: false } }, 'medium'))
      .toEqual({ kind: 'equipment-photo', url: '/api/equipments/4/photo/b.png?size=medium' })
  })
})

describe('equipmentThumbnail', () => {
  it("takes the equipment's photo, or its emoji without one", () => {
    expect(equipmentThumbnail({ photo: { url: '/api/equipments/4/photo/b.png', missing: false } }, 'small'))
      .toEqual({ kind: 'equipment-photo', url: '/api/equipments/4/photo/b.png?size=small' })
    // A photo missing on the server falls back to the emoji, as no photo would.
    expect(equipmentThumbnail({ photo: { url: '/api/equipments/4/photo/b.png', missing: true } }, 'small')).toEqual({ kind: 'emoji' })
    expect(equipmentThumbnail({ photo: null }, 'small')).toEqual({ kind: 'emoji' })
    expect(equipmentThumbnail({}, 'small')).toEqual({ kind: 'emoji' })
    expect(equipmentThumbnail(undefined, 'small')).toEqual({ kind: 'emoji' })
  })

  it('asks for the medium copy on cards and the top of the equipment page (#356)', () => {
    expect(equipmentThumbnail({ photo: { url: '/api/equipments/4/photo/b.png', missing: false } }, 'medium'))
      .toEqual({ kind: 'equipment-photo', url: '/api/equipments/4/photo/b.png?size=medium' })
  })
})

describe('doneBeforeRows', () => {
  it('keeps the 6 latest interventions, newest first', () => {
    const invs = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, date: `2026-01-${String(i + 1).padStart(2, '0')}` }))
    expect(doneBeforeRows(invs).map(i => i.id)).toEqual([8, 7, 6, 5, 4, 3])
    expect(doneBeforeRows(invs.slice(0, 4)).map(i => i.id)).toEqual([4, 3, 2, 1])
  })
})

describe('the photo grid of the equipment page', () => {
  const photos = Array.from({ length: 8 }, (_, i) => ({ name: `p${i + 1}.png` }))

  it('shows the first 6, then the rest in place', () => {
    expect(photoGridVisible(photos, false).map(p => p.name)).toEqual(['p1.png', 'p2.png', 'p3.png', 'p4.png', 'p5.png', 'p6.png'])
    expect(photoGridVisible(photos, true)).toHaveLength(8)
    expect(photoGridVisible(photos.slice(0, 6), false)).toHaveLength(6)
  })

  it('offers "All N photos" only beyond the 6 shown', () => {
    expect(showsAllPhotosButton(6)).toBe(false)
    expect(showsAllPhotosButton(7)).toBe(true)
    expect(allPhotosText(42)).toBe('All 42 photos')
  })
})

describe('aboutRows', () => {
  // 21 June 2020 at 23:30 UTC: 21 June in the zones behind UTC, 22 June in
  // the ones ahead (the same instant timestamp.test.ts pins).
  const ADDED_UTC = '2020-06-21T23:30:00.000Z'
  const ADDED_DAY: Record<string, string> = {
    'UTC': 'Jun 21, 2020',
    'Europe/Paris': 'Jun 22, 2020',
    'Pacific/Kiritimati': 'Jun 22, 2020',
    'America/New_York': 'Jun 21, 2020',
    'Pacific/Pago_Pago': 'Jun 21, 2020',
  }
  const addedDay = () => ADDED_DAY[Intl.DateTimeFormat().resolvedOptions().timeZone] ?? null

  const eq = {
    commissionedAt: '2009-05-03' as string | null,
    decommissionedAt: null as string | null,
    groupId: 4 as number | null,
    createdAt: ADDED_UTC as string | undefined,
  }

  it('lists in service since, the group and the day it was added', () => {
    const rows = aboutRows(eq, 'Winches', false, '/s/boat/equipments/7/edit#commissioned-at')
    expect(rows.map(r => [r.label, r.value])).toEqual([
      ['In service since', 'May 3, 2009'],
      ['Group', 'Winches'],
      ['Added', rows[2].value],
    ])
    expect(rows.map(r => r.label)).toEqual(['In service since', 'Group', 'Added'])
    // The day it was added, in the reader's timezone (timestamp.test.ts pins
    // the format itself).
    const day = addedDay()
    if (day !== null) expect(rows[2].value).toBe(day)
    expect(rows.every(r => r.action == null)).toBe(true)
  })

  it('adds out of service since on a decommissioned equipment', () => {
    const rows = aboutRows({ ...eq, decommissionedAt: '2024-03-03' }, 'Winches', false, '/x')
    expect(rows.map(r => r.label)).toEqual(['In service since', 'Out of service since', 'Group', 'Added'])
    expect(rows[1].value).toBe('Mar 3, 2024')
  })

  it('leaves out a date that is not given, and the group when there is none', () => {
    const rows = aboutRows({ ...eq, commissionedAt: null, groupId: null }, null, false, '/x')
    expect(rows.map(r => r.label)).toEqual(['Added'])
  })

  it('shows "Not given" with Give the date while a task lacks its starting point', () => {
    const rows = aboutRows({ ...eq, commissionedAt: null }, null, true, '/s/boat/equipments/7/edit#commissioned-at')
    const row = rows.find(r => r.label === 'In service since')!
    expect(row.value).toBe('Not given')
    expect(row.action).toEqual({ label: 'Give the date', href: '/s/boat/equipments/7/edit#commissioned-at' })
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

describe('equipmentPageMenu', () => {
  const labels = (eq: { tracksHours: boolean; hours: number | null }, hasTasks: boolean) =>
    equipmentPageMenu(eq, hasTasks).map(e => e.label)

  it('lists Edit, Report, Export tasks, Correct the reading, Hour meter replaced, Delete equipment', () => {
    expect(labels({ tracksHours: true, hours: 512 }, true)).toEqual([
      'Edit', 'Report', 'Export tasks', 'Correct the reading', 'Hour meter replaced', 'Delete equipment',
    ])
  })

  it('leaves out Report and Export tasks when the equipment has no tasks', () => {
    expect(labels({ tracksHours: true, hours: 512 }, false)).toEqual([
      'Edit', 'Correct the reading', 'Hour meter replaced', 'Delete equipment',
    ])
  })

  it('leaves out the hour-meter actions when it does not track hours', () => {
    expect(labels({ tracksHours: false, hours: null }, true)).toEqual([
      'Edit', 'Report', 'Export tasks', 'Delete equipment',
    ])
  })

  it('leaves out Correct the reading while there is no reading, and keeps Hour meter replaced', () => {
    expect(labels({ tracksHours: true, hours: null }, true)).toEqual([
      'Edit', 'Report', 'Export tasks', 'Hour meter replaced', 'Delete equipment',
    ])
  })

  it('keeps Delete equipment last in every case', () => {
    for (const [eq, hasTasks] of [
      [{ tracksHours: true, hours: 512 }, true],
      [{ tracksHours: true, hours: null }, false],
      [{ tracksHours: false, hours: null }, false],
    ] as const) {
      const menu = equipmentPageMenu(eq, hasTasks)
      expect(menu[menu.length - 1].label).toBe('Delete equipment')
    }
  })
})
