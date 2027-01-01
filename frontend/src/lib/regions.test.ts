import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { REGION_CODES } from '@/lib/regions'

function backendRegions(): string[] {
  const source = readFileSync(new URL('../../../backend/internal/handlers/regions.go', import.meta.url), 'utf8')
  const table = source.split('iso3166Alpha2 = []string{')[1].split('}')[0]
  return [...table.matchAll(/"([A-Z]{2})"/g)].map(match => match[1])
}

describe('regions', () => {
  it('offers the same table as the one the account API accepts', () => {
    expect(backendRegions().length).toBeGreaterThan(200)
    expect([...REGION_CODES]).toEqual(backendRegions())
  })
})
