import i18n, { languageDirection, syncDocumentLanguage } from './i18n'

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
