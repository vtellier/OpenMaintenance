// The common parts of the new look (doc/gui/design.md, "Common parts"): the
// rules the spec states for the parts, read from src/style.css, the single
// source the app is built from — the same way look.test.ts pins the tokens.
// The parts are additive next to the present classes: the slices that adapt
// the screens switch to them, and the present pages keep working meanwhile.
import { describe, expect, test } from 'vitest'
import { blockOf, contrast, mediaBlocks, tokensOf } from './look-helpers'

const dark = tokensOf(':root, [data-theme="dark"]')
const light = tokensOf('[data-theme="light"]')

describe('the buttons of the new look', () => {
  test('a button is at least 44 px high and fully round', () => {
    const block = blockOf('.button {')
    const minHeight = /min-height:\s*(\d+)px/.exec(block)
    expect(minHeight, 'min-height').not.toBeNull()
    expect(Number(minHeight![1])).toBeGreaterThanOrEqual(44)
    expect(block).toContain('border-radius: var(--radius-button)')
  })

  test('the main button is coral with its ink, the secondary mint with the link color', () => {
    expect(blockOf('.button--main {')).toContain('background: var(--coral)')
    expect(blockOf('.button--main {')).toContain('color: var(--on-coral)')
    expect(blockOf('.button--secondary {')).toContain('background: var(--mint)')
    expect(blockOf('.button--secondary {')).toContain('color: var(--link)')
  })

  test('the text-only button has no background', () => {
    expect(blockOf('.button--text {')).toMatch(/background:\s*(none|transparent)/)
  })

  test('the delete button of a confirm is red, and its text keeps 4.5:1 in both themes', () => {
    const block = blockOf('.button--danger {')
    expect(block).toContain('background: var(--late)')
    expect(block).toContain('color: var(--bg)')
    for (const theme of [light, dark]) {
      expect(contrast(theme['--bg'], theme['--late'])).toBeGreaterThanOrEqual(4.5)
    }
  })

  test('an icon button is a 44 px square, fully round', () => {
    const block = blockOf('.icon-button {')
    expect(block).toMatch(/width:\s*44px/)
    expect(block).toMatch(/height:\s*44px/)
    expect(block).toContain('border-radius: var(--radius-button)')
  })

  // Issue #357, slice 3: Home's Give dates is the dark button (ink
  // background, bg text), not coral — the screen's one coral button is the
  // first card's Log work (doc/gui/design.md, "Colors").
  test('the dark button is ink with the page color as its text, at 4.5:1 in both themes', () => {
    const block = blockOf('.button--dark {')
    expect(block).toContain('background: var(--ink)')
    expect(block).toContain('color: var(--bg)')
    for (const theme of [light, dark]) {
      expect(contrast(theme['--bg'], theme['--ink'])).toBeGreaterThanOrEqual(4.5)
    }
  })

})

describe('the message of the new look', () => {
  test('it sits at the bottom, above the bottom tabs on a phone', () => {
    const block = blockOf('.message {')
    expect(block).toContain('position: fixed')
    expect(block).toMatch(/bottom:\s*calc\([^)]*var\(--tabbar-h\)/)
  })

  test('from 1024 px up it sits at the bottom of the page', () => {
    const wide = mediaBlocks('@media (min-width: 1024px)')
    expect(wide.some(b => /\.message\s*\{[^}]*bottom:\s*16px/.test(b))).toBe(true)
  })
})

describe('the list row and the card of the new look', () => {
  test('the picture of a list row takes the radius of pictures in a list', () => {
    expect(blockOf('.list-row__thumb {')).toContain('border-radius: var(--radius-picture)')
  })

  test('the row and the card take the text color and no underline', () => {
    expect(blockOf('.list-row {')).toContain('color: inherit')
    expect(blockOf('.list-row {')).toContain('text-decoration: none')
    expect(blockOf('.card__link {')).toContain('color: inherit')
    expect(blockOf('.card__link {')).toContain('text-decoration: none')
  })

  test('a card is a soft shape, rounded like the look asks', () => {
    const block = blockOf('.card {')
    expect(block).toContain('border-radius: var(--radius-card)')
    expect(block).toContain('background: var(--soft)')
  })

  // Issue #357, slice 2: a document's row is the common list row — its icon
  // tile on sky, and Open on the right in the link color, for what opens
  // (doc/gui/photos.md, "Documents").
  test("a document row's icon tile sits on sky, and its Open takes the link color", () => {
    expect(blockOf('.doc-row__thumb {')).toContain('background: var(--sky)')
    expect(blockOf('.doc-row__value {')).toContain('color: var(--link)')
  })
})

