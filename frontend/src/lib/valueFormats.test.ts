import { afterEach, describe, expect, it } from 'vitest'
import { i18n } from '@lingui/core'
import { messages as en } from '@/locales/en/messages'
import { messages as fr } from '@/locales/fr/messages'
import { messages as es } from '@/locales/es/messages'
import { formatFileSize } from '@/lib/format'

const CATALOGS = { en, fr, es }

function use(locale: string) {
  i18n.loadAndActivate({ locale, messages: CATALOGS[locale.split('-')[0] as keyof typeof CATALOGS] })
}

afterEach(() => use('en-US'))

const SIZES = [500, 1536, 10 * 1024, 99 * 1024, 5.5 * 1024 * 1024, 25 * 1024 * 1024, 1234.4 * 1024 * 1024]

describe('a file size in the language and region in use', () => {
  it.each([
    ['en-US', ['500 B', '1.5 KB', '10 KB', '99 KB', '5.5 MB', '25 MB', '1.2 GB']],
    ['en-GB', ['500 B', '1.5 KB', '10 KB', '99 KB', '5.5 MB', '25 MB', '1.2 GB']],
    ['fr-FR', ['500 o', '1,5 Ko', '10 Ko', '99 Ko', '5,5 Mo', '25 Mo', '1,2 Go']],
    ['fr-CA', ['500 o', '1,5 Ko', '10 Ko', '99 Ko', '5,5 Mo', '25 Mo', '1,2 Go']],
    ['fr-US', ['500 o', '1.5 Ko', '10 Ko', '99 Ko', '5.5 Mo', '25 Mo', '1.2 Go']],
    ['es-ES', ['500 B', '1,5 KB', '10 KB', '99 KB', '5,5 MB', '25 MB', '1,2 GB']],
    ['es-MX', ['500 B', '1.5 KB', '10 KB', '99 KB', '5.5 MB', '25 MB', '1.2 GB']],
  ])('%s', (locale, expected) => {
    use(locale)
    expect(SIZES.map(size => formatFileSize(size))).toEqual(expected.map(text => text.replace(' ', '\u00a0')))
  })

  it('separates thousands', () => {
    expect(formatFileSize(1023)).toBe('1,023\u00a0B')
    use('fr-FR')
    expect(formatFileSize(1023)).toBe('1\u202f023\u00a0o')
  })
})
