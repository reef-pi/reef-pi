import i18n, { languageDirection, syncDocumentLanguage, lazyLanguages } from './i18n'
import { loaders } from './translations'

describe('i18n', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('loads without throwing', () => {
    expect(i18n).toBeDefined()
  })

  it('has a t function', () => {
    expect(typeof i18n.t).toBe('function')
  })

  it('returns a string for translation keys', () => {
    const result = i18n.t('save_successful')
    expect(typeof result).toBe('string')
  })

  it.each([
    ['fa', 'rtl'],
    ['fa-IR', 'rtl'],
    ['de', 'ltr'],
    ['pt-BR', 'ltr']
  ])('uses the correct writing direction for %s', (language, direction) => {
    expect(languageDirection(language)).toBe(direction)
  })

  it('synchronizes document language and direction attributes', () => {
    const root = document.createElement('html')

    syncDocumentLanguage('fa-IR', root)

    expect(root.getAttribute('lang')).toBe('fa-IR')
    expect(root.getAttribute('dir')).toBe('rtl')
  })

  it('restores left-to-right direction after leaving Persian', async () => {
    await i18n.changeLanguage('fa')
    expect(document.documentElement.getAttribute('lang')).toBe('fa')
    expect(document.documentElement.getAttribute('dir')).toBe('rtl')

    await i18n.changeLanguage('de')
    expect(document.documentElement.getAttribute('lang')).toBe('de')
    expect(document.documentElement.getAttribute('dir')).toBe('ltr')
  })
})

describe('lazy languages', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('reads a namespace from the language chunk', done => {
    const original = loaders.de
    loaders.de = () => Promise.resolve({ default: { common: { save: 'Speichern' } } })
    lazyLanguages.read('de', 'common', (err, data) => {
      loaders.de = original
      expect(err).toBeNull()
      expect(data).toEqual({ save: 'Speichern' })
      done()
    })
  })

  it('bundles English only', () => {
    expect(Object.keys(loaders)).not.toContain('en')
    expect(Object.keys(loaders)).toContain('pt-BR')
  })

  it('answers an unknown language with an empty bundle so English is used', done => {
    lazyLanguages.read('xx', 'common', (err, data) => {
      expect(err).toBeNull()
      expect(data).toEqual({})
      done()
    })
  })
})
