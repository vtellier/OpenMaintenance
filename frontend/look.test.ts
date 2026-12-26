// The look of the new shell (doc/gui/design.md, "Look"): the color tokens in
// light and dark, and the contrast the spec requires of them. The tokens live
// in src/style.css, the single source the app is built from; this test reads
// that file, so a token cannot drift from the spec table or lose its contrast
// without failing here.
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { blockOf, contrast, css, tokensOf } from './look-helpers'

const dark = tokensOf(':root, [data-theme="dark"]')
const light = tokensOf('[data-theme="light"]')

// doc/gui/design.md, "Colors": token → light → dark. `on-coral` is the text
// the spec gives for coral ("Its text is #2b0f07").
const SPEC: Record<string, { light: string; dark: string }> = {
  bg: { light: '#ffffff', dark: '#0c1d24' },
  soft: { light: '#f3f7f7', dark: '#152d36' },
  mint: { light: '#e3f0f0', dark: '#1f3f4a' },
  line: { light: '#dbe6e7', dark: '#274550' },
  ink: { light: '#12303a', dark: '#eaf4f5' },
  muted: { light: '#4d6670', dark: '#a3bcc3' },
  link: { light: '#0d4b5e', dark: '#8fd3df' },
  deep: { light: '#0d4b5e', dark: '#0a3543' },
  coral: { light: '#ff7a59', dark: '#ff7a59' },
  'on-coral': { light: '#2b0f07', dark: '#2b0f07' },
  late: { light: '#a8330f', dark: '#ffab90' },
  warning: { light: '#9a4a08', dark: '#ffb877' },
  peach: { light: '#f9d9b8', dark: '#573a20' },
  sky: { light: '#cfe3f3', dark: '#1d3f56' },
  leaf: { light: '#dcebd2', dark: '#2c4527' },
  dot: { light: '#1c7f93', dark: '#6cc7d6' },
  // Issue #361, answer 1: the tick of Home's green Do next message, on leaf.
  done: { light: '#2b7a3d', dark: '#8fd99a' },
}

