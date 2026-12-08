// The frontend dependency check (#232): scripts/audit-check.mjs reads the JSON
// of `pnpm audit --prod --json`, skips the advisories that
// .github/vulnerability-waivers.txt waives, and fails on any other advisory
// at high severity or above. Each test runs the script on a recorded output
// (scripts/testdata/): audit-finding.json is the real output for lodash 4.17.20
// (two high and two moderate advisories), audit-clean.json the real output for
// this project's own dependencies.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, test } from 'vitest'

const frontendDir = path.dirname(fileURLToPath(import.meta.url))
const script = path.join(frontendDir, 'scripts', 'audit-check.mjs')
const tmp = mkdtempSync(path.join(tmpdir(), 'audit-check-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

// Waiver files shared with backend/cmd/vulncheck/main_test.go, so the two
// parsers accept and reject the same lines. A "@" prefix names one of them.
const shared = (name: string) => '@' + path.join(frontendDir, '..', '.github', 'testdata', name)

let n = 0
function check(fixture: string, waivers: string) {
  let waiversFile = path.join(tmp, `waivers-${n++}.txt`)
  if (waivers.startsWith('@')) waiversFile = waivers.slice(1)
  else writeFileSync(waiversFile, waivers)
  const r = spawnSync(
    process.execPath,
    [script, '--input', path.join(frontendDir, 'scripts', 'testdata', fixture), '--waivers', waiversFile],
    { encoding: 'utf8' },
  )
  return { code: r.status, stdout: r.stdout, stderr: r.stderr }
}

const header = '# a comment\n\n'
const waiveBoth =
  'GHSA-35jh-r3h4-6jhm 2026-12-08 no fixed version yet\nGHSA-r5fr-rjxr-66jc 2026-12-08 no fixed version yet\n'

describe('audit-check', () => {
  test('a clean run passes', () => {
    const r = check('audit-clean.json', '')
    expect(r.code).toBe(0)
    expect(r.stdout).toContain('no high or critical vulnerabilities')
  })

  test('a high finding fails and names its advisories', () => {
    const r = check('audit-finding.json', header)
    expect(r.code).toBe(1)
    expect(r.stderr).toContain('GHSA-35jh-r3h4-6jhm')
    expect(r.stderr).toContain('GHSA-r5fr-rjxr-66jc')
    expect(r.stderr).toContain('lodash')
  })

  test('moderate findings alone pass: the threshold is high', () => {
    const r = check('audit-moderate-only.json', '')
    expect(r.code).toBe(0)
  })

  test('waiving every high advisory passes', () => {
    const r = check('audit-finding-nofix.json', header + waiveBoth)
    expect(r.code).toBe(0)
    expect(r.stdout).toContain('GHSA-35jh-r3h4-6jhm')
    expect(r.stdout).toContain('waived')
  })

  test('a waived advisory that has a fixed version fails: remove the waiver', () => {
    const r = check('audit-finding.json', header + waiveBoth)
    expect(r.code).toBe(1)
    expect(r.stderr).toContain('GHSA-35jh-r3h4-6jhm')
    expect(r.stderr).toContain('>=4.17.21')
    expect(r.stderr).toContain('remove the waiver')
  })

  test('the shared valid waivers file parses and waives one of the two', () => {
    const r = check('audit-finding-nofix.json', shared('waivers-valid.txt'))
    expect(r.code).toBe(1)
    expect(r.stderr).toContain('GHSA-r5fr-rjxr-66jc')
    expect(r.stdout).toContain('GHSA-35jh-r3h4-6jhm waived')
  })

  test('waiving only one of two high advisories still fails on the other', () => {
    const r = check('audit-finding-nofix.json', 'GHSA-35jh-r3h4-6jhm 2026-12-08 no fixed version yet\n')
    expect(r.code).toBe(1)
    expect(r.stderr).toContain('GHSA-r5fr-rjxr-66jc')
    expect(r.stderr).not.toContain('GHSA-35jh-r3h4-6jhm')
  })

  test.each([
    ['no reason', shared('waivers-no-reason.txt'), 'line 1', 'reason'],
    ['a bad date', shared('waivers-bad-date.txt'), 'line 2', 'date'],
    ['an unknown id', shared('waivers-unknown-id.txt'), 'line 1', 'advisory ID'],
  ])('a waiver line with %s fails', (_name, waivers, line, what) => {
    const r = check('audit-clean.json', waivers)
    expect(r.code).toBe(1)
    expect(r.stderr).toContain(line)
    expect(r.stderr).toContain(what)
  })

  test('a malformed waiver fails even when the other waivers cover every finding', () => {
    const r = check('audit-finding.json', shared('waivers-malformed-second.txt'))
    expect(r.code).toBe(1)
    expect(r.stderr).toContain('line 2')
  })

  test.each(['audit-not-json.txt', 'audit-empty.json'])('output that is not audit JSON (%s) fails', fixture => {
    const r = check(fixture, '')
    expect(r.code).toBe(1)
    expect(r.stderr).toContain('pnpm audit output')
  })
})
