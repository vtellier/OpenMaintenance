/** @type {import('lingui').LinguiConfig} */
const { formatter } = require('@lingui/format-po')

const config = {
  sourceLocale: 'en',
  locales: ['en', 'fr', 'es'],
  catalogs: [
    {
      path: '<rootDir>/src/locales/{locale}/messages',
      include: ['<rootDir>/src'],
      exclude: ['<rootDir>/src/locales/**'],
    },
  ],
  format: formatter({ lineNumbers: false }),
  compileNamespace: 'ts',
}

module.exports = config
