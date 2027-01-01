// Bundle the emoji data locally so the picker works fully offline (this app is
// self-hosted and may run with no internet, e.g. on a boat). `?url` makes Vite
// emit the JSON as a same-origin asset instead of relying on the default CDN.
import enData from 'emoji-picker-element-data/en/emojibase/data.json?url'
import esData from 'emoji-picker-element-data/es/cldr/data.json?url'
import frData from 'emoji-picker-element-data/fr/emojibase/data.json?url'
import en from 'emoji-picker-element/i18n/en'
import es from 'emoji-picker-element/i18n/es'
import fr from 'emoji-picker-element/i18n/fr'

const PICKERS = {
  en: { locale: 'en', dataSource: enData, strings: en },
  es: { locale: 'es', dataSource: esData, strings: es },
  fr: { locale: 'fr', dataSource: frData, strings: fr },
}

export function emojiPickerOf(locale: string) {
  const language = locale.split('-')[0]
  return language === 'fr' || language === 'es' ? PICKERS[language] : PICKERS.en
}
