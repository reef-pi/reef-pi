const { test, expect } = require('@playwright/test')
const { createSmokeApi, seedConfiguration } = require('../fixtures/apiSeed')
const { NavBar } = require('../pages/navBar')

const forms = [
  { tab: 'ph', toggle: 'smoke-ph-add-toggle', submit: 'smoke-ph-submit' },
  { tab: 'ato', toggle: 'smoke-ato-add-toggle', submit: 'smoke-ato-submit' },
  { tab: 'temperature', toggle: 'smoke-temperature-add-toggle', submit: 'smoke-temperature-submit' }
]

test('submitting empty monitoring forms shows inline validation instead of crashing', async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    await seedConfiguration(api)
  } finally {
    await api.dispose()
  }

  const navBar = new NavBar(page)
  await page.goto('/')
  await navBar.expectShell()

  for (const form of forms) {
    await navBar.open(form.tab)
    await page.getByTestId(form.toggle).click()
    await page.getByTestId(form.submit).click()
    await expect(page.getByText('Name is required').first()).toBeVisible()
    await expect(page.getByText(/Something went wrong|This page could not be shown/)).toHaveCount(0)
  }
})

const addForms = [
  { path: '/equipment', toggle: 'smoke-equipment-add-toggle', submit: 'smoke-equipment-submit' },
  { path: '/timers', toggle: 'smoke-timer-add-toggle', submit: 'smoke-timer-submit' },
  // Not a <form>: the add handler checks the name first and focuses it.
  { path: '/lighting', toggle: 'smoke-light-add-toggle', submit: 'smoke-light-submit', field: 'smoke-light-name' },
  { path: '/temperature', toggle: 'smoke-temperature-add-toggle', submit: 'smoke-temperature-submit' },
  { path: '/ato', toggle: 'smoke-ato-add-toggle', submit: 'smoke-ato-submit' },
  { path: '/ph', toggle: 'smoke-ph-add-toggle', submit: 'smoke-ph-submit' },
  { path: '/doser', toggle: 'smoke-doser-add-toggle', submit: 'smoke-doser-submit' },
  { path: '/macro', toggle: 'smoke-macro-add-toggle', submit: 'smoke-macro-submit' },
  { path: '/journal', toggle: 'smoke-journal-add-toggle', submit: 'journal-save-btn' },
  { path: '/configuration/drivers', toggle: 'smoke-driver-add-toggle', submit: 'smoke-driver-submit' }
]

for (const viewport of [{ width: 1366, height: 900 }, { width: 390, height: 844 }]) {
  test(`a failed submit focuses the first invalid field at ${viewport.width}px`, async ({ page, baseURL }) => {
    const api = await createSmokeApi(baseURL)
    try {
      await seedConfiguration(api)
    } finally {
      await api.dispose()
    }
    await page.setViewportSize(viewport)

    for (const form of addForms) {
      await page.goto(form.path)
      await page.getByTestId(form.toggle).click()
      const submit = page.getByTestId(form.submit).last()
      await submit.focus()
      await submit.press('Enter')

      const focused = page.locator(':focus')
      await expect.poll(() => page.evaluate(() => document.activeElement.tagName), { message: `${form.path}: focus moves to a field` })
        .toMatch(/^(INPUT|SELECT|TEXTAREA)$/)
      await expect(focused, `${form.path}: focused field is on screen`).toBeInViewport()
      if (form.field) {
        await expect(page.getByTestId(form.field)).toBeFocused()
        continue
      }
      const sameForm = await focused.evaluate((field, testId) =>
        field.form !== null && field.form.contains(document.querySelector(`[data-testid="${testId}"]`)), form.submit)
      expect(sameForm, `${form.path}: focused field belongs to the submitted form`).toBe(true)
    }
  })
}
