import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, test } from 'vitest'

const frontendDir = path.dirname(fileURLToPath(import.meta.url))
const script = path.join(frontendDir, 'scripts', 'check-translations.mjs')
const tmp = mkdtempSync(path.join(tmpdir(), 'check-translations-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

const header = 'msgid ""\nmsgstr ""\n"Language: fr\\n"\n\n'
const entry = (msgid: string, msgstr: string, flags = '') => `${flags}msgid "${msgid}"\nmsgstr "${msgstr}"\n\n`

let n = 0
function run(locale: string, body: string) {
  const catalog = path.join(tmp, `messages-${n++}.po`)
  writeFileSync(catalog, header + body)
  const r = spawnSync(process.execPath, [script, locale, catalog], { encoding: 'utf8' })
  return { status: r.status, output: r.stdout + r.stderr }
}

const dayPlural = '{count, plural, one {# day} other {# days}}'

describe.each([['French', 'fr'], ['Spanish', 'es']])('the %s catalog', (_, locale) => {
  test('has a translation for every message and every plural has its categories', () => {
    const r = spawnSync(process.execPath, [script, locale], { encoding: 'utf8' })
    expect(r.status, r.stdout + r.stderr).toBe(0)
  })
})

describe('missing translations', () => {
  test('an empty msgstr fails and names the message', () => {
    const r = run('fr', entry('Home', '') + entry('Equipment', 'Équipement'))
    expect(r.status).toBe(1)
    expect(r.output).toContain('"Home"')
    expect(r.output).not.toContain('"Equipment"')
  })

  test('a fuzzy entry counts as missing', () => {
    const r = run('fr', entry('Home', 'Accueil', '#, fuzzy\n'))
    expect(r.status).toBe(1)
    expect(r.output).toContain('"Home"')
  })

  test('a multi-line msgstr is read whole', () => {
    const r = run('fr', 'msgid "Hello"\nmsgstr ""\n"Bonjour "\n"monde"\n\n')
    expect(r.status).toBe(0)
  })

  test('a catalog with every message translated passes', () => {
    const r = run('fr', entry('Home', 'Accueil') + entry('Save', 'Enregistrer'))
    expect(r.status).toBe(0)
  })
})

describe('French plurals', () => {
  test('CLDR French gives one for 0 and 1, other for 2 and many for a million', () => {
    const rules = new Intl.PluralRules('fr')
    expect([0, 1, 2, 1000000].map(count => rules.select(count))).toEqual(['one', 'one', 'other', 'many'])
  })

  test('a plural without many fails', () => {
    const r = run('fr', entry(dayPlural, '{count, plural, one {# jour} other {# jours}}'))
    expect(r.status).toBe(1)
    expect(r.output).toContain('plural without many')
  })

  test('a plural with one, many and other passes', () => {
    const r = run('fr', entry(dayPlural, '{count, plural, one {# jour} many {# de jours} other {# jours}}'))
    expect(r.status).toBe(0)
  })

  test('an exact =0 branch is allowed next to the categories', () => {
    const r = run(
      'fr',
      entry(dayPlural, '{count, plural, =0 {Aucun jour} one {# jour} many {# de jours} other {# jours}}'),
    )
    expect(r.status).toBe(0)
  })

  test('a nested plural without many fails', () => {
    const r = run(
      'fr',
      entry(
        '{gender, select, male {{count, plural, one {# day} other {# days}}} other {x}}',
        '{gender, select, male {{count, plural, one {# jour} other {# jours}}} other {x}}',
      ),
    )
    expect(r.status).toBe(1)
    expect(r.output).toContain('plural without many')
  })
})
