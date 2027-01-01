import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { messages as es } from '@/locales/es/messages'
import { buildTasksMarkdown, copyExport, exportedTasks, exportCopyLabel, exportFilename, exportSelectionText, exportShortcuts, selectionFor, shortcutDisabled } from '@/lib/taskExport'
import type { TaskRow, InterventionRow } from '@/lib/rows'

// Export tasks as a Markdown table (doc/gui/tasks.md, "Export tasks").

const equipment = { name: 'Main Engine', icon: '🔧' }
const exportedOn = '2026-11-29'

const oilChange: TaskRow = {
  id: 1,
  equipmentId: 7,
  name: 'Oil change',
  description: '15W40',
  kind: 'interval',
  hoursInterval: 100,
  monthsInterval: 6,
  dueStatus: 'overdue',
  dueTrigger: 'months',
  dueInDays: -3,
  nextDueDate: '2026-11-26',
  nextDueHours: 300,
}
const oilChanged: InterventionRow = {
  id: 10,
  taskId: 1,
  date: '2026-05-26',
  hoursAt: 200,
  location: 'Marina X',
  performedBy: 'Self',
  comments: 'Filter changed too',
}

function lines(markdown: string): string[] {
  return markdown.split('\n')
}

describe('buildTasksMarkdown', () => {
  it('writes the heading, a blank line, then the table with one row per task', () => {
    const markdown = buildTasksMarkdown({ equipment, tasks: [oilChange], interventions: [oilChanged], exportedOn })

    expect(lines(markdown)).toEqual([
      '## 🔧 Main Engine — maintenance tasks (2026-11-29)',
      '',
      '| Task | Description | Trigger | Status | Next due | Last done | Hours at last | Location | Performed by | Comments |',
      '|---|---|---|---|---|---|---|---|---|---|',
      '| Oil change | 15W40 | Every 100\u00a0h or 6 months | Overdue, 3 days late | 2026-11-26 • 300\u00a0h | 2026-05-26 | 200\u00a0h | Marina X | Self | Filter changed too |',
    ])
  })

  it('says "never" for a task with no intervention, and leaves its last-intervention columns empty', () => {
    const fresh: TaskRow = { id: 2, name: 'Zinc anodes', kind: 'interval', monthsInterval: 12, dueStatus: 'ok', dueTrigger: 'months', dueInDays: 400, nextDueDate: '2027-01-10' }

    const markdown = buildTasksMarkdown({ equipment, tasks: [oilChange, fresh], interventions: [oilChanged], exportedOn })

    expect(lines(markdown).slice(2)).toEqual([
      '| Task | Description | Trigger | Status | Next due | Last done | Hours at last | Location | Performed by | Comments |',
      '|---|---|---|---|---|---|---|---|---|---|',
      '| Oil change | 15W40 | Every 100\u00a0h or 6 months | Overdue, 3 days late | 2026-11-26 • 300\u00a0h | 2026-05-26 | 200\u00a0h | Marina X | Self | Filter changed too |',
      '| Zinc anodes |  | Every 12 months | OK, Jan 10 | 2027-01-10 | never |  |  |  |  |',
    ])
  })

  it('leaves out a column that is empty in every exported row, and keeps Task and Last done', () => {
    const bare: TaskRow = { id: 3, name: 'Wash', kind: 'interval', monthsInterval: 1 }

    const markdown = buildTasksMarkdown({ equipment, tasks: [bare], interventions: [], exportedOn })

    expect(lines(markdown).slice(2)).toEqual([
      '| Task | Trigger | Last done |',
      '|---|---|---|',
      '| Wash | Every 1 month | never |',
    ])
  })

  it('keeps the hours columns when only one exported row has hours', () => {
    const wash: TaskRow = { id: 3, name: 'Wash', kind: 'interval', monthsInterval: 1 }

    const markdown = buildTasksMarkdown({ equipment, tasks: [wash, oilChange], interventions: [oilChanged], exportedOn })

    expect(lines(markdown)[2]).toContain('Hours at last')
  })

  it('exports an expiry task with the expiry date fitted at its last intervention', () => {
    const flares: TaskRow = { id: 4, name: 'Flares', kind: 'expiry', dueStatus: 'due_soon', dueTrigger: 'expiry', dueInDays: 20, nextDueDate: '2026-12-19' }
    const fitted: InterventionRow = { id: 11, taskId: 4, date: '2024-12-19', expiryDate: '2026-12-19' }

    const markdown = buildTasksMarkdown({ equipment, tasks: [flares], interventions: [fitted], exportedOn })

    expect(lines(markdown).slice(2)).toEqual([
      '| Task | Trigger | Status | Next due | Last done | Expiry date fitted |',
      '|---|---|---|---|---|---|',
      '| Flares | Replace before its expiry date | Due soon, Expires Dec 19 | 2026-12-19 | 2024-12-19 | 2026-12-19 |',
    ])
  })

  it('reads a due-soon task as its status word and its timing text: "Due soon, Dec 21"', () => {
    const soon: TaskRow = { id: 8, name: 'Impeller', kind: 'interval', monthsInterval: 12, dueStatus: 'due_soon', dueTrigger: 'months', dueInDays: 22, nextDueDate: '2026-12-21' }

    const markdown = buildTasksMarkdown({ equipment, tasks: [soon], interventions: [], exportedOn })

    expect(lines(markdown).slice(2)).toEqual([
      '| Task | Trigger | Status | Next due | Last done |',
      '|---|---|---|---|---|',
      '| Impeller | Every 12 months | Due soon, Dec 21 | 2026-12-21 | never |',
    ])
  })

  it('leaves out Status and Next due for a decommissioned equipment, whose tasks have no due fields', () => {
    const old: TaskRow = { id: 5, name: 'Antifreeze', kind: 'interval', monthsInterval: 24 }
    const done: InterventionRow = { id: 12, taskId: 5, date: '2025-03-01' }

    const markdown = buildTasksMarkdown({ equipment, tasks: [old], interventions: [done], exportedOn })

    expect(lines(markdown).slice(2)).toEqual([
      '| Task | Trigger | Last done |',
      '|---|---|---|',
      '| Antifreeze | Every 24 months | 2025-03-01 |',
    ])
  })

  it('uses the last intervention of each task, not another task\'s', () => {
    const older: InterventionRow = { id: 13, taskId: 1, date: '2026-01-01', location: 'Old yard' }
    const other: InterventionRow = { id: 14, taskId: 99, date: '2026-11-01', location: 'Elsewhere' }

    const markdown = buildTasksMarkdown({ equipment, tasks: [oilChange], interventions: [older, other, oilChanged], exportedOn })

    expect(markdown).toContain('| 2026-05-26 | 200\u00a0h | Marina X |')
  })

  it('escapes a pipe and turns line breaks into <br>, so a cell cannot break the table', () => {
    const tricky: TaskRow = { id: 6, name: 'Check A|B', description: 'line one\nline two\r\nline three' }
    const note: InterventionRow = { id: 15, taskId: 6, date: '2026-02-02', comments: 'a | b' }

    const markdown = buildTasksMarkdown({ equipment, tasks: [tricky], interventions: [note], exportedOn })

    expect(lines(markdown).pop()).toBe('| Check A\\|B | line one<br>line two<br>line three | 2026-02-02 | a \\| b |')
  })

  it('escapes a backslash, so one before a pipe cannot unescape it', () => {
    const tricky: TaskRow = { id: 7, name: 'Path C:\\ | a\\|b' }

    const markdown = buildTasksMarkdown({ equipment, tasks: [tricky], interventions: [], exportedOn })

    expect(lines(markdown).pop()).toBe('| Path C:\\\\ \\| a\\\\\\|b | never |')
  })

  it('names the equipment with the default icon when it has none', () => {
    const markdown = buildTasksMarkdown({ equipment: { name: 'Dinghy' }, tasks: [oilChange], interventions: [], exportedOn })

    expect(lines(markdown)[0]).toMatch(/^## \S+ Dinghy — maintenance tasks \(2026-11-29\)$/)
  })
})

describe("the Markdown's dates, whatever the app's language and region", () => {
  const catalogs = { en, fr, es }

  function useApp(locale: string) {
    const [language, region] = locale.split('-') as [keyof typeof catalogs, string]
    const saved: Record<string, string> = { 'openmaintenance:locale:language': language, 'openmaintenance:locale:region': region }
    vi.stubGlobal('localStorage', { getItem: (key: string) => saved[key] ?? null })
    i18n.loadAndActivate({ locale, messages: catalogs[language] })
  }

  afterEach(() => {
    vi.unstubAllGlobals()
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  const english = { heading: '## 🔧 Main Engine — maintenance tasks (2026-11-29)', titles: ['Next due', 'Last done', 'Expiry date fitted'] }
  const french = { heading: '## 🔧 Main Engine — tâches de maintenance (2026-11-29)', titles: ['Prochaine échéance', 'Dernière réalisation', 'Date d\'expiration posée'] }
  const spanish = { heading: '## 🔧 Main Engine — programa de mantenimiento (2026-11-29)', titles: ['Próximo vencimiento', 'Última vez', 'Fecha de caducidad actual'] }

  it.each([
    ['en-US', english], ['en-GB', english], ['en-FR', english], ['fr-FR', french], ['fr-CA', french], ['fr-US', french], ['es-ES', spanish], ['es-MX', spanish],
  ])('keeps YYYY-MM-DD with the app in %s', (locale, expected) => {
    useApp(locale)
    const flares: TaskRow = { id: 5, name: 'Flares', kind: 'expiry', dueStatus: 'overdue', dueTrigger: 'expiry', dueInDays: -3, nextDueDate: '2026-11-26' }
    const fitted: InterventionRow = { id: 12, taskId: 5, date: '2025-05-06', expiryDate: '2026-11-26' }

    const [heading, , titles, , values] = lines(buildTasksMarkdown({ equipment, tasks: [flares], interventions: [fitted], exportedOn }))
    const columns = (line: string) => line.slice(2, -2).split(' | ')
    const cell = (title: string) => columns(values)[columns(titles).indexOf(title)]

    expect(heading).toBe(expected.heading)
    expect(expected.titles.map(cell)).toEqual(['2026-11-26', '2025-05-06', '2026-11-26'])
  })
})

describe('the Markdown export headings resolve when called, so a language change changes them', () => {
  const FR = {
    '{icon} {name} — maintenance tasks ({date})': '{icon} {name} — tâches de maintenance ({date})',
    'Task': 'Tâche',
    'Description': 'Description',
    'Trigger': 'Déclencheur',
    'Status': 'Statut',
    'Next due': 'Prochaine échéance',
    'Last done': 'Dernier fait',
    'Hours at last': 'Heures au dernier',
    'Expiry date fitted': 'Date d’expiration posée',
    'Location': 'Lieu',
    'Performed by': 'Fait par',
    'Comments': 'Commentaires',
    'tasks.all': 'Toutes',
    'Overdue': 'En retard',
    'May be overdue': 'Peut être en retard',
    'Due soon': 'Bientôt dû',
    'tasks.none': 'Aucune',
  }

  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: FR })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('writes the heading and the column titles in the language in use, and keeps the dates as YYYY-MM-DD', () => {
    const markdown = buildTasksMarkdown({ equipment, tasks: [oilChange], interventions: [oilChanged], exportedOn })
    const [heading, , titles, , values] = lines(markdown)
    const columns = (line: string) => line.slice(2, -2).split(' | ')

    expect(heading).toBe('## 🔧 Main Engine — tâches de maintenance (2026-11-29)')
    expect(titles).toBe('| Tâche | Description | Déclencheur | Statut | Prochaine échéance | Dernier fait | Heures au dernier | Lieu | Fait par | Commentaires |')
    expect(columns(values)[columns(titles).indexOf('Prochaine échéance')]).toContain('2026-11-26')
    expect(columns(values)[columns(titles).indexOf('Dernier fait')]).toBe('2026-05-26')
  })

  it('resolves the shortcut labels in the language in use', () => {
    expect(exportShortcuts().map(s => s.label)).toEqual(['Toutes', 'En retard', 'Peut être en retard', 'Bientôt dû', 'Aucune'])
  })
})

describe('selectionFor', () => {
  const tasks: TaskRow[] = [
    { id: 1, name: 'late', dueStatus: 'overdue' },
    { id: 2, name: 'soon', dueStatus: 'due_soon' },
    { id: 3, name: 'fine', dueStatus: 'ok' },
    { id: 4, name: 'also late', dueStatus: 'overdue' },
  ]

  it('All selects every task', () => {
    expect(selectionFor('all', tasks)).toEqual([1, 2, 3, 4])
  })

  it('Overdue selects exactly the overdue tasks', () => {
    expect(selectionFor('overdue', tasks)).toEqual([1, 4])
  })

  it('Due soon selects exactly the due-soon tasks, not the overdue ones', () => {
    expect(selectionFor('due_soon', tasks)).toEqual([2])
  })

  it('None clears the selection', () => {
    expect(selectionFor('none', tasks)).toEqual([])
  })

  it('selects nothing by status when no task has a due status', () => {
    expect(selectionFor('overdue', [{ id: 1 }])).toEqual([])
  })
})

describe('the Incomplete shortcut (#103)', () => {
  it('sits between Overdue and Due soon, and selects exactly the incomplete tasks', () => {
    expect(exportShortcuts().map(s => s.label)).toEqual(['All', 'Overdue', 'May be overdue', 'Due soon', 'None'])
    const tasks = (['overdue', 'incomplete', 'due_soon', 'ok'] as const).map((dueStatus, id) => ({ id, dueStatus }))
    expect(selectionFor('incomplete', tasks)).toEqual([1])
    expect(selectionFor('overdue', tasks)).toEqual([0])
  })

  it('keeps the status word alone when the timing text is the same word', () => {
    const table = buildTasksMarkdown({
      equipment, exportedOn, interventions: [],
      tasks: [{ id: 1, name: 'Cartridge', kind: 'expiry', dueStatus: 'incomplete', dueTrigger: 'expiry', missing: ['expiry_date'] }],
    })
    expect(table).toContain('| May be overdue |')
    expect(table).not.toContain('Next due')
  })
})

describe('shortcutDisabled', () => {
  it('disables Overdue, Incomplete and Due soon on a decommissioned equipment, and only those', () => {
    expect(shortcutDisabled('overdue', true)).toBe(true)
    expect(shortcutDisabled('incomplete', true)).toBe(true)
    expect(shortcutDisabled('due_soon', true)).toBe(true)
    expect(shortcutDisabled('all', true)).toBe(false)
    expect(shortcutDisabled('none', true)).toBe(false)
  })

  it('disables none of them on an equipment in service', () => {
    expect(shortcutDisabled('overdue', false)).toBe(false)
    expect(shortcutDisabled('due_soon', false)).toBe(false)
  })
})

describe('exportSelectionText', () => {
  it('counts the selected tasks', () => {
    expect(exportSelectionText(2)).toBe('2 selected')
    expect(exportSelectionText(0)).toBe('0 selected')
  })
})

describe('exportCopyLabel', () => {
  it('names the number of tasks on the Copy button', () => {
    expect(exportCopyLabel(1)).toBe('Copy (1)')
    expect(exportCopyLabel(3)).toBe('Copy (3)')
  })
})

describe('the export texts are whole messages', () => {
  const FR = {
    'never': 'jamais',
    '{hours} total': '{hours} au total',
    '{count, plural, one {{amount} selected} other {{amount} selected}}':
      '{count, plural, one {{amount} sélectionnée} other {{amount} sélectionnées}}',
    '{count, plural, one {Copy ({amount})} other {Copy ({amount})}}':
      '{count, plural, one {Copier ({amount})} other {Copier ({amount})}}',
    '{count, plural, one {Copied {amount} task to the clipboard} other {Copied {amount} tasks to the clipboard}}':
      '{count, plural, one {{amount} tâche copiée} other {{amount} tâches copiées}}',
    'Clipboard unavailable — downloaded {filename}': 'Presse-papiers indisponible\u00a0: {filename} téléchargé',
  }

  beforeAll(() => {
    i18n.loadAndActivate({ locale: 'fr-FR', messages: FR })
  })

  afterAll(() => {
    i18n.loadAndActivate({ locale: 'en-US', messages: en })
  })

  it('translates the footer count and the Copy button with their plural forms', () => {
    expect(exportSelectionText(1)).toBe('1 sélectionnée')
    expect(exportSelectionText(2)).toBe('2 sélectionnées')
    expect(exportCopyLabel(2)).toBe('Copier (2)')
  })

  it('translates the messages after copying or downloading', async () => {
    const download = () => {}
    expect(await copyExport({ markdown: '', count: 1, filename: 'a.md' }, { writeText: async () => {}, download }))
      .toBe('1 tâche copiée')
    expect(await copyExport({ markdown: '', count: 2, filename: 'a.md' }, { writeText: async () => {}, download }))
      .toBe('2 tâches copiées')
    expect(await copyExport({ markdown: '', count: 2, filename: 'a.md' }, { writeText: undefined, download }))
      .toBe('Presse-papiers indisponible\u00a0: a.md téléchargé')
  })

  it('translates "never" and the total hours of the table', () => {
    const replacement: InterventionRow = { id: 11, date: '2026-01-01', hoursAt: 10, meterStart: 0 }
    const fresh: TaskRow = { id: 2, name: 'Zinc', kind: 'interval', hoursInterval: 100, nextDueHours: 300 }

    const markdown = buildTasksMarkdown({ equipment, tasks: [fresh], interventions: [replacement], exportedOn })

    expect(lines(markdown).pop()).toContain('| 300\u00a0h au total | jamais |')
  })
})

describe('exportFilename', () => {
  it('names the file after the equipment', () => {
    expect(exportFilename('Main Engine')).toBe('main-engine-tasks.md')
  })

  it('drops accents and punctuation, and runs of separators', () => {
    expect(exportFilename('  Moteur hors-bord (Yamaha) -- 2è ')).toBe('moteur-hors-bord-yamaha-2e-tasks.md')
  })

  it('keeps letters and digits of any script', () => {
    expect(exportFilename('Двигатель')).toBe('двигатель-tasks.md')
    expect(exportFilename('主机 2')).toBe('主机-2-tasks.md')
  })

  it('falls back to "equipment" when the name leaves nothing', () => {
    expect(exportFilename('???')).toBe('equipment-tasks.md')
    expect(exportFilename('🚤')).toBe('equipment-tasks.md')
    expect(exportFilename(undefined)).toBe('equipment-tasks.md')
  })
})

describe('copyExport', () => {
  it('writes the Markdown to the clipboard, downloads nothing, and says how many tasks it copied', async () => {
    const written: string[] = []
    const downloaded: [string, string][] = []

    const message = await copyExport(
      { markdown: '# md', count: 2, filename: 'main-engine-tasks.md' },
      { writeText: async text => { written.push(text) }, download: (name, text) => { downloaded.push([name, text]) } },
    )

    expect(written).toEqual(['# md'])
    expect(downloaded).toEqual([])
    expect(message).toBe('Copied 2 tasks to the clipboard')
  })

  it('says "task" for a single task', async () => {
    const message = await copyExport(
      { markdown: 'x', count: 1, filename: 'f.md' },
      { writeText: async () => {}, download: () => {} },
    )

    expect(message).toBe('Copied 1 task to the clipboard')
  })

  it('downloads the Markdown as a file when the clipboard write fails, and says so', async () => {
    const downloaded: [string, string][] = []

    const message = await copyExport(
      { markdown: '# md', count: 2, filename: 'main-engine-tasks.md' },
      {
        writeText: async () => { throw new DOMException('denied', 'NotAllowedError') },
        download: (name, text) => { downloaded.push([name, text]) },
      },
    )

    expect(downloaded).toEqual([['main-engine-tasks.md', '# md']])
    expect(message).toBe('Clipboard unavailable — downloaded main-engine-tasks.md')
  })

  it('downloads the file when there is no clipboard at all (plain http)', async () => {
    const downloaded: string[] = []

    const message = await copyExport(
      { markdown: '# md', count: 3, filename: 'x-tasks.md' },
      { writeText: undefined, download: name => { downloaded.push(name) } },
    )

    expect(downloaded).toEqual(['x-tasks.md'])
    expect(message).toBe('Clipboard unavailable — downloaded x-tasks.md')
  })
})

describe('exportedTasks', () => {
  const sorted: TaskRow[] = [{ id: 1, name: 'a' }, { id: 2, name: 'b' }, { id: 3, name: 'c' }]

  it('keeps the order of the tasks, whatever the order of the selection', () => {
    expect(exportedTasks(sorted, [3, 1]).map(t => t.name)).toEqual(['a', 'c'])
  })

  it('ignores a selected id whose task is no longer there', () => {
    expect(exportedTasks(sorted, [2, 99]).map(t => t.name)).toEqual(['b'])
  })

  it('is empty when nothing is selected', () => {
    expect(exportedTasks(sorted, [])).toEqual([])
  })
})
