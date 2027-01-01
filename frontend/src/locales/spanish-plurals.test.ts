import { describe, expect, it } from 'vitest'
import { messages as en } from '@/locales/en/messages'
import { messages as es } from '@/locales/es/messages'

function pluralBranchesOf(value: unknown): Record<string, unknown>[] {
  const found: Record<string, unknown>[] = []
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      if (
        node.length === 3 &&
        typeof node[0] === 'string' &&
        node[1] === 'plural' &&
        typeof node[2] === 'object' &&
        node[2] !== null &&
        !Array.isArray(node[2])
      ) {
        found.push(node[2] as Record<string, unknown>)
      }
      node.forEach(walk)
    } else if (typeof node === 'object' && node !== null) {
      Object.values(node).forEach(walk)
    }
  }
  walk(value)
  return found
}

describe('Spanish plural categories', () => {
  it('selects other for 0, one for 1, other for 2 and many for a million', () => {
    const rules = new Intl.PluralRules('es')
    expect(rules.select(0)).toBe('other')
    expect(rules.select(1)).toBe('one')
    expect(rules.select(2)).toBe('other')
    expect(rules.select(1000000)).toBe('many')
  })

  it('gives every plural message the source branches plus a many branch', () => {
    const keys = Object.keys(en)
    expect(keys.length).toBeGreaterThan(0)
    let plurals = 0
    for (const key of keys) {
      const source = pluralBranchesOf(en[key])
      if (source.length === 0) continue
      plurals += source.length
      const translated = pluralBranchesOf(es[key])
      expect(translated.length, key).toBe(source.length)
      source.forEach((branches, index) => {
        const want = [...Object.keys(branches), 'many'].sort()
        expect(Object.keys(translated[index]).sort(), key).toEqual(want)
      })
    }
    expect(plurals).toBeGreaterThan(0)
  })
})
