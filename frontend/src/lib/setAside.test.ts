import { describe, expect, it } from 'vitest'
import { ResponseError } from '@generated/api/runtime'
import type { SetAsideInput } from '@generated/api/models/SetAsideInput'
import type { Task } from '@generated/api/models/Task'
import {
  BRING_BACK_MESSAGE, CANT_DO_YET_SUBTITLE, CANT_DO_YET_TITLE, NOTHING_SET_ASIDE_TEXT, SET_ASIDE_MESSAGE, SET_ASIDE_PAGE_INTRO, SET_ASIDE_REASONS,
  bringBack, canSaveSetAside, cantDoYetTiles, firstReturnDate, newSetAsideForm, reasonLabel, reasonNeed, saveSetAside,
  setAsideFormOf, setAsideInputOfRow, setAsideLead, setAsideNoteDetail, setAsideNoteError, setAsideNoteTitle,
  setAsideRowSubtitle, setAsideSectionHeading, setAsideSections, toSetAsideInput,
} from '@/lib/setAside'
import type { SetAsideApi } from '@/lib/setAside'
import type { SetAsideRow, TaskRow } from '@/lib/rows'

// The rules of Set aside and the Can't do yet page (doc/gui/tasks.md, "Set
// aside" and "Can't do yet page"; doc/data-model.md, "Set aside"). Pages only
// render them.

// Noon local, so the day is the same in every timezone project.
const now = new Date(2026, 11, 24, 12)
const TODAY = '2026-12-24'

const backendError = (message: string) => new ResponseError(new Response(JSON.stringify({ error: message }), { status: 400 }))

function asideRow(fields: Partial<SetAsideRow> = {}): SetAsideRow {
  return { reason: 'professional', since: '2026-12-20', ...fields }
}

describe('the reasons, in the order the form and the page show them', () => {
  it('are professional, part, moment, other', () => {
    expect(SET_ASIDE_REASONS).toEqual(['professional', 'part', 'moment', 'other'])
  })

  it('reads as a choice in the form and as what the task needs', () => {
    expect(reasonLabel('professional')).toBe('A professional')
    expect(reasonLabel('part')).toBe('A part')
    expect(reasonLabel('moment')).toBe('The right moment')
    expect(reasonLabel('other')).toBe('Something else')
    expect(reasonNeed('professional')).toBe('a professional')
    expect(reasonNeed('part')).toBe('a part')
    expect(reasonNeed('moment')).toBe('the right moment')
    expect(reasonNeed('other')).toBe('something else')
  })
})

describe('the note of the task page', () => {
  it('titles what the task needs first', () => {
    expect(setAsideNoteTitle('professional')).toBe("Can't do yet: needs a professional")
    expect(setAsideNoteTitle('part')).toBe("Can't do yet: needs a part")
    expect(setAsideNoteTitle('moment')).toBe("Can't do yet: needs the right moment")
    expect(setAsideNoteTitle('other')).toBe("Can't do yet: needs something else")
  })

  it('reads who or what and the return date', () => {
    expect(setAsideNoteDetail(asideRow({ note: 'Rigger', until: '2027-02-22' }), now)).toBe('Rigger, back on 22 Feb')
    expect(setAsideNoteDetail(asideRow({ note: 'Rigger' }), now)).toBe('Rigger')
    expect(setAsideNoteDetail(asideRow({ until: '2027-02-22' }), now)).toBe('back on 22 Feb')
    expect(setAsideNoteDetail(asideRow(), now)).toBe('')
  })
})

describe('the section headings of the Can\'t do yet page', () => {
  it('name the reason each section holds', () => {
    expect(setAsideSectionHeading('professional')).toBe('Needs a professional')
    expect(setAsideSectionHeading('part')).toBe('Needs a part')
    expect(setAsideSectionHeading('moment')).toBe('Needs the right moment')
    expect(setAsideSectionHeading('other')).toBe('Needs something else')
  })
})

