import i18n from 'i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { initReactI18next } from 'react-i18next'
import { bundled, loaders } from './translations'

export function languageDirection (language) {
  return String(language || '').toLowerCase().split('-')[0] === 'fa' ? 'rtl' : 'ltr'
}

export function syncDocumentLanguage (language, root = typeof document === 'undefined' ? null : document.documentElement) {
  if (!root || !language) return
  root.setAttribute('lang', language)
  root.setAttribute('dir', languageDirection(language))
}

i18n.on('languageChanged', syncDocumentLanguage)

// lazyLanguages is an i18next backend that fetches a language's chunk the
// first time it is needed. English comes from the bundle.
export const lazyLanguages = {
  type: 'backend',
  init () {},
  read (language, namespace, callback) {
    const load = loaders[language]
    if (!load) {
      callback(null, {})
      return
    }
    load()
      .then(module => {
        const resources = module.default || module
        callback(null, resources[namespace] || {})
      })
      .catch(err => callback(err, null))
  }
}

i18n
  .use(LanguageDetector)
  .use(lazyLanguages)
  .use(initReactI18next)
  .init({
    fallbackLng: ['en', 'dev'],
    resources: bundled,
    partialBundledLanguages: true,
    ns: Array.from(new Set(['common', ...Object.keys(bundled.en)])),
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