// Issue #357, slice 3: Home against the approved prototype
describe('Home against the prototype', () => {
  test('the may-be-overdue title is at the card-title size', () => {
    expect(blockOf('.may-be-overdue__text h2 {')).toContain('font-size: var(--text-card-title)')
  })

  test("a Do next card's Log work takes the free width beside Set aside", () => {
    expect(blockOf('.do-next__log {')).toContain('flex: 1')
  })

  test('"See N more overdue" is full width', () => {
    expect(blockOf('.do-next__more {')).toContain('width: 100%')
  })

  test("Can't do yet tiles sit up to three on one row on a phone too", () => {
    expect(blockOf('.tiles {')).toContain('grid-template-columns: repeat(3, minmax(0, 1fr))')
    const phone = mediaBlocks('@media (max-width: 1023px)')
    expect(phone.some(b => /\.tiles\s*\{[^}]*repeat\(2/.test(b))).toBe(false)
  })

  test('on a phone the period switch sits left of the Late tasks checkbox', () => {
    const phone = mediaBlocks('@media (max-width: 1023px)')
    expect(phone.some(b => /\.coming-up__choices\s*\{[^}]*flex-direction:\s*row-reverse/.test(b))).toBe(true)
  })
})

// Issue #357, slice 4: the task page against the approved prototype
describe('the task page against the prototype', () => {
  test("the set-aside note takes its reason's color, as Home's tiles", () => {
    expect(blockOf('.set-aside-note {')).not.toContain('background')
    expect(blockOf('.set-aside-note--professional {')).toContain('background: var(--sky)')
    expect(blockOf('.set-aside-note--part {')).toContain('background: var(--peach)')
    expect(blockOf('.set-aside-note--moment {')).toContain('background: var(--leaf)')
    expect(blockOf('.set-aside-note--other {')).toContain('background: var(--mint)')
  })

  test("the note's buttons sit on the page color, visible on the note", () => {
    expect(blockOf('.set-aside-note .button {')).toContain('background: var(--bg)')
  })

  test('on a phone the task page columns are the full width of the page', () => {
    const phone = mediaBlocks('@media (max-width: 1023px)')
    expect(phone.some(b => /\.task-main,\s*\.task-side\s*\{[^}]*align-self:\s*stretch/.test(b))).toBe(true)
  })
})

describe('the page top bar of the new look', () => {
  test('Back is a touch target of 44 px at least', () => {
    const block = blockOf('.topbar__back {')
    const minHeight = /min-height:\s*(\d+)px/.exec(block)
    expect(minHeight, 'min-height').not.toBeNull()
    expect(Number(minHeight![1])).toBeGreaterThanOrEqual(44)
  })
})

describe('the form dialog and the confirm of the new look', () => {
  test('a dialog is a rounded shape of the page color', () => {
    const block = blockOf('.dialog {')
    expect(block).toContain('border-radius: var(--radius-card)')
    expect(block).toContain('background: var(--bg)')
  })

  test('on a computer the dialog is centered and narrow', () => {
    expect(blockOf('.dialog {')).toMatch(/width:\s*min\(\d+px,\s*100%\)/)
  })

  test('on a phone the form is a full-screen sheet, at the one breakpoint of the layout', () => {
    const phone = mediaBlocks('@media (max-width: 1023px)')
    expect(phone.some(b => /\.dialog--sheet\s*\{[^}]*width:\s*100%/.test(b))).toBe(true)
    expect(phone.some(b => /\.dialog--sheet\s*\{[^}]*height:\s*100dvh/.test(b))).toBe(true)
  })

  test('the body scrolls, so Save stays in view', () => {
    expect(blockOf('.dialog__body {')).toContain('overflow-y: auto')
  })
})

describe('the loading and failed states of the new look', () => {
  test('the grey shapes of a loading page are soft rounded shapes', () => {
    const block = blockOf('.skeleton {')
    expect(block).toContain('background: var(--soft)')
    expect(block).toContain('border-radius: var(--radius-card)')
  })

  test('the title of a loading page takes the page title size', () => {
    expect(blockOf('.page-loading__title {')).toContain('font-size: var(--text-page-title)')
  })
})
