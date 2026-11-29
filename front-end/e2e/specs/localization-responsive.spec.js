const { test, expect } = require('@playwright/test')
const { createSmokeApi, resetSmokeState } = require('../fixtures/apiSeed')

const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 320, height: 700 }
]

const LOCALES = [
  {
    locale: 'de',
    direction: 'ltr',
    appearance: 'Erscheinungsbild',
    emptyPh: 'Noch keine pH-Sonden'
  },
  {
    locale: 'fa',
    direction: 'rtl',
    appearance: 'ظاهر',
    emptyPh: 'هنوز هیچ پروب pH پیکربندی نشده است'
  }
]

async function expectNoHorizontalOverflow (page, width) {
  await expect.poll(() => page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth
  }))).toEqual({ clientWidth: width, scrollWidth: width })
}

for (const localeCase of LOCALES) {
  test(`${localeCase.locale} redesigned pages fit narrow viewports`, async ({ page, baseURL }) => {
    const api = await createSmokeApi(baseURL)
    try {
      await resetSmokeState(api)
    } finally {
      await api.dispose()
    }

    await page.addInitScript(locale => {
      window.localStorage.setItem('i18nextLng', locale)
    }, localeCase.locale)

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport)

      await page.goto('/configuration')
      await expect(page.locator('html')).toHaveAttribute('lang', localeCase.locale)
      await expect(page.locator('html')).toHaveAttribute('dir', localeCase.direction)
      await expect(page.getByRole('heading', { name: localeCase.appearance })).toBeVisible()
      await expectNoHorizontalOverflow(page, viewport.width)

      await page.goto('/ph')
      await expect(page.getByRole('status').filter({ hasText: localeCase.emptyPh })).toBeVisible()
      await expectNoHorizontalOverflow(page, viewport.width)
    }
  })
}
