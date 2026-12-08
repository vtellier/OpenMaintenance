// The frontend's dependency check (#232). It runs `pnpm audit --prod --json`,
// skips the advisories that .github/vulnerability-waivers.txt waives, and exits
// 1 on any other advisory at high severity or above.
//
// The severity threshold is applied here, not left to `--audit-level`: with
// --json pnpm lists every advisory whatever the level and only changes its
// exit code. The exit code is ignored for the same reason: a finding and a
// network failure both exit 1, so the JSON decides, and output that is not an
// audit report fails the check.
//
// Run from frontend/ (or `make audit-frontend` from the repo root). Node's
// standard library only. `--input <file>` reads a recorded output instead of
// running pnpm; `--waivers <file>` replaces the default waivers file.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const defaultWaivers = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '.github', 'vulnerability-waivers.txt')
const advisoryId = /^(GO-[0-9]{4}-[0-9]{4,}|GHSA(-[23456789cfghjmpqrvwx]{4}){3})$/
const belowThreshold = new Set(['info', 'low', 'moderate'])

// One waiver per line: "<advisory ID> <YYYY-MM-DD> <reason>". Blank lines and
// lines starting with # are skipped; any other malformed line throws, naming
// its line number, so a typo cannot hide a finding.
function parseWaivers(text) {
  const waivers = new Map()
  text.split('\n').forEach((raw, i) => {
    const line = raw.trim()
    if (line === '' || line.startsWith('#')) return
    const n = i + 1
    const fields = line.split(/\s+/)
    if (!advisoryId.test(fields[0])) {
      throw new Error(`waivers line ${n}: "${fields[0]}" is not an advisory ID (GO-YYYY-NNNN or GHSA-xxxx-xxxx-xxxx)`)
    }
    if (fields.length < 2) throw new Error(`waivers line ${n}: missing date (YYYY-MM-DD) and reason`)
    const date = fields[1]
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
      throw new Error(`waivers line ${n}: "${date}" is not a date (YYYY-MM-DD)`)
    }
    if (fields.length < 3) throw new Error(`waivers line ${n}: missing reason`)
    waivers.set(fields[0], { date, reason: fields.slice(2).join(' ') })
  })
  return waivers
}

function runAudit() {
  const r = spawnSync('pnpm', ['audit', '--prod', '--json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell: process.platform === 'win32',
  })
  if (r.error) throw new Error(`running pnpm audit: ${r.error.message}`)
  return r.stdout
}

function readReport(text) {
  let report
  try {
    report = JSON.parse(text)
  } catch (e) {
    throw new Error(`cannot read pnpm audit output: ${e.message}`)
  }
  if (report === null || typeof report.advisories !== 'object' || report.advisories === null) {
    throw new Error('cannot read pnpm audit output: no "advisories" object (pnpm reported an error?)')
  }
  return Object.values(report.advisories)
}

function main(argv) {
  const opts = { input: undefined, waivers: defaultWaivers }
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] === '--input') opts.input = argv[i + 1]
    else if (argv[i] === '--waivers') opts.waivers = argv[i + 1]
    else throw new Error(`unknown argument ${argv[i]}`)
  }

  const waivers = parseWaivers(readFileSync(opts.waivers, 'utf8'))
  const advisories = readReport(opts.input ? readFileSync(opts.input, 'utf8') : runAudit())

  const high = advisories.filter(a => !belowThreshold.has(a.severity))
  const failing = []
  for (const a of high) {
    const id = a.github_advisory_id ?? String(a.id)
    const w = waivers.get(id)
    const hasFix = a.patched_versions && a.patched_versions !== '<0.0.0'
    if (w && hasFix) {
      // The waiver is for an advisory with no fix: a fix has shipped.
      failing.push(a)
      console.error(
        `${id}: waived, but fixed in ${a.patched_versions}. Update the dependency and remove the waiver from .github/vulnerability-waivers.txt\n    ${a.severity} in ${a.module_name} ${a.vulnerable_versions}`,
      )
    } else if (w) {
      console.log(`${id} waived (${w.date}: ${w.reason}) - ${a.module_name}: ${a.title}`)
    } else {
      failing.push(a)
      const fixed = hasFix ? a.patched_versions : 'no fixed version yet (waive it)'
      console.error(`${id}: ${a.title}\n    ${a.severity} in ${a.module_name} ${a.vulnerable_versions}\n    fixed in ${fixed}`)
    }
  }
  if (failing.length > 0) {
    console.error(
      `audit-check: ${failing.length} high or critical vulnerabilities with no valid waiver. Update the dependency, or waive an advisory with no fix in .github/vulnerability-waivers.txt`,
    )
    return 1
  }
  if (high.length === 0) console.log('audit-check: no high or critical vulnerabilities')
  return 0
}

try {
  process.exitCode = main(process.argv.slice(2))
} catch (e) {
  console.error(`audit-check: ${e.message}`)
  process.exitCode = 1
}