describe('the Set aside form', () => {
  it('leads with what leaving Do next means, in the spec\'s words', () => {
    expect(setAsideLead('Life raft service')).toBe('Life raft service leaves “Do next” and moves to “Can\'t do yet”.')
  })

  it('opens on A professional, with no who or what and no return date', () => {
    expect(newSetAsideForm()).toEqual({ reason: 'professional', note: '', until: '' })
  })

  it('opened from Change is prefilled with the set-aside it changes', () => {
    expect(setAsideFormOf(asideRow({ reason: 'part', note: 'Foot switch', until: '2027-01-10' })))
      .toEqual({ reason: 'part', note: 'Foot switch', until: '2027-01-10' })
    expect(setAsideFormOf(asideRow({ reason: 'moment' }))).toEqual({ reason: 'moment', note: '', until: '' })
  })

  it('requires who or what for Something else only', () => {
    expect(setAsideNoteError({ reason: 'other', note: '', until: '' })).toBe('Say what the task needs')
    expect(setAsideNoteError({ reason: 'other', note: '  ', until: '' })).toBe('Say what the task needs')
    expect(setAsideNoteError({ reason: 'other', note: 'Ordered', until: '' })).toBeNull()
    expect(setAsideNoteError({ reason: 'professional', note: '', until: '' })).toBeNull()
  })

  it('saves once what it needs is given, and a return date after today', () => {
    expect(canSaveSetAside({ reason: 'professional', note: '', until: '' }, TODAY)).toBe(true)
    expect(canSaveSetAside({ reason: 'other', note: 'Ordered', until: '' }, TODAY)).toBe(true)
    expect(canSaveSetAside({ reason: 'other', note: '', until: '' }, TODAY)).toBe(false)
    expect(canSaveSetAside({ reason: 'part', note: '', until: '2026-12-25' }, TODAY)).toBe(true)
    // A return date today or before is refused: until must be after today.
    expect(canSaveSetAside({ reason: 'part', note: '', until: '2026-12-24' }, TODAY)).toBe(false)
    expect(canSaveSetAside({ reason: 'part', note: '', until: '2026-12-23' }, TODAY)).toBe(false)
  })

  it('becomes the request: the reason, the trimmed who or what, the return date, never since', () => {
    expect(toSetAsideInput({ reason: 'professional', note: '  Rigger  ', until: '2027-02-22' })).toEqual({
      reason: 'professional', note: 'Rigger', until: new Date('2027-02-22T00:00:00Z'),
    })
    const empty = toSetAsideInput({ reason: 'moment', note: '   ', until: '' })
    expect(empty.reason).toBe('moment')
    expect(empty.note).toBeUndefined()
    expect(empty.until).toBeUndefined()
    expect('since' in empty).toBe(false)
  })

  it('offers tomorrow as the first return date', () => {
    expect(firstReturnDate('2026-12-24')).toBe('2026-12-25')
    expect(firstReturnDate('2026-12-31')).toBe('2027-01-01')
    expect(firstReturnDate('2028-02-28')).toBe('2028-02-29')
  })
})

describe('the four values a set-aside had, for Undo', () => {
  it('sends them back as they were, since included', () => {
    const input = setAsideInputOfRow(asideRow({ reason: 'part', note: 'Foot switch', until: '2027-01-10', since: '2026-12-20' }))
    expect(input).toEqual({
      reason: 'part', note: 'Foot switch',
      until: new Date('2027-01-10T00:00:00Z'), since: new Date('2026-12-20T00:00:00Z'),
    })
  })

  it('sends no note and no until when there were none', () => {
    const input = setAsideInputOfRow(asideRow({ reason: 'moment' }))
    expect(input.reason).toBe('moment')
    expect(input.note).toBeUndefined()
    expect(input.until).toBeUndefined()
    expect(input.since).toEqual(new Date('2026-12-20T00:00:00Z'))
  })
})

describe('the messages', () => {
  it('say what happened, each with its Undo', () => {
    expect(SET_ASIDE_MESSAGE).toBe('Set aside.')
    expect(BRING_BACK_MESSAGE).toBe('Back with your other tasks.')
  })
})

describe('the Can\'t do yet page', () => {
  it('introduces itself and says when there is nothing', () => {
    expect(SET_ASIDE_PAGE_INTRO).toBe('Each of these needs something first. They come back to “Do next” on their date, or when you bring them back.')
    expect(NOTHING_SET_ASIDE_TEXT).toBe('Nothing is set aside.')
  })

  it('groups the set-aside tasks by reason, in the reasons\' order, each in urgency order', () => {
    const tasks = [
      { id: 1, name: 'OK task', dueStatus: 'ok', urgency: 0.2, setAside: asideRow({ reason: 'part' }) },
      { id: 2, name: 'Late task', dueStatus: 'overdue', urgency: 1.5, setAside: asideRow({ reason: 'professional' }) },
      { id: 3, name: 'Not aside', dueStatus: 'overdue', urgency: 2 },
      { id: 4, name: 'Later late task', dueStatus: 'overdue', urgency: 1.1, setAside: asideRow({ reason: 'professional' }) },
      { id: 5, name: 'Other task', dueStatus: 'due_soon', urgency: 0.9, setAside: asideRow({ reason: 'other' }) },
    ] as TaskRow[]
    const sections = setAsideSections(tasks)
    expect(sections.map(s => s.reason)).toEqual(['professional', 'part', 'other'])
    expect(sections[0].heading).toBe('Needs a professional')
    expect(sections[0].tasks.map(t => t.id)).toEqual([2, 4])
    expect(sections[1].tasks.map(t => t.id)).toEqual([1])
    expect(sections[2].tasks.map(t => t.id)).toEqual([5])
  })

  it('has no section for a reason with no task, and none at all when nothing is set aside', () => {
    expect(setAsideSections([])).toEqual([])
    expect(setAsideSections([{ id: 1, name: 'Not aside', dueStatus: 'ok' } as TaskRow])).toEqual([])
  })

  it('reads each row: the equipment, who or what, and the return date', () => {
    expect(setAsideRowSubtitle(asideRow({ note: 'Rigger', until: '2027-02-22' }), 'Life raft', now))
      .toBe('Life raft · Rigger · back on 22 Feb')
    // No who or what: the reason says what the task needs.
    expect(setAsideRowSubtitle(asideRow({ reason: 'part' }), 'Windlass', now)).toBe('Windlass · A part')
    expect(setAsideRowSubtitle(asideRow({ until: '2027-02-22' }), 'Life raft', now)).toBe('Life raft · A professional · back on 22 Feb')
    // No equipment name (the list could not name it): the line starts with who or what.
    expect(setAsideRowSubtitle(asideRow({ note: 'Rigger' }), '', now)).toBe('Rigger')
  })
})