describe('the color tokens of the look', () => {
  test('every token of the spec table is declared in light and dark, with its value', () => {
    for (const [name, values] of Object.entries(SPEC)) {
      expect(light[`--${name}`], `--${name} light`).toBe(values.light)
      expect(dark[`--${name}`], `--${name} dark`).toBe(values.dark)
    }
  })

  // The palette the screens were built on before the new look: its variables
  // stay as aliases of the new tokens, so a present page cannot drift back to
  // the amber accent or the neutral greys (review of #319).
  test('the old palette variables are aliases of the new tokens', () => {
    for (const theme of [light, dark]) {
      expect(theme['--fg']).toBe('var(--ink)')
      expect(theme['--border']).toBe('var(--line)')
      expect(theme['--border-hover']).toBe('var(--muted)')
      expect(theme['--card']).toBe('var(--soft)')
      expect(theme['--card-hover']).toBe('var(--mint)')
      expect(theme['--accent']).toBe('var(--link)')
      expect(theme['--accent-dim']).toBe('var(--mint)')
      expect(theme['--accent-hover']).toBe('var(--line)')
    }
  })

  // The status colors of the present screens (review of #319): late for what
  // is overdue, warning for due soon and may be overdue, muted for OK — the
  // spec's tokens, never a hardcoded value that can fail the contrast the
  // spec requires. The old hour-meter banner's stale colors went with the
  // banner itself (#325 slice 2): Home's Hour meters block shows the age of
  // a reading in the muted text.
  test('the status colors name the tokens of the spec', () => {
    const statuses: [string, string][] = [
      ['.due-indicator--overdue', 'var(--late)'],
      ['.due-indicator--incomplete', 'var(--warning)'],
      ['.due-indicator--due-soon', 'var(--warning)'],
      ['.due-indicator--ok', 'var(--muted)'],
      // Home's Tasks that may be overdue block: its warning sign (#325 slice 2).
      ['.may-be-overdue > svg', 'var(--warning)'],
      ['.text-late', 'var(--late)'],
      ['.text-warning', 'var(--warning)'],
      ['.text-muted', 'var(--muted)'],
      ['.second-factor-warning', 'var(--warning)'],
      ['.flash--warning', 'var(--warning)'],
    ]
    for (const [selector, token] of statuses) {
      const block = blockOf(selector)
      expect(block, selector).toContain(`color: ${token}`)
      expect(block, selector).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
      expect(block, selector).not.toMatch(/rgba?\(/)
    }
  })

  // Text pairs the spec's table implies: what each token is "For" sets the
  // background its text sits on. 4.5:1 or more, in both themes.
  const textPairs: [string, string][] = [
    ['ink', 'bg'],
    ['ink', 'soft'],
    ['ink', 'mint'],
    ['ink', 'peach'],
    ['ink', 'sky'],
    ['ink', 'leaf'],
    ['muted', 'bg'],
    ['muted', 'soft'],
    ['muted', 'mint'],
    ['link', 'bg'],
    ['link', 'soft'],
    ['link', 'mint'],
    ['on-coral', 'coral'],
    ['late', 'bg'],
    ['late', 'soft'],
    ['warning', 'bg'],
    ['warning', 'soft'],
    ['warning', 'peach'],
    // The pairs the parts actually put on screen (review of #319): the
    // message's text (the page's color on the ink), the confirm's Delete
    // (the page's color on the late red), a disabled button's label (the
    // muted text on the line).
    ['bg', 'ink'],
    ['bg', 'late'],
    ['muted', 'line'],
  ]

  test.each(textPairs)('text %s on %s keeps 4.5:1 in both themes', (fg, bg) => {
    for (const theme of [light, dark]) {
      const ratio = contrast(theme[`--${fg}`], theme[`--${bg}`])
      expect(ratio, `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  // Icons and outlines: 3:1. The timeline's dot sits on the timeline (soft)
  // and on the page (bg). Issue #361, answer 1: the tick of Home's green Do
  // next message sits on leaf (contrast 4.26 light and 6.32 dark).
  const iconPairs: [string, string][] = [
    ['dot', 'soft'],
    ['dot', 'bg'],
    ['done', 'leaf'],
  ]

  test.each(iconPairs)('icon %s on %s keeps 3:1 in both themes', (fg, bg) => {
    for (const theme of [light, dark]) {
      const ratio = contrast(theme[`--${fg}`], theme[`--${bg}`])
      expect(ratio, `${fg} on ${bg}`).toBeGreaterThanOrEqual(3)
    }
  })

  // Issue #357, slice 2: the dashed outline of "Add a photo" keeps the 3:1
  // design.md asks of outlines, on the page's background, in both themes.
  test('the dashed outline of Add a photo keeps 3:1 on the page in both themes', () => {
    expect(blockOf('.photo-add {')).toContain('border: 2px dashed var(--muted)')
    for (const theme of [light, dark]) {
      expect(contrast(theme['--muted'], theme['--bg'])).toBeGreaterThanOrEqual(3)
    }
  })

  // Issue #357, slice 5: a field's or select's outline was var(--border)
  // (--line), far under the 3:1 design.md asks of every outline; it is
  // --muted now. The outline sits against the field's background (--card,
  // which is --soft) and the page (--bg), in both themes.
  test('a form field keeps a visible outline — 3:1 on its background and the page, in both themes', () => {
    expect(blockOf('.form-field input')).toContain('border: 1px solid var(--muted)')
    for (const theme of [light, dark]) {
      expect(contrast(theme['--muted'], theme['--soft'])).toBeGreaterThanOrEqual(3)
      expect(contrast(theme['--muted'], theme['--bg'])).toBeGreaterThanOrEqual(3)
    }
  })

  test('the Log work filter keeps a visible outline — 3:1 on its background and the page, in both themes', () => {
    expect(blockOf('.log-work__filter {')).toContain('border: 1px solid var(--muted)')
    for (const theme of [light, dark]) {
      expect(contrast(theme['--muted'], theme['--soft'])).toBeGreaterThanOrEqual(3)
      expect(contrast(theme['--muted'], theme['--bg'])).toBeGreaterThanOrEqual(3)
    }
  })

  // Issue #357, review: the Search page's field and a dialog's link field
  // kept the faint --border (--line) outline although design.md asks 3:1 of
  // every field's outline; they are --muted now, like the form fields.
  test('the Search page field keeps a visible outline — 3:1 on the page, in both themes', () => {
    expect(blockOf('.search-page__field {')).toContain('border: 1px solid var(--muted)')
    for (const theme of [light, dark]) {
      expect(contrast(theme['--muted'], theme['--bg'])).toBeGreaterThanOrEqual(3)
    }
  })

  test("a dialog's link field keeps a visible outline — 3:1 on its background and the page, in both themes", () => {
    expect(blockOf('.link-field input {')).toContain('border: 1px solid var(--muted)')
    for (const theme of [light, dark]) {
      expect(contrast(theme['--muted'], theme['--soft'])).toBeGreaterThanOrEqual(3)
      expect(contrast(theme['--muted'], theme['--bg'])).toBeGreaterThanOrEqual(3)
    }
  })
})

// doc/gui/design.md, "Type, shape and pictures": the type scale and the
// rounded shapes, as tokens the parts of the new shell name. They sit in the
// standalone :root block, theme-independent.
const root = tokensOf(':root {')

describe('the type scale and shapes of the look', () => {
  test('the base text is Figtree at 16px, the text size of the spec', () => {
    expect(blockOf(':root {')).toMatch(/font:\s*16px\/[\d.]+\s+'Figtree'/)
  })

  // Issue #361, answer 7: the app's base line height is 1.45, the
  // prototype's, in place of 1.6 (doc/gui/design.md, "Type, shape and
  // pictures"). Texts with their own line height keep it.
  test('the base line height is 1.45, the prototype\'s', () => {
    expect(blockOf(':root {')).toMatch(/font:\s*16px\/1\.45\s+'Figtree'/)
  })

  test('the type scale matches the spec', () => {
    expect(root['--text-page-title']).toBe('30px')
    expect(root['--text-section-title']).toBe('21px')
    expect(root['--text-card-title']).toBe('16px')
    expect(root['--text-body']).toBe('16px')
    expect(root['--text-secondary']).toBe('14px')
  })

  test('no text token is smaller than 12px', () => {
    for (const [name, value] of Object.entries(root)) {
      if (!name.startsWith('--text-')) continue
      expect(parseFloat(value), name).toBeGreaterThanOrEqual(12)
    }
  })

  test('the shapes match the spec', () => {
    expect(root['--radius-card']).toBe('22px')
    // Fully round: 999px clamps to half the button's height, whatever it is.
    expect(root['--radius-button']).toBe('999px')
    expect(root['--radius-picture']).toBe('14px')
  })
})

// Review of #319, findings 9 to 11: one focus outline for everything, the
// sizes of the spec on the present screens too, and the bottom tabs clear
// of the phone's home indicator.
describe('the focus, the sizes and the tabs of the look', () => {
  test('one global :focus-visible rule paints the coral outline', () => {
    expect(css).toMatch(/^:focus-visible \{\n  outline: 3px solid var\(--coral\);\n  outline-offset: 2px;\n\}/m)
    // No part keeps its own outline rule beside the global one.
    for (const selector of [
      '.button:focus-visible',
      '.icon-button:focus-visible',
      '.message__undo:focus-visible',
      '.list-row:focus-visible',
      '.card__link:focus-visible',
      '.topbar__back:focus-visible',
    ]) {
      expect(css, selector).not.toContain(selector)
    }
  })

  test('a page title is the 30px of the spec', () => {
    for (const selector of ['.page h1', '.not-found h1']) {
      expect(blockOf(selector), selector).toContain('font-size: var(--text-page-title)')
    }
  })

  // Issue #357, slice 5: the page title keeps the prototype's tight leading,
  // so it sits close to what it introduces (doc/gui/design.md, "Type, shape
  // and pictures").
  test('a page title keeps the tight leading of the prototype', () => {
    expect(blockOf('.page h1')).toContain('line-height: 1.1')
  })

  // Issue #357, review: an equipment's notes keep the muted color but take
  // the body's 16 px, as the prototype draws them, not the secondary 14 px
  // (doc/gui/equipments.md).
  test('an equipment\'s notes are muted text at the body size', () => {
    const notes = blockOf('.equipment-notes {')
    expect(notes).toContain('color: var(--muted)')
    expect(notes).toContain('font-size: var(--text-body)')
  })

  test('a button is at least 44px high', () => {
    expect(blockOf('.button {')).toContain('min-height: 44px')
  })

  test('no screen text is smaller than 12px', () => {
    // The report sheet keeps its own print type (doc/gui/report.md allows
    // no printed text under 10px), so its rules are left out of the scan.
    const screen = css.replace(/[^{}]*\.report-doc[^{]*\{[^}]*\}/g, '')
    for (const m of screen.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)) {
      expect(parseFloat(m[1]), m[0]).toBeGreaterThanOrEqual(12)
    }
  })

  test('the bottom tabs leave room for the home indicator', () => {
    expect(blockOf('.navbar-mobile')).toContain('env(safe-area-inset-bottom)')
  })
})

// Review of #320, finding 7: the viewer stays dark in both themes
// (doc/gui/photos.md, "Viewer"), so its colors are tokens scoped to it,
// declared once on its root — and every use names a token, never a raw hex
// that duplicates a theme's token.
describe('the viewer\'s colors', () => {
  const uses: [string, string, string][] = [
    ['.photo-viewer {', 'background', 'var(--viewer-bg)'],
    ['.photo-viewer {', 'color', 'var(--viewer-ink)'],
    ['.photo-viewer__position {', 'color', 'var(--viewer-muted)'],
    ['.photo-viewer__nav-button {', 'background', 'var(--viewer-button-bg)'],
    ['.photo-viewer__nav-button {', 'color', 'var(--viewer-button-ink)'],
  ]

  test('every color use names a viewer token, never a raw hex', () => {
    for (const [selector, prop, token] of uses) {
      const block = blockOf(selector)
      expect(block, `${selector} ${prop}`).toContain(`${prop}: ${token}`)
      expect(block, `${selector} ${prop}`).not.toMatch(new RegExp(`${prop}:\\s*#[0-9a-fA-F]{3,8}\\b`))
    }
  })

  test('the viewer declares its tokens, and its texts keep 4.5:1 on their backgrounds', () => {
    const viewer = tokensOf('.photo-viewer {')
    for (const name of ['--viewer-bg', '--viewer-ink', '--viewer-muted', '--viewer-button-bg', '--viewer-button-ink']) {
      expect(viewer[name], name).toMatch(/^#[0-9a-fA-F]{6}$/)
    }
    expect(contrast(viewer['--viewer-ink'], viewer['--viewer-bg'])).toBeGreaterThanOrEqual(4.5)
    expect(contrast(viewer['--viewer-button-ink'], viewer['--viewer-button-bg'])).toBeGreaterThanOrEqual(4.5)
  })
})

// Review of #320: the grid's tiles and the viewer's buttons take the radius
// tokens (doc/gui/design.md, "Look"), never a radius of their own.
describe('the shapes of the photos', () => {
  test.each([
    ['.photo-thumb {', 'var(--radius-picture)'],
    ['.photo-add {', 'var(--radius-picture)'],
    ['.photo-viewer__nav-button {', 'var(--radius-button)'],
  ])('%s is rounded by a token', (selector, token) => {
    expect(blockOf(selector)).toContain(`border-radius: ${token}`)
  })
})

// Review of #319, findings 3 and 13: red means late and the Delete of its
// confirm dialog, nothing else; an icon's flex rule lives in the
// stylesheet, not in an inline style.
describe('the red and the icons of the look', () => {
  const read = (p: string) => readFileSync(path.join(__dirname, 'src', p), 'utf8')

  test('no red button outside a confirm dialog', () => {
    // The leave question's Leave discards changes; it is not a delete.
    expect(read('components/LeaveWithoutSaving.tsx')).not.toContain('button--danger')
    // The Del of a task row opens the confirm; it is not red itself. A
    // history row carries no Del since #324 and #356 slice 3.
    expect(read('pages/EquipmentDetailPage.tsx')).not.toContain('button--danger')
  })

  test("an icon's flex rule lives in the stylesheet", () => {
    expect(blockOf('.icon {')).toContain('flex: none')
  })
})

// Review of #324, finding 1: the History rows take the type sizes of the
// spec as tokens (doc/gui/design.md, "Type, shape and pictures": card title
// 16 px, secondary text 14 px, section title 21 px), never a raw px, and the
// check mark of a row without a photo sits on the mint square of the
// prototype, a picture's rounded shape in a list. The rows are shared with
// an equipment's Done before since #356 slice 3, so their rules are not
// scoped to the History page.
describe('the History rows of the look', () => {
  test.each([
    ['.history-year h2 {', 'var(--text-section-title)'],
    ['.history-item__title {', 'var(--text-card-title)'],
    ['.history-item__subtitle {', 'var(--text-secondary)'],
    ['.history-item__reading {', 'var(--text-secondary)'],
    ['.history-item__date {', 'var(--text-secondary)'],
    ['.form-field__text {', 'var(--text-secondary)'],
  ])('%s takes its size from the token %s', (selector, token) => {
    expect(blockOf(selector), selector).toContain(`font-size: ${token}`)
  })

  test('the place and who did it columns take the secondary size too', () => {
    expect(blockOf('.history-item__place')).toContain('font-size: var(--text-secondary)')
  })

  test('the check mark of a row without a photo sits on a mint square', () => {
    expect(blockOf('.history-item__thumb {')).toContain('background: var(--mint)')
  })

  test('the row picture takes the rounded shape of a picture in a list', () => {
    expect(blockOf('.history-item__thumb {')).toContain('border-radius: var(--radius-picture)')
  })
})

// Issue #327, slice 2: the sign-in and report pages take the new look — the
// card's rounded shape and the button system of design.md ("Common parts").
describe('the sign-in and report pages of the new look (#327)', () => {
  const read = (p: string) => readFileSync(path.join(__dirname, 'src', p), 'utf8')

  test('the auth card has the 22px radius of the spec', () => {
    expect(blockOf('.auth-card {')).toContain('border-radius: var(--radius-card)')
  })

  test('the sign-in pages name the button system, not the old .btn classes', () => {
    for (const p of ['pages/SignInPage.tsx', 'pages/SetPasswordPage.tsx', 'pages/InvitePage.tsx']) {
      const source = read(p)
      expect(source, p).not.toMatch(/className="btn[ "]/)
      expect(source, p).not.toContain('btn--accent')
    }
  })

  test('the report page names the button system, not the old .btn classes', () => {
    const source = read('pages/EquipmentReportPage.tsx')
    expect(source).not.toMatch(/className="btn[ "]/)
    expect(source).not.toContain('btn--accent')
    expect(source).not.toContain('btn--small')
  })
})

// Issue #327, slice 3: one button system. The old .btn classes are gone from
// every screen and from the stylesheet.
describe('the one button system (#327)', () => {
  test('no source and no style rule names the old .btn classes', () => {
    const sources = readdirSync(path.join(__dirname, 'src'), { recursive: true, encoding: 'utf8' })
      .filter(p => /\.(tsx?|css)$/.test(p) && !/\.test\./.test(p))
    for (const p of sources) {
      expect(readFileSync(path.join(__dirname, 'src', p), 'utf8'), p).not.toMatch(/(?<![\w-])btn(?![\w])/)
    }
  })
})

// Issue #327, slice 3, the last pass over every screen (doc/gui/design.md:
// "A button is 44 px high at least", "Text has a contrast of 4.5:1 or more").
describe('the last pass (#327)', () => {
  test('a choice of the segmented picker is 44px high', () => {
    expect(blockOf('.seg button {')).toContain('min-height: 44px')
  })

  test('a placeholder takes the muted text, which keeps its contrast, not the browser grey', () => {
    expect(blockOf('::placeholder {')).toContain('color: var(--muted)')
  })
})
