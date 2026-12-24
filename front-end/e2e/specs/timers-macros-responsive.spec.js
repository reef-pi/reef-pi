const { test, expect } = require('@playwright/test')
const { createSmokeApi, seedFullSmokeConfiguration } = require('../fixtures/apiSeed')
const {
  THEMES,
  VIEWPORTS,
  MOBILE_WIDTHS,
  setTheme,
  expectNoHorizontalOverflow,
  expectMinTapTarget,
  expectReducedMotion
} = require('../fixtures/responsiveAssertions')
const { NavBar } = require('../pages/navBar')

const TIMER_NAME = 'Nightly Skimmer Run'
const MACRO_NAME = 'Feed Start'

function observeBrowserErrors (page) {
  const errors = []
  page.on('pageerror', error => errors.push(`pageerror: ${error.message}`))
  page.on('console', message => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`)
  })
  return errors
}

async function openSummary (page, route, name, heading) {
  await page.goto(route)
  const row = page.locator('[data-controller-row="true"]').filter({ hasText: name })
  await row.getByText(name, { exact: true }).click()
  await expect(row.getByRole('heading', { name: heading })).toBeVisible()
  return row
}

async function openEditor (page, row, name) {
  await row.getByRole('button', { name: `Actions for ${name}` }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
}

test.beforeEach(async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    await seedFullSmokeConfiguration(api)
  } finally {
    await api.dispose()
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await new NavBar(page).expectShell()
})

test('Timer summary and editor fit every supported theme and target width', async ({ page }) => {
  const errors = observeBrowserErrors(page)

  for (const theme of THEMES) {
    await setTheme(page, theme)

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport)
      const row = await openSummary(page, '/timers', TIMER_NAME, 'Action')
      await expect(row.getByRole('heading', { name: 'Schedule' })).toBeVisible()
      await expect(row).toContainText('Skimmer')
      await expect(row).toContainText('Every day at 22:02:05')
      await expect(row.locator('form')).toHaveCount(0)
      await expectNoHorizontalOverflow(page, viewport.width)
      if (MOBILE_WIDTHS.includes(viewport.width)) {
        await expectMinTapTarget(row.getByRole('button', { name: `Actions for ${TIMER_NAME}` }))
        await expectMinTapTarget(row.getByRole('switch'))
        await expectReducedMotion(page)
      }

      await openEditor(page, row, TIMER_NAME)
      await expect(row.getByTestId('smoke-timer-name')).toHaveValue(TIMER_NAME)
      await expect(row.getByTestId('smoke-timer-submit')).toBeVisible()
      await expectNoHorizontalOverflow(page, viewport.width)
    }
  }

  expect(errors).toEqual([])
})

test('Macro summary and editor fit every supported theme and target width', async ({ page }) => {
  const errors = observeBrowserErrors(page)

  for (const theme of THEMES) {
    await setTheme(page, theme)

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport)
      const row = await openSummary(page, '/macro', MACRO_NAME, 'Macro')
      const steps = row.getByRole('heading', { name: 'steps' }).locator('..')
      await expect(steps.locator('.reefpi-controller-summary__item')).toHaveCount(3)
      await expect(steps.locator('.reefpi-controller-summary__item').nth(0)).toContainText('Return')
      await expect(steps.locator('.reefpi-controller-summary__item').nth(0)).toContainText('Turn Off')
      await expect(steps.locator('.reefpi-controller-summary__item').nth(1)).toContainText('300 second(s)')
      await expect(steps.locator('.reefpi-controller-summary__item').nth(2)).toContainText('Return')
      await expect(steps.locator('.reefpi-controller-summary__item').nth(2)).toContainText('Turn On')
      await expect(row.locator('form')).toHaveCount(0)
      await expectNoHorizontalOverflow(page, viewport.width)
      if (MOBILE_WIDTHS.includes(viewport.width)) {
        await expectMinTapTarget(row.getByTestId(/smoke-macro-run-/))
        await expectMinTapTarget(row.getByRole('button', { name: `Actions for ${MACRO_NAME}` }))
        await expectReducedMotion(page)
      }

      await openEditor(page, row, MACRO_NAME)
      await expect(row.getByTestId('smoke-macro-name')).toHaveValue(MACRO_NAME)
      await expect(row.getByTestId('smoke-macro-add-step')).toBeVisible()
      await expect(row.getByTestId('smoke-macro-submit')).toBeVisible()
      await expectNoHorizontalOverflow(page, viewport.width)
    }
  }

  expect(errors).toEqual([])
})

test('UX regression: macro actions report progress until the request settles', async ({ page }) => {
  let finish
  const waiting = new Promise(resolve => { finish = resolve })
  await page.route('**/api/macros/*/run', async route => {
    await waiting
    await route.fulfill({ json: { message: 'ok' } })
  })
  const row = await openSummary(page, '/macro', MACRO_NAME, 'Macro')
  const state = row.locator('.reefpi-controller-title__state')
  const run = row.getByTestId(/smoke-macro-run-/)
  try {
    expect(await state.textContent()).toBe('Idle')
    await run.click()
    await expect(state).toHaveText('Command pending')
    await expect(run).toBeDisabled()
  } finally {
    finish()
  }
  await expect(state).toHaveText('Idle')
  await expect(run).toBeEnabled()
})

test('an interrupted macro request reports uncertainty without retrying', async ({ page }) => {
  let attempts = 0
  await page.route('**/api/macros/*/run', route => {
    attempts++
    return attempts === 1 ? route.abort() : route.fulfill({ json: {} })
  })
  const row = await openSummary(page, '/macro', MACRO_NAME, 'Macro')
  const run = row.getByTestId(/smoke-macro-run-/)
  const state = row.locator('.reefpi-controller-title__state')
  await run.click()
  await expect(state).toHaveText('Command state unknown')
  expect(attempts).toBe(1)
  await run.click()
  await expect(state).toHaveText('Idle')
  expect(attempts).toBe(2)
})
