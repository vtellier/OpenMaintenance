// The docs check (#301): scripts/docs-check.mjs fails when a tracked Markdown
// file names a file, a heading, a make target or a pnpm script that does not
// exist. Each test runs the script on a small repository of its own.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, test } from 'vitest'

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'scripts', 'docs-check.mjs')
const tmp = mkdtempSync(path.join(tmpdir(), 'docs-check-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

let n = 0
function check(files: Record<string, string>) {
  const root = path.join(tmp, `repo-${n++}`)
  const all: Record<string, string> = {
    Makefile: 'VERSION := 1\n\nbuild: build-backend\n\nbuild-backend:\n\ttrue\n',
    'frontend/package.json': '{"scripts": {"test": "x", "test:unit": "x"}}',
    ...files,
  }
  for (const [name, content] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    writeFileSync(path.join(root, name), content)
  }
  spawnSync('git', ['init', '-q'], { cwd: root })
  spawnSync('git', ['add', '-A'], { cwd: root })
  const r = spawnSync(process.execPath, [script, '--root', root], { encoding: 'utf8' })
  return { code: r.status, stderr: r.stderr }
}

describe('docs-check', () => {
  test('passes on links, anchors and commands that exist', () => {
    const r = check({
      'README.md': [
        '# Title',
        '## The `file` & its _rules_',
        '## Twice',
        '## Twice',
        '[a](doc/a.md) [b](./doc/a.md#deep-part) [c](#the-file--its-_rules_) [d](#twice-1)',
        '[dir](doc/) [web](https://example.org/x.md) [mail](mailto:a@example.org)',
        'Run `make build` or `pnpm test:unit`, after `pnpm install`.',
      ].join('\n'),
      'doc/a.md': '# A\n\n### Deep part\n\n[up](../README.md)',
    })
    expect(r).toEqual({ code: 0, stderr: '' })
  })

  test.each([
    ['a missing file', '[a](doc/gone.md)', 'README.md:1: doc/gone.md: no such file'],
    ['a missing heading', '[a](#gone)', 'README.md:1: #gone: no such heading'],
    ['a missing reference link', '[a]: ./gone.md', 'README.md:1: ./gone.md: no such file'],
    ['an unknown make target', 'Run `make gone`.', 'README.md:1: make gone: no such target'],
    ['an unknown pnpm script', 'Run `pnpm gone`.', 'README.md:1: pnpm gone: no such script'],
    ['an unknown script in a fenced block', '```bash\ncd frontend && pnpm run gone\n```', 'README.md:2: pnpm run gone: no such script'],
  ])('fails on %s', (_, text, message) => {
    const r = check({ 'README.md': text })
    expect(r.code).toBe(1)
    expect(r.stderr).toContain(message)
  })

  test('ignores commands in prose and links shown as code', () => {
    const r = check({ 'README.md': 'We make changes with pnpm scripts. Write `[a](gone.md)`.' })
    expect(r).toEqual({ code: 0, stderr: '' })
  })

  test('reads a fence opened on a list item, and what follows it', () => {
    const r = check({ 'README.md': '- ```bash\n  pnpm gone\n  ```\n\n## After\n\nTo make it work, see [a](#after).' })
    expect(r.stderr).toBe(
      'README.md:2: pnpm gone: no such script in frontend/package.json\ndocs-check: 1 problem(s)\n',
    )
  })

  test('checks only the links of the session log', () => {
    expect(check({ 'STATUS.md': 'Ran `make gone`.' }).code).toBe(0)
    expect(check({ 'STATUS.md': '[a](gone.md)' }).code).toBe(1)
  })
})
