import { describe, expect, it } from 'vitest'
import { withQuery } from '@/lib/url'

describe('withQuery', () => {
  it('adds the parameter with ? to an address without a query', () => {
    expect(withQuery('/api/interventions/7/files/abc.jpg', 'size', 'small')).toBe('/api/interventions/7/files/abc.jpg?size=small')
  })

  it('adds the parameter with & to an address that already carries a query', () => {
    expect(withQuery('/api/equipments/3/photo/abc.jpg?view=1', 'size', 'small')).toBe('/api/equipments/3/photo/abc.jpg?view=1&size=small')
  })
})
