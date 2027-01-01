import { useSyncExternalStore } from 'react'
import { Trans } from '@lingui/react/macro'
import { activateLocale } from '@/activateLocale'
import { chooseLanguage, languageOptions } from '@/lib/languageChoice'
import { getStoredLanguage, subscribeStoredLanguage, SUPPORTED_LANGUAGES } from '@/lib/locale'

/** Settings → Language and region (doc/gui/settings.md, "Language and region"). */
export function LanguageSection() {
  const stored = useSyncExternalStore(subscribeStoredLanguage, getStoredLanguage)

  function onLanguage(value: string) {
    const language = SUPPORTED_LANGUAGES.find(l => l === value) ?? null
    activateLocale(chooseLanguage(language))
  }

  return (
    <section className="settings-section">
      <h2 className="settings-section__title"><Trans>Language and region</Trans></h2>
      <div className="form-field">
        <label className="form-field__label" htmlFor="language"><Trans>Language</Trans></label>
        <select id="language" value={stored ?? ''} onChange={e => onLanguage(e.target.value)}>
          {languageOptions().map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
    </section>
  )
}
