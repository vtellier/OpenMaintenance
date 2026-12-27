// Build test: the production build must include a file with the license
// texts of the packages in the frontend bundle, linked from About.
// This is slice 3 of #387.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const frontendDir = path.dirname(fileURLToPath(import.meta.url))
const distDir = path.join(frontendDir, 'dist')

test('the build produces a licenses file with package license texts', () => {
  // The file should exist in the dist directory
  const licensesPath = path.join(distDir, 'licenses.txt')
  
  // This will fail until the file is generated
  const content = readFileSync(licensesPath, 'utf8')
  
  // Check that it contains license texts, not just package names
  // MIT License text contains "Permission is hereby granted"
  expect(content).toContain('Permission is hereby granted')
  
  // Apache-2.0 contains "Apache License"
  expect(content).toContain('Apache License')
  
  // Check that it mentions the actual packages
  expect(content).toContain('@lingui/core')
  expect(content).toContain('react')
  expect(content).toContain('emoji-picker-element')
})
