import i18n from 'i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { initReactI18next } from 'react-i18next'
import translations from './translations'

export function languageDirection (language) {
  return String(language || '').toLowerCase().split('-')[0] === 'fa' ? 'rtl' : 'ltr'
}

export function syncDocumentLanguage (language, root = typeof document === 'undefined' ? null : document.documentElement) {
  if (!root || !language) return
  root.setAttribute('lang', language)
  root.setAttribute('dir', languageDirection(language))
}

i18n.on('languageChanged', syncDocumentLanguage)

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    fallbackLng: ['en', 'dev'],
    resources: translations,
    defaultNS: 'common',
    debug: false,
    interpolation: {
      escapeValue: false
    },
    react: {
      wait: false,
      bindI18n: 'languageChanged loaded',
      bindStore: 'added removed',
      nsMode: 'default'
    }
  })
export default i18n
