const { test, expect } = require('@playwright/test')
const { createSmokeApi, seedFullSmokeConfiguration } = require('../../fixtures/apiSeed')

const MOBILE_VIEWPORT = { width: 390, height: 844 }

async function isFocused (locator) {
  return locator.evaluate(element => element === document.activeElement)
}

async function tabTo (page, locator, { reverse = false, limit = 80 } = {}) {
  await expect(locator).toBeVisible()
  const key = reverse ? 'Shift+Tab' : 'Tab'
  for (let index = 0; index < limit; index += 1) {
    if (await isFocused(locator)) return
    await page.keyboard.press(key)
  }
  expect(await isFocused(locator), `keyboard focus should reach ${await locator.evaluate(element => element.outerHTML)}`).toBe(true)
}

async function activate (page, locator, key = 'Enter') {
  await tabTo(page, locator)
  await page.keyboard.press(key)
}

async function expectTapTarget (locator) {
  const box = await locator.boundingBox()
  expect(box, 'target should be visible').not.toBeNull()
  expect(box.width, 'target width').toBeGreaterThanOrEqual(44)
  expect(box.height, 'target height').toBeGreaterThanOrEqual(44)
}

async function expectReducedMotion (page, locator) {
  expect(await page.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true)
  if (!locator) return
  const durations = await locator.evaluate(element => {
    const style = window.getComputedStyle(element)
    return [style.animationDuration, style.transitionDuration]
      .flatMap(value => value.split(','))
      .map(value => Number.parseFloat(value))
  })
  expect(durations.every(duration => duration === 0)).toBe(true)
}

async function openActions (page, name, key = 'Enter') {
  const trigger = page.getByRole('button', { name })
  await activate(page, trigger, key)
  const menu = page.getByRole('menu')
  await expect(menu).toBeVisible()
  await expectReducedMotion(page, menu)
  return trigger
}

