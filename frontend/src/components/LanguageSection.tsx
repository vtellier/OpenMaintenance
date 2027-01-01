import { useRef, useState, useSyncExternalStore } from 'react'
import { Trans } from '@lingui/react/macro'
import { AccountsApi } from '@generated/api'
import { activateLocale } from '@/activateLocale'
import { saveStepConfig } from '@/api/config'
import { chooseLanguage, languageOptions, saveAccountLanguage } from '@/lib/languageChoice'
import {
  getStoredLanguage,
  getStoredRegion,
  isRegion,
  subscribeStoredLanguage,
  subscribeStoredRegion,
  SUPPORTED_LANGUAGES,
} from '@/lib/locale'
import type { AccountView } from '@/lib/passwordForm'
import { chooseRegion, formatsExample, regionOptions, saveAccountRegion } from '@/lib/regionChoice'

const accountsApi = new AccountsApi(saveStepConfig)

type Setting = 'language' | 'region'

/** Settings → Language and region (doc/gui/settings.md, "Language and region"). */
export function LanguageSection({ view }: { view: AccountView | null }) {
  const stored = useSyncExternalStore(subscribeStoredLanguage, getStoredLanguage)
  const storedRegion = useSyncExternalStore(subscribeStoredRegion, getStoredRegion)
  const [unsaved, setUnsaved] = useState({ language: false, region: false })
  const saves = useRef(Promise.resolve(true))
  const changes = useRef({ language: 0, region: 0 })

  async function save(setting: Setting, send: () => Promise<boolean>) {
    const change = ++changes.current[setting]
    setUnsaved(current => ({ ...current, [setting]: false }))
    saves.current = saves.current.then(send)
    const saved = await saves.current
    if (change === changes.current[setting]) setUnsaved(current => ({ ...current, [setting]: !saved }))
  }

  function changeLanguage(value: string) {
    const language = SUPPORTED_LANGUAGES.find(l => l === value) ?? null
    activateLocale(chooseLanguage(language)).catch(console.error)
    save('language', () => saveAccountLanguage(language, view, accountsApi))
  }

  function changeRegion(value: string) {
    const region = isRegion(value) ? value : null
    activateLocale(chooseRegion(region)).catch(console.error)
    save('region', () => saveAccountRegion(region, view, accountsApi))
  }

  return (
    <section className="settings-section">
      <h2 className="settings-section__title"><Trans>Language and region</Trans></h2>
      <div className="form-field">
        <label className="form-field__label" htmlFor="language"><Trans>Language</Trans></label>
        <select id="language" value={stored ?? ''} onChange={e => changeLanguage(e.target.value)}>
          {languageOptions().map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
      <div className="form-field">
        <label className="form-field__label" htmlFor="region"><Trans>Region</Trans></label>
        <select id="region" value={storedRegion ?? ''} onChange={e => changeRegion(e.target.value)} aria-describedby="region-example">
          {regionOptions().map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <p id="region-example" className="form-field__hint">{formatsExample()}</p>
      </div>
      <p className="form-field__warning" role="status">{(unsaved.language || unsaved.region) && <Trans>Saved on this device only.</Trans>}</p>
    </section>
  )
}
