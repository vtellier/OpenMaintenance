// The common parts of the new look (doc/gui/design.md, "Common parts"): the
// rules the spec states for the parts, read from src/style.css, the single
// source the app is built from — the same way look.test.ts pins the tokens.
// The parts are additive next to the present classes: the slices that adapt
// the screens switch to them, and the present pages keep working meanwhile.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'

const css = readFileSync(path.join(__dirname, 'src', 'style.css'), 'utf8')

// The block of one selector, up to its closing brace (these blocks hold no
// nested rules). The selector is given with its opening brace, so a variant
// is not confused with the base class.
function blockOf(selector: string): string {
  const start = css.indexOf(selector)
  expect(start, `selector ${selector}`).toBeGreaterThanOrEqual(0)
  const open = css.indexOf('{', start)
  const close = css.indexOf('}', open)
  return css.slice(open + 1, close)
}

// The blocks of a media query, braces matched (they hold nested rules).
// Several blocks can share one query, so all of them are returned.
function mediaBlocks(query: string): string[] {
  const blocks: string[] = []
  let from = 0
  for (;;) {
    const start = css.indexOf(query, from)
    if (start < 0) break
    const open = css.indexOf('{', start)
    let depth = 1
    let i = open + 1
    while (depth > 0 && i < css.length) {
      if (css[i] === '{') depth++
      else if (css[i] === '}') depth--
      i++
    }
    blocks.push(css.slice(open + 1, i - 1))
    from = i
  }
  expect(blocks.length, `media query ${query}`).toBeGreaterThan(0)
  return blocks
}

function tokensOf(selector: string): Record<string, string> {
  const tokens: Record<string, string> = {}
  for (const m of blockOf(selector).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    tokens[m[1]] = m[2].trim()
  }
  return tokens
}

const dark = tokensOf(':root, [data-theme="dark"]')
const light = tokensOf('[data-theme="light"]')

// The same contrast computation as look.test.ts, duplicated so each test
// file stays standalone.
function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  const channel = (v: number) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  }
  const r = channel((n >> 16) & 0xff)
  const g = channel((n >> 8) & 0xff)
  const b = channel(n & 0xff)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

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

  test('the parts show a visible focus outline in coral', () => {
    expect(css).toMatch(/\.button:focus-visible[^{]*\{[^}]*outline:\s*3px solid var\(--coral\)/)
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
