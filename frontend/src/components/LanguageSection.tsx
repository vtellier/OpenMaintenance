import { useRef, useState, useSyncExternalStore } from 'react'
import { Trans } from '@lingui/react/macro'
import { AccountsApi } from '@generated/api'
import { activateLocale } from '@/activateLocale'
import { saveStepConfig } from '@/api/config'
import { chooseLanguage, languageOptions, saveAccountLanguage } from '@/lib/languageChoice'
import { getStoredLanguage, subscribeStoredLanguage, SUPPORTED_LANGUAGES } from '@/lib/locale'
import type { AccountView } from '@/lib/passwordForm'

const accountsApi = new AccountsApi(saveStepConfig)

/** Settings → Language and region (doc/gui/settings.md, "Language and region"). */
export function LanguageSection({ view }: { view: AccountView | null }) {
  const stored = useSyncExternalStore(subscribeStoredLanguage, getStoredLanguage)
  const [unsaved, setUnsaved] = useState(false)
  const saves = useRef(Promise.resolve(true))
  const changes = useRef(0)

  async function onLanguage(value: string) {
    const language = SUPPORTED_LANGUAGES.find(l => l === value) ?? null
    const change = ++changes.current
    setUnsaved(false)
    activateLocale(chooseLanguage(language))
    saves.current = saves.current.then(() => saveAccountLanguage(language, view, accountsApi))
    const saved = await saves.current
    if (change === changes.current) setUnsaved(!saved)
  }

  return (
    <section className="settings-section">
      <h2 className="settings-section__title"><Trans>Language and region</Trans></h2>
      <div className="form-field">
        <label className="form-field__label" htmlFor="language"><Trans>Language</Trans></label>
        <select id="language" value={stored ?? ''} onChange={e => onLanguage(e.target.value)}>
          {languageOptions().map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <p className="form-field__warning" role="status">{unsaved && <Trans>Saved on this device only.</Trans>}</p>
      </div>
    </section>
  )
}
