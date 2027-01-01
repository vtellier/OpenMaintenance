/**
 * @file Effective regression test for entry-client.tsx locale initialization
 * Issue #390: first paint with browser locale, account activation after
 * 
 * This test verifies the order of operations in entry-client.tsx:
 * - routeToPage must be called before any session fetch for non-public pages
 * - render must happen before any session fetch for non-public pages
 * - Session fetch happens in background after first paint
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Read the entry-client source file
function getEntryClientSource(): string {
  const path = resolve(__dirname, 'entry-client.tsx')
  return readFileSync(path, 'utf8')
}

describe('entry-client locale initialization order', () => {
  it('routes before fetching session (issue #390)', () => {
    const source = getEntryClientSource()
    
    // Find the main function
    const mainMatch = source.match(/async function main\(\): Promise<void> \{([\s\S]*?)\n\}/)
    expect(mainMatch).toBeDefined()
    const mainBody = mainMatch![1]
    
    // Find routeToPage call
    const routeToPageIndex = mainBody.indexOf('routeToPage(')
    expect(routeToPageIndex).toBeGreaterThanOrEqual(0)
    
    // Find getSession call (in activateLocaleWithAccount or activateAccountLocaleAfterPaint)
    // In HEAD: activateLocaleWithAccount is awaited before routeToPage
    // In fixed: activateAccountLocaleAfterPaint is called after render
    
    // Check for HEAD pattern: await activateLocaleWithAccount() before routeToPage
    const headPattern = /await\s+activateLocaleWithAccount\(\)[\s\S]*?routeToPage/
    const isHeadPattern = headPattern.test(mainBody)
    
    // Check for fixed pattern: routeToPage before activateAccountLocaleAfterPaint
    const fixedPattern = /routeToPage[\s\S]*?activateAccountLocaleAfterPaint\(\)/
    const isFixedPattern = fixedPattern.test(mainBody)
    
    // In fixed version: routeToPage should come before activateAccountLocaleAfterPaint
    // In HEAD version: activateLocaleWithAccount should come before routeToPage
    expect(isFixedPattern, 'Fixed pattern should be present: routeToPage before activateAccountLocaleAfterPaint').toBe(true)
    expect(isHeadPattern, 'HEAD pattern should NOT be present: activateLocaleWithAccount before routeToPage').toBe(false)
  })
  
  it('renders before fetching session in background', () => {
    const source = getEntryClientSource()
    
    // Find the main function
    const mainMatch = source.match(/async function main\(\): Promise<void> \{([\s\S]*?)\n\}/)
    expect(mainMatch).toBeDefined()
    const mainBody = mainMatch![1]
    
    // Find createRoot(...).render(...) call
    const renderIndex = mainBody.indexOf('createRoot(')
    expect(renderIndex).toBeGreaterThanOrEqual(0)
    
    // In fixed version: render should come before activateAccountLocaleAfterPaint
    const renderBeforeActivate = /createRoot[\s\S]*?activateAccountLocaleAfterPaint\(\)/
    expect(renderBeforeActivate.test(mainBody), 'render should come before activateAccountLocaleAfterPaint').toBe(true)
    
    // Check that activateAccountLocaleAfterPaint is called with .catch() (non-blocking)
    const nonBlockingPattern = /activateAccountLocaleAfterPaint\(\)\.catch/
    expect(nonBlockingPattern.test(mainBody), 'activateAccountLocaleAfterPaint should be called with .catch()').toBe(true)
  })
})