test.describe('keyboard-only accessibility journeys for the seven guides', () => {
  test.beforeAll(async ({ baseURL }) => {
    const api = await createSmokeApi(baseURL)
    try {
      await seedFullSmokeConfiguration(api)
    } finally {
      await api.dispose()
    }
  })

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(MOBILE_VIEWPORT)
    await page.emulateMedia({ reducedMotion: 'reduce' })
  })

  test('Guide 1: sign-in, dashboard, and configuration shell navigation', async ({ browser, baseURL }) => {
    const context = await browser.newContext({
      baseURL,
      viewport: MOBILE_VIEWPORT,
      reducedMotion: 'reduce',
      storageState: { cookies: [], origins: [] }
    })
    const page = await context.newPage()
    try {
      await page.goto('/')
      const user = page.getByTestId('smoke-sign-in-user')
      const password = page.getByTestId('smoke-sign-in-pass')
      const submit = page.getByTestId('smoke-sign-in-submit')
      await tabTo(page, user)
      await page.keyboard.type('reef-pi')
      await page.keyboard.press('Tab')
      await expect(password).toBeFocused()
      await page.keyboard.type('reef-pi')
      await page.keyboard.press('Tab')
      await expect(submit).toBeFocused()
      await expectTapTarget(submit)
      await page.keyboard.press('Enter')
      await expect(page.getByTestId('smoke-shell-root')).toBeVisible()

      const more = page.getByRole('button', { name: 'More' })
      await activate(page, more)
      const drawer = page.getByRole('dialog', { name: 'Navigation drawer' })
      await expect(drawer).toBeVisible()
      await expectReducedMotion(page, drawer)
      const configuration = drawer.getByTestId('smoke-tab-configuration')
      await tabTo(page, configuration)
      await page.keyboard.press('Enter')
      await expect(page).toHaveURL(/\/configuration/)
      await expectReducedMotion(page)
    } finally {
      await context.close()
    }
  })

  test('Guide 2: equipment actions, destructive cancel, and trigger focus return', async ({ page }) => {
    await page.goto('/equipment')
    const row = page.locator('[data-testid^="equipment-row-"]').filter({ hasText: 'Return' }).first()
    const trigger = row.getByRole('button', { name: 'Equipment actions' })
    await activate(page, trigger, 'Space')
    const remove = page.getByRole('menuitem', { name: 'Delete', exact: true })
    await tabTo(page, remove)
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: /Delete Return/ })
    await expect(dialog).toBeVisible()
    await expectReducedMotion(page, dialog)
    const confirm = dialog.locator('[data-action="confirm"]')
    const cancel = dialog.locator('[data-action="abort"]')
    await expect(confirm).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(cancel).toBeFocused()
    await expectTapTarget(cancel)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
    await expectTapTarget(trigger)
    await expectReducedMotion(page)
  })

  test('Guide 3: temperature edit form order and cancel return', async ({ page }) => {
    await page.goto('/temperature')
    const trigger = await openActions(page, 'Actions for Biocube29 Temperature')
    const edit = page.getByRole('menuitem', { name: 'Edit', exact: true })
    await tabTo(page, edit)
    await page.keyboard.press('Enter')
    const name = page.getByTestId('smoke-temperature-name')
    await tabTo(page, name)
    await page.keyboard.press('Tab')
    await expect(page.getByTestId('smoke-temperature-sensor')).toBeFocused()
    const cancel = page.getByTestId('temperature-cancel')
    await tabTo(page, cancel)
    await expectTapTarget(cancel)
    await page.keyboard.press('Space')
    await expect(trigger).toBeFocused()
    await expectReducedMotion(page)
  })

  test('Guide 4: ATO edit action order and cancel return', async ({ page }) => {
    await page.goto('/ato')
    const trigger = await openActions(page, 'Actions for Biocube29 ATO', 'Space')
    const edit = page.getByRole('menuitem', { name: 'Edit', exact: true })
    await tabTo(page, edit)
    await page.keyboard.press('Enter')
    const name = page.getByTestId('smoke-ato-name')
    await tabTo(page, name)
    await page.keyboard.press('Tab')
    await expect(page.getByTestId('smoke-ato-inlet')).toBeFocused()
    const cancel = page.getByRole('button', { name: 'Cancel', exact: true })
    await tabTo(page, cancel)
    await expectTapTarget(cancel)
    await page.keyboard.press('Enter')
    await expect(trigger).toBeFocused()
    await expectReducedMotion(page)
  })

  test('Guide 5: lighting profile and edit controls by keyboard', async ({ page }) => {
    await page.goto('/lighting')
    const trigger = await openActions(page, 'Actions for Kessil A360')
    const edit = page.getByRole('menuitem', { name: 'Edit', exact: true })
    await tabTo(page, edit)
    await page.keyboard.press('Space')
    const profile = page.getByTestId('lighting-profile-selector')
    await tabTo(page, profile)
    await expect(profile).toBeFocused()
    const cancel = page.getByTestId('lighting-cancel')
    await tabTo(page, cancel)
    await expectTapTarget(cancel)
    await page.keyboard.press('Enter')
    await expect(trigger).toBeFocused()
    await expectReducedMotion(page)
  })

  test('Guide 6: pH calibration dialog traversal, Escape, and focus return', async ({ page }) => {
    let releaseReading
    const readingGate = new Promise(resolve => { releaseReading = resolve })
    await page.route('**/api/phprobes/*/read', async route => {
      await readingGate
      await route.fulfill({ json: { value: 8.12 } })
    })
    await page.goto('/ph')
    const trigger = page.locator('button[name^="calibrate-probe-"]')
    const dialog = page.locator('.reefpi-dialog')
    const cancel = dialog.locator('[data-action="abort"]')
    const done = dialog.locator('[data-action="confirm"]')
    const midpoint = dialog.locator('[data-calibration-step="mid"]')
    const store = midpoint.locator('button[type="submit"]')
    try {
      await activate(page, trigger)
      await expectReducedMotion(page, dialog)
      await expect(store).toBeDisabled()
      await expect(cancel).toBeFocused()
      await page.keyboard.press('Shift+Tab')
      await expect(done).toBeFocused()
    } finally {
      releaseReading()
    }
    await expect(store).toBeEnabled()
    await page.keyboard.press('Tab')
    await expect(midpoint.getByRole('spinbutton')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(store).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(cancel).toBeFocused()
    await expectTapTarget(cancel)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
    await expectReducedMotion(page)
  })

  test('Guide 7: doser calibration dialog traversal, Escape, and focus return', async ({ page }) => {
    await page.goto('/doser')
    const trigger = page.getByTestId('smoke-doser-calibrate-1')
    await activate(page, trigger, 'Space')
    const dialog = page.locator('.reefpi-dialog')
    await expectReducedMotion(page, dialog)
    const speed = dialog.locator('input[name="speed"]')
    const close = dialog.getByTestId('smoke-doser-calibration-close')
    await expect(speed).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(close).toBeFocused()
    await expectTapTarget(close)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(trigger).toBeFocused()
    await expectTapTarget(trigger)
    await expectReducedMotion(page)
  })
})
