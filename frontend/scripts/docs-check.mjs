// The docs check (#301): fails when a tracked Markdown file names something
// that does not exist, so a rename cannot leave the docs behind. It checks:
//   - relative links, and their #anchors in Markdown files;
//   - `make <target>` against the Makefile's targets;
//   - `pnpm <script>` and `pnpm run <script>` against frontend/package.json.
// Commands are read in code (backticks and fenced blocks) only, not in prose.
//
// STATUS.md and its archive are a log: what they name was true on the day of
// the entry, so only their links are checked.
//
// Run `make check-docs` from the repo root. Node's standard library only.
// `--root <dir>` checks another repository.
import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const logs = /(^|\/)(STATUS|status-archive)\.md$/
// pnpm's own commands that the docs may name; anything else is a script.
const pnpmBuiltins = new Set(['install', 'i', 'add', 'remove', 'update', 'audit', 'exec', 'dlx', 'why', 'outdated', 'store'])

function trackedMarkdown(root) {
  const r = spawnSync('git', ['ls-files', '-z', '--', '*.md'], { cwd: root, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ls-files: ${r.error?.message ?? r.stderr}`)
  // A deleted but not yet committed file is still listed. A symlink (CLAUDE.md)
  // is skipped: its target is checked where it is.
  return r.stdout
    .split('\0')
    .filter(f => f !== '' && existsSync(path.join(root, f)) && !lstatSync(path.join(root, f)).isSymbolicLink())
}

// Splits a document into its prose lines and its code, both with line numbers.
// Inline code is blanked in the prose, so a link shown as an example is not one.
function parse(text) {
  const prose = []
  const code = []
  let fence = null
  text.split('\n').forEach((line, i) => {
    // A fence can also open on a list item's own line ("- ```bash").
    const mark = line.match(fence ? /^\s*(`{3,}|~{3,})/ : /^\s*(?:(?:[-*+]|\d+[.)])\s+)*(`{3,}|~{3,})/)?.[1]
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) fence = null
      else code.push({ n: i + 1, text: line })
      return
    }
    if (mark) {
      fence = mark
      return
    }
    prose.push({
      n: i + 1,
      raw: line,
      text: line.replace(/(`+)(.+?)\1(?!`)/g, (_, ticks, inner) => {
        code.push({ n: i + 1, text: inner })
        return ticks + ' '.repeat(inner.length) + ticks
      }),
    })
  })
  return { prose, code }
}

// GitHub's heading anchors: lower case, punctuation dropped, spaces to dashes,
// and -1, -2... on a repeated heading.
function anchors(doc) {
  const seen = new Map()
  const found = new Set()
  for (const { raw } of doc.prose) {
    for (const m of raw.matchAll(/<a\s+(?:id|name)="([^"]+)"/g)) found.add(m[1])
    const heading = raw.match(/^#{1,6}\s+(.*?)\s*#*\s*$/)?.[1]
    if (heading === undefined) continue
    const slug = heading
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
      .replace(/ /g, '-')
    const n = seen.get(slug) ?? 0
    seen.set(slug, n + 1)
    found.add(n === 0 ? slug : `${slug}-${n}`)
  }
  return found
}

function main(argv) {
  let root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] === '--root' && argv[i + 1]) root = path.resolve(argv[i + 1])
    else throw new Error(`unknown argument ${argv[i]}`)
  }

  const targets = new Set(
    [...readFileSync(path.join(root, 'Makefile'), 'utf8').matchAll(/^([\w-]+):(?!=)/gm)].map(m => m[1]),
  )
  const scripts = JSON.parse(readFileSync(path.join(root, 'frontend', 'package.json'), 'utf8')).scripts

  const files = trackedMarkdown(root)
  const docs = new Map()
  const load = abs => {
    if (!docs.has(abs)) docs.set(abs, parse(readFileSync(abs, 'utf8')))
    return docs.get(abs)
  }

  const problems = []
  for (const file of files) {
    const abs = path.join(root, file)
    const doc = load(abs)

    for (const { n, text } of doc.prose) {
      const inline = [...text.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)].map(m => m[1])
      const reference = text.match(/^\s*\[[^\]]+\]:\s+<?([^\s>]+)>?/)?.[1]
      for (const link of reference ? [...inline, reference] : inline) {
        if (/^[a-z][a-z0-9+.-]*:/i.test(link) || link.startsWith('//')) continue
        const [target, anchor] = decodeURIComponent(link).split('#')
        const to = target === '' ? abs : path.join(target.startsWith('/') ? root : path.dirname(abs), target)
        if (!existsSync(to)) problems.push(`${file}:${n}: ${link}: no such file`)
        else if (anchor && to.endsWith('.md') && statSync(to).isFile() && !anchors(load(to)).has(anchor))
          problems.push(`${file}:${n}: ${link}: no such heading`)
      }
    }

    if (logs.test(file)) continue
    for (const { n, text } of doc.code) {
      for (const m of text.matchAll(/(?:^|[\s;&|(])make ([a-z][\w-]*)/g))
        if (!targets.has(m[1])) problems.push(`${file}:${n}: make ${m[1]}: no such target in the Makefile`)
      for (const m of text.matchAll(/(?:^|[\s;&|(])pnpm (run )?([a-z][\w:-]*)/g))
        if (!(m[2] in scripts) && (m[1] || !pnpmBuiltins.has(m[2])))
          problems.push(`${file}:${n}: pnpm ${m[1] ?? ''}${m[2]}: no such script in frontend/package.json`)
    }
  }

  for (const p of problems) console.error(p)
  if (problems.length > 0) {
    console.error(`docs-check: ${problems.length} problem(s)`)
    return 1
  }
  console.log(`docs-check: ${files.length} files, no problem found`)
  return 0
}

try {
  process.exitCode = main(process.argv.slice(2))
} catch (e) {
  console.error(`docs-check: ${e.message}`)
  process.exitCode = 1
}