describe('saveSetAside and bringBack', () => {
  function fakeApi(answer: Task, fail?: Error) {
    const calls: { put: { id: number, today: Date, setAsideInput: SetAsideInput }[], delete: number[] } = { put: [], delete: [] }
    const api: SetAsideApi = {
      setTaskAside: async req => {
        calls.put.push(req)
        if (fail) throw fail
        return answer
      },
      bringBackTask: async req => {
        calls.delete.push(req.id)
        if (fail) throw fail
        return answer
      },
    }
    return { api, calls }
  }

  const answered = { id: 7, name: 'Life raft service' } as Task

  it('sends the input with today, and resolves to the task the API answers', async () => {
    const { api, calls } = fakeApi(answered)
    const input = toSetAsideInput({ reason: 'professional', note: 'Rigger', until: '' })
    const result = await saveSetAside(7, input, api)
    expect(result.failure).toBeNull()
    expect(result.task).toBe(answered)
    expect(calls.put).toHaveLength(1)
    expect(calls.put[0].id).toBe(7)
    expect(calls.put[0].setAsideInput).toEqual(input)
    expect(calls.put[0].today).toBeInstanceOf(Date)
  })

  it('resolves to the backend\'s reason when the save is refused', async () => {
    const { api } = fakeApi(answered, backendError('until must be after today'))
    const result = await saveSetAside(7, { reason: 'part' }, api)
    expect(result.failure).toBe('until must be after today')
    expect(result.task).toBeNull()
  })

  it('brings the task back with DELETE, and resolves to the task the API answers', async () => {
    const { api, calls } = fakeApi(answered)
    const result = await bringBack(7, api)
    expect(result.failure).toBeNull()
    expect(result.task).toBe(answered)
    expect(calls.delete).toEqual([7])
  })

  it('resolves to the backend\'s reason when the bring back is refused', async () => {
    const { api } = fakeApi(answered, backendError('The equipment is out of service'))
    const result = await bringBack(7, api)
    expect(result.failure).toBe('The equipment is out of service')
    expect(result.task).toBeNull()
  })
})

describe("the tiles of Home's Can't do yet section", () => {
  const task = (id: number, reason?: SetAsideRow['reason']) =>
    ({ id, name: 'Task ' + id, dueStatus: 'overdue', ...(reason == null ? {} : { setAside: asideRow({ reason }) }) }) as TaskRow

  it('has one tile per reason that has tasks, in the reasons\' order, whatever order the tasks come in', () => {
    const tiles = cantDoYetTiles([
      task(1, 'other'), task(2, 'professional'), task(3, 'part'), task(4, 'professional'), task(5, 'moment'),
      task(6, 'professional'), task(7),
    ])
    expect(tiles.map(t => t.reason)).toEqual(['professional', 'part', 'moment', 'other'])
    expect(tiles.map(t => t.count)).toEqual([3, 1, 1, 1])
  })

  it('reads the count and what the tasks need, singular and plural', () => {
    const tiles = cantDoYetTiles([task(1, 'professional'), task(2, 'professional'), task(3, 'part'), task(4, 'moment'), task(5, 'other')])
    expect(tiles.map(t => t.text)).toEqual([
      '2 need a professional',
      '1 needs a part',
      '1 needs the right moment',
      '1 needs something else',
    ])
    expect(tiles.map(t => t.need)).toEqual([
      'need a professional',
      'needs a part',
      'needs the right moment',
      'needs something else',
    ])
    expect(cantDoYetTiles([task(1, 'professional')]).map(t => t.text)).toEqual(['1 needs a professional'])
  })

  it('has no tile for a reason with no task, and none when no task is set aside', () => {
    expect(cantDoYetTiles([task(1), task(2)])).toEqual([])
    expect(cantDoYetTiles([])).toEqual([])
  })

  it('titles the section and gives its subtitle', () => {
    expect(CANT_DO_YET_TITLE).toBe("Can't do yet")
    expect(CANT_DO_YET_SUBTITLE).toBe('Set aside until you have what they need.')
  })
})
