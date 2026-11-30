import i18n from './i18n'

describe('document language', () => {
  afterEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('keeps the document language and direction in sync', async () => {
    await i18n.changeLanguage('fa')

    expect(document.documentElement.getAttribute('lang')).toBe('fa')
    expect(document.documentElement.getAttribute('dir')).toBe('rtl')

    await i18n.changeLanguage('de')

    expect(document.documentElement.getAttribute('lang')).toBe('de')
    expect(document.documentElement.getAttribute('dir')).toBe('ltr')
  })

  it('loads the translation API', () => {
    expect(i18n).toBeDefined()
    expect(typeof i18n.t).toBe('function')
    expect(typeof i18n.t('save_successful')).toBe('string')
  })
})
