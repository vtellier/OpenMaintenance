import { describe, expect, it } from 'vitest'
import {
  TOUR_SEEN_KEY, TOUR_STEPS, TOUR_TARGET, nextButtonLabel, tourPositionText, tourSeen, visibleTourSteps, writeTourSeen,
} from '@/lib/tour'
import type { PrefsStorage } from '@/lib/browserStorage'

// The tour of Home (doc/gui/dashboard.md, "Tour"): its six steps and their
// words, the parts each step can point at, the steps left out when their part
// is not on the screen, and the mark that says it was seen.

function fakeStorage(initial: Record<string, string> = {}): PrefsStorage & { data: Record<string, string> } {
  const data = { ...initial }
  return {
    data,
    getItem: key => data[key] ?? null,
    setItem: (key, value) => { data[key] = value },
    removeItem: key => { delete data[key] },
  }
}

const refusing: PrefsStorage = {
  getItem: () => { throw new Error('denied') },
  setItem: () => { throw new Error('denied') },
  removeItem: () => { throw new Error('denied') },
}

describe('the steps of the tour', () => {
  it('are six, in the order of the spec, with its titles and texts', () => {
    expect(TOUR_STEPS.map(s => [s.title(), s.text()])).toEqual([
      ['Start here', 'The app follows the maintenance program of each equipment and puts the most urgent work first. Open a card to see what to do.'],
      ["Can't do it now?", 'Set it aside and say what it needs first: a professional, a part, the right moment or something else.'],
      ['See what is coming', 'What the maintenance programs ask for in the next 3 months to a year. Tap a line to open the task.'],
      ['Log what you did', 'Tick everything you did, several tasks at once. The app works out the next dates.'],
      ['Find anything', 'Names, descriptions, comments and documents. Try an oil grade or a part name.'],
      ['All your equipment', 'Each one has its maintenance program, copied from the manual, with its photos, documents and history.'],
    ])
  })

  it('points each step at its part, its section as the fallback', () => {
    expect(TOUR_STEPS.map(s => s.targets)).toEqual([
      [TOUR_TARGET.doNextCard, TOUR_TARGET.doNext],
      [TOUR_TARGET.setAsideButton, TOUR_TARGET.doNext],
      [TOUR_TARGET.comingUp],
      [TOUR_TARGET.logWork],
      [TOUR_TARGET.searchBox, TOUR_TARGET.searchTab],
      [TOUR_TARGET.equipmentNav],
    ])
  })
})

describe('the steps a tour shows', () => {
  it('are all six when every part is on the screen', () => {
    const all = new Set(Object.values(TOUR_TARGET))
    expect(visibleTourSteps(all).map(s => s.id)).toEqual(TOUR_STEPS.map(s => s.id))
  })

  it('leave out a step whose part and section are both absent', () => {
    expect(visibleTourSteps(new Set())).toEqual([])
    const withoutComingUp = new Set(Object.values(TOUR_TARGET).filter(k => k !== TOUR_TARGET.comingUp))
    expect(visibleTourSteps(withoutComingUp).map(s => s.id)).toEqual(['start', 'set-aside', 'log-work', 'search', 'equipment'])
  })

  it('keep a step whose part is absent but its section is there, as in an empty space', () => {
    // An empty space has no card and no Set aside button, but its Do next section.
    const emptySpace = new Set([TOUR_TARGET.doNext, TOUR_TARGET.comingUp, TOUR_TARGET.logWork, TOUR_TARGET.searchTab, TOUR_TARGET.equipmentNav])
    expect(visibleTourSteps(emptySpace).map(s => s.id)).toEqual(['start', 'set-aside', 'coming-up', 'log-work', 'search', 'equipment'])
  })

  it('keep the order of the spec whatever the parts on the screen', () => {
    const some = new Set([TOUR_TARGET.equipmentNav, TOUR_TARGET.searchBox, TOUR_TARGET.doNextCard])
    expect(visibleTourSteps(some).map(s => s.id)).toEqual(['start', 'search', 'equipment'])
  })
})

describe('the words of the tour\'s card', () => {
  it('says where the tour is, as "2 of 6"', () => {
    expect(tourPositionText(0, 6)).toBe('1 of 6')
    expect(tourPositionText(1, 6)).toBe('2 of 6')
    expect(tourPositionText(5, 6)).toBe('6 of 6')
  })

  it('names the primary button Next, and Done on the last step', () => {
    expect(nextButtonLabel(false)).toBe('Next')
    expect(nextButtonLabel(true)).toBe('Done')
  })
})

describe('the mark that the tour was seen', () => {
  it('is kept under openmaintenance.tourSeen', () => {
    expect(TOUR_SEEN_KEY).toBe('openmaintenance.tourSeen')
  })

  it('is absent until the tour ended or was skipped', () => {
    expect(tourSeen(fakeStorage())).toBe(false)
  })

  it('reads what ending or skipping wrote', () => {
    const storage = fakeStorage()
    writeTourSeen(storage)
    expect(storage.data[TOUR_SEEN_KEY]).toBe('1')
    expect(tourSeen(storage)).toBe(true)
  })

  it('lets a storage that refuses access pass: the tour shows again next time', () => {
    expect(tourSeen(refusing)).toBe(false)
    expect(() => writeTourSeen(refusing)).not.toThrow()
  })
})
