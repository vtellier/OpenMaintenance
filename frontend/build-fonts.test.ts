// The fonts ship with the app (#230): the built index.html and stylesheets
// name no external origin (no Google Fonts, no CDN), and the woff2 files the
// stylesheet declares are emitted next to them.
// Figtree replaces Inter with the new look (#319, doc/gui/design.md).
// The test builds the app into a throwaway directory and reads the output.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { build } from 'vite'
import { afterAll, beforeAll, expect, test } from 'vitest'

let outDir: string
let html: string
let css: string
let fonts: string[]

beforeAll(async () => {
  outDir = mkdtempSync(path.join(tmpdir(), 'om-build-fonts-'))
  await build({ logLevel: 'silent', build: { outDir, emptyOutDir: true } })
  html = readFileSync(path.join(outDir, 'index.html'), 'utf8')
  const assets = readdirSync(path.join(outDir, 'assets'))
  css = assets
    .filter(f => f.endsWith('.css'))
    .map(f => readFileSync(path.join(outDir, 'assets', f), 'utf8'))
    .join('\n')
  fonts = assets.filter(f => f.endsWith('.woff2'))
}, 120_000)

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true })
})

// An absolute URL, or a protocol-relative one (//host/...).
const externalUrl = /(?:https?:)?\/\/[a-z0-9-]+\.[a-z]/i

test('the built index.html references no external origin', () => {
  expect(html).not.toMatch(externalUrl)
})

test('the built stylesheets reference no external origin', () => {
  expect(css).not.toBe('')
  expect(css).not.toMatch(externalUrl)
})

test('Figtree and JetBrains Mono are emitted as woff2, Latin and Latin Extended', () => {
  for (const family of ['figtree', 'jetbrains-mono']) {
    for (const subset of ['latin', 'latin-ext']) {
      expect(fonts.some(f => f.startsWith(`${family}-${subset}-`)), `${family} ${subset}`).toBe(true)
    }
  }
  for (const f of fonts) {
    // woff2 files start with the bytes "wOF2".
    expect(readFileSync(path.join(outDir, 'assets', f)).subarray(0, 4).toString('latin1'), f).toBe('wOF2')
    expect(css, f).toContain(f)
  }
})

test('every @font-face swaps the fallback font in', () => {
  const faces = css.match(/@font-face\s*{[^}]*}/g) ?? []
  expect(faces.length).toBeGreaterThan(0)
  for (const face of faces) expect(face).toMatch(/font-display:\s*swap/)
})
