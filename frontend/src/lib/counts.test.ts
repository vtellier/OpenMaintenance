import { describe, expect, it } from 'vitest'
import { hourMetersSeeMoreText } from '@/lib/hourMeterRows'
import { continueLabel } from '@/lib/logWorkStep1'
import { saveLabel } from '@/lib/logWorkStep2'
import { photoFailureText, resultTitle } from '@/lib/logWorkSave'
import { addingText, photoCountWords, viewerPositionText } from '@/lib/photos'
import { showAllText } from '@/lib/search'
import { deleteSummary } from '@/lib/spaceDelete'
import { copyExport, exportSelectionText } from '@/lib/taskExport'
import { deleteTaskQuestion, doneHeading } from '@/lib/taskPage'

describe('a count inside a text takes the region\'s separators', () => {
  it.each([
    ['Show all', () => showAllText(1200), 'Show all 1,200'],
    ['delete task', () => deleteTaskQuestion(1200), "Delete this task? Its 1,200 logged jobs and all photos go with it. This can't be undone."],
    ['Done times', () => doneHeading(1200), 'Done 1,200 times'],
    ['photos', () => photoCountWords(1200), '1,200 photos'],
    ['adding', () => addingText({ finished: 1000, total: 1200 }), 'Adding 1,001 of 1,200...'],
    ['position', () => viewerPositionText(1000, 1200), '1,001 of 1,200'],
    ['continue', () => continueLabel(1200), 'Continue with 1,200 jobs'],
    ['save', () => saveLabel(1200), 'Save 1,200 jobs'],
    ['photo failures', () => photoFailureText(1200), '1,200 photos could not be added'],
    ['result', () => resultTitle(1200), '1,200 jobs logged'],
    ['selected', () => exportSelectionText(1200), '1,200 selected'],
    ['see more', () => hourMetersSeeMoreText(1200, false), 'See 1,200 more'],
  ])('%s', (_, text, expected) => {
    expect(text()).toBe(expected)
  })

  it('in the space delete sentence', () => {
    expect(deleteSummary({ equipments: 1200, tasks: 1300, interventions: 1400, photos: 1500 }, 1))
      .toContain('1,200 equipment, 1,300 tasks, 1,400 jobs and 1,500 photos')
  })

  it('in the message after copying tasks', async () => {
    const message = await copyExport({ markdown: '', count: 1200, filename: 'a.md' }, { writeText: async () => {}, download: () => {} })
    expect(message).toBe('Copied 1,200 tasks to the clipboard')
  })
})
