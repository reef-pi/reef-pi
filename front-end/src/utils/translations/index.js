import translationsEN from 'en.csv'

// English ships in the main bundle because it is the fallback for every
// missing key. Other languages are separate chunks, loaded on demand.
export const bundled = {
  en: translationsEN
}

export const loaders = {
  fr: () => import('fr.csv'),
  de: () => import('de.csv'),
  it: () => import('it.csv'),
  fa: () => import('fa.csv'),
  hi: () => import('hi.csv'),
  es: () => import('es.csv'),
  pt: () => import('pt.csv'),
  'pt-BR': () => import('pt-BR.csv'),
  zh: () => import('zh.csv'),
  nl: () => import('nl.csv')
}

export const languages = ['en', ...Object.keys(loaders)]

export default bundled
