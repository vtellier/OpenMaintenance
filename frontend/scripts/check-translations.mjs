import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const frontendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const [locale, catalogArg] = process.argv.slice(2)

if (!locale) {
  console.error('usage: node scripts/check-translations.mjs <locale> [catalog.po]')
  process.exit(2)
}

const catalog = catalogArg ?? path.join(frontendDir, 'src', 'locales', locale, 'messages.po')
const escapes = { n: '\n', t: '\t', r: '\r' }
const unquote = literal => literal.slice(1, -1).replace(/\\(.)/g, (_, c) => escapes[c] ?? c)

function parseCatalog(text) {
  return text.split(/\n[ \t]*\n/).flatMap(block => {
    const lines = block.split('\n').map(line => line.trim()).filter(Boolean)
    if (lines.length === 0 || lines[0].startsWith('#~')) return []
    const entry = { fuzzy: false, fields: {} }
    let key = null
    for (const line of lines) {
      if (line.startsWith('#,')) {
        if (/\bfuzzy\b/.test(line)) entry.fuzzy = true
        key = null
        continue
      }
      if (line.startsWith('#')) {
        key = null
        continue
      }
      const field = /^(msgctxt|msgid_plural|msgid|msgstr(?:\[\d+\])?)\s+("(?:[^"\\]|\\.)*")$/.exec(line)
      if (field) {
        key = field[1]
        entry.fields[key] = unquote(field[2])
      } else if (key && line.startsWith('"')) {
        entry.fields[key] += unquote(line)
      }
    }
    return entry.fields.msgid ? [entry] : []
  })
}

function pluralSelectors(text) {
  const found = []
  const opening = /\{\s*[\w.]+\s*,\s*plural\s*,/g
  let match
  while ((match = opening.exec(text))) {
    let i = match.index + match[0].length
    const selectors = []
    while (i < text.length) {
      while (/\s/.test(text[i] ?? '')) i++
      if (text[i] === '}' || i >= text.length) break
      const start = i
      while (i < text.length && text[i] !== '{' && !/\s/.test(text[i])) i++
      const selector = text.slice(start, i)
      while (/\s/.test(text[i] ?? '')) i++
      if (text[i] !== '{') break
      selectors.push(selector)
      let depth = 0
      for (; i < text.length; i++) {
        if (text[i] === '{') depth++
        else if (text[i] === '}' && --depth === 0) {
          i++
          break
        }
      }
    }
    found.push(selectors)
  }
  return found
}

const categories = new Intl.PluralRules(locale).resolvedOptions().pluralCategories
const entries = parseCatalog(readFileSync(catalog, 'utf8'))
const problems = []

for (const { fuzzy, fields } of entries) {
  const translations = Object.keys(fields)
    .filter(key => key.startsWith('msgstr'))
    .map(key => fields[key])
  if (fuzzy || translations.length === 0 || translations.some(text => text === '')) {
    problems.push(`no ${locale} translation: ${JSON.stringify(fields.msgid)}`)
    continue
  }
  for (const text of translations) {
    const missing = pluralSelectors(text).flatMap(selectors =>
      categories.filter(category => !selectors.includes(category)),
    )
    if (missing.length > 0) {
      problems.push(`plural without ${[...new Set(missing)].join(', ')}: ${JSON.stringify(fields.msgid)}`)
      break
    }
  }
}

if (problems.length > 0) {
  console.error(`${locale}: ${problems.length} problem(s) in ${path.relative(frontendDir, catalog)}`)
  for (const problem of problems) console.error(`  ${problem}`)
  process.exit(1)
}

console.log(`${locale}: ${entries.length} messages translated (${path.relative(frontendDir, catalog)})`)
