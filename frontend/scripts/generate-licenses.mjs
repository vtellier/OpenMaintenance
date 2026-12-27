/**
 * Generate licenses.txt from the runtime dependencies' LICENSE files.
 * Part of #387 slice 3.
 * Usage: node scripts/generate-licenses.mjs
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = fileURLToPath(new URL('.', import.meta.url))
const frontendDir = resolve(__dirname, '..')

// Runtime dependencies from package.json
const runtimeDeps = {
  '@lingui/core': 'MIT',
  '@lingui/react': 'MIT',
  'emoji-picker-element': 'Apache-2.0',
  'emoji-picker-element-data': 'Apache-2.0',
  'react': 'MIT',
  'react-dom': 'MIT',
}

function getLicenseText(packageName) {
  const nodeModulesPath = resolve(frontendDir, 'node_modules', packageName)
  
  // Try common license file names
  const licenseFiles = [
    'LICENSE',
    'LICENSE.md',
    'LICENSE.txt',
  ]
  
  for (const file of licenseFiles) {
    const licensePath = resolve(nodeModulesPath, file)
    try {
      return readFileSync(licensePath, 'utf8')
    } catch {
      // Try next file
    }
  }
  
  return null
}

function buildLicensesContent() {
  const lines = []
  
  lines.push('OpenMaintenance Frontend Bundle Licenses')
  lines.push('='.repeat(42))
  lines.push('')
  lines.push('This file contains the license texts of the packages in the')
  lines.push('OpenMaintenance frontend bundle.')
  lines.push('')
  
  for (const [packageName, expectedLicense] of Object.entries(runtimeDeps)) {
    const licenseText = getLicenseText(packageName)
    
    if (licenseText) {
      lines.push('')
      lines.push('─'.repeat(42))
      lines.push(`Package: ${packageName}`)
      lines.push(`License: ${expectedLicense}`)
      lines.push('─'.repeat(42))
      lines.push(licenseText.trim())
    } else {
      lines.push('')
      lines.push(`Package: ${packageName}`)
      lines.push(`License: ${expectedLicense}`)
      lines.push('(License text not found)')
    }
  }
  
  return lines.join('\n')
}

const content = buildLicensesContent()
const outputPath = resolve(frontendDir, 'public', 'licenses.txt')

writeFileSync(outputPath, content, 'utf8')
console.log(`Generated ${outputPath}`)
