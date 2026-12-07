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

let n = 0
function check(fixture: string, waivers: string) {
  const waiversFile = path.join(tmp, `waivers-${n++}.txt`)
  writeFileSync(waiversFile, waivers)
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
    const r = check('audit-finding.json', header + waiveBoth)
    expect(r.code).toBe(0)
    expect(r.stdout).toContain('GHSA-35jh-r3h4-6jhm')
    expect(r.stdout).toContain('waived')
  })

  test('waiving only one of two high advisories still fails on the other', () => {
    const r = check('audit-finding.json', 'GHSA-35jh-r3h4-6jhm 2026-12-08 no fixed version yet\n')
    expect(r.code).toBe(1)
    expect(r.stderr).toContain('GHSA-r5fr-rjxr-66jc')
    expect(r.stderr).not.toContain('GHSA-35jh-r3h4-6jhm')
  })

  test.each([
    ['no reason', 'GHSA-35jh-r3h4-6jhm 2026-12-08\n', 'line 1', 'reason'],
    ['a bad date', '\nGHSA-35jh-r3h4-6jhm yesterday because\n', 'line 2', 'date'],
    ['an unknown id', 'CVE-2021-23337 2026-12-08 because\n', 'line 1', 'advisory ID'],
  ])('a waiver line with %s fails', (_name, waivers, line, what) => {
    const r = check('audit-clean.json', waivers)
    expect(r.code).toBe(1)
    expect(r.stderr).toContain(line)
    expect(r.stderr).toContain(what)
  })

  test('a malformed waiver fails even when the other waivers cover every finding', () => {
    const r = check('audit-finding.json', waiveBoth + 'GHSA-35jh-r3h4-6jhm\n')
    expect(r.code).toBe(1)
    expect(r.stderr).toContain('line 3')
  })

  test.each(['audit-not-json.txt', 'audit-empty.json'])('output that is not audit JSON (%s) fails', fixture => {
    const r = check(fixture, '')
    expect(r.code).toBe(1)
    expect(r.stderr).toContain('pnpm audit output')
  })
})
