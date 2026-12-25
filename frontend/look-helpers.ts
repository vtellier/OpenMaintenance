// What the tests of the look share (look.test.ts, parts.test.ts): reading
// src/style.css, the single source the app is built from, and the WCAG
// contrast of two of its colors.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect } from 'vitest'

export const css = readFileSync(path.join(__dirname, 'src', 'style.css'), 'utf8')

// What sits between the brace at `open` and the one that closes it.
function braced(open: number): { body: string; end: number } {
  let depth = 1
  let i = open + 1
  while (depth > 0 && i < css.length) {
    if (css[i] === '{') depth++
    else if (css[i] === '}') depth--
    i++
  }
  return { body: css.slice(open + 1, i - 1), end: i }
}

/**
 * The block of one selector, braces matched. The selector is given with its
 * opening brace where a variant could be taken for the base class; the brace
 * then requires the rule's own opening brace, where a bare selector also
 * accepts the comma of a shared list. An occurrence counts only where the
 * selector is a whole member of a selector list: a bare indexOf would take
 * the first textual occurrence, e.g. the `.text-late` of
 * `.task-timing.text-late,`.
 */
export function blockOf(selector: string): string {
  const hadBrace = /\{\s*$/.test(selector)
  const needle = selector.replace(/\s*\{\s*$/, '')
  let start = -1
  let from = 0
  for (;;) {
    const at = css.indexOf(needle, from)
    if (at < 0) break
    from = at + needle.length
    if (!beginsMember(at)) continue
    let i = at + needle.length
    while (i < css.length && /\s/.test(css[i])) i++
    if (css[i] === '{' || (!hadBrace && css[i] === ',')) {
      start = at
      break
    }
  }
  expect(start, `selector ${selector}`).toBeGreaterThanOrEqual(0)
  return braced(css.indexOf('{', start + needle.length)).body
}

// Whether the text at `at` begins a member of a selector list: only
// whitespace and comments between it and the previous rule's closing brace,
// an at-rule's opening brace, a comma, or the start of the sheet.
function beginsMember(at: number): boolean {
  let i = at - 1
  for (;;) {
    while (i >= 0 && /\s/.test(css[i])) i--
    if (i > 0 && css[i] === '/' && css[i - 1] === '*') {
      i = css.lastIndexOf('/*', i - 1) - 1
      continue
    }
    break
  }
  return i < 0 || css[i] === '}' || css[i] === '{' || css[i] === ','
}

/** The blocks of a media query: several can share one, so all are returned. */
export function mediaBlocks(query: string): string[] {
  const blocks: string[] = []
  let from = 0
  for (;;) {
    const start = css.indexOf(query, from)
    if (start < 0) break
    const { body, end } = braced(css.indexOf('{', start))
    blocks.push(body)
    from = end
  }
  expect(blocks.length, `media query ${query}`).toBeGreaterThan(0)
  return blocks
}

/** The custom properties a block declares. */
export function tokensOf(selector: string): Record<string, string> {
  const tokens: Record<string, string> = {}
  for (const m of blockOf(selector).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    tokens[m[1]] = m[2].trim()
  }
  return tokens
}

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

/** The contrast ratio of two '#rrggbb' colors. */
export function contrast(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}
