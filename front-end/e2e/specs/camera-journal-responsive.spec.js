const { test, expect } = require('@playwright/test')
const { createSmokeApi, seedFullSmokeConfiguration } = require('../fixtures/apiSeed')
const { expectNoFatalError } = require('../fixtures/e2eAssertions')
const { NavBar } = require('../pages/navBar')
const { CameraPage } = require('../pages/cameraPage')
const { JournalPage } = require('../pages/journalPage')

const THEMES = ['light', 'dark', 'actinic', 'classic']
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 }
]

function observeConsoleErrors (page) {
  const errors = []
  page.on('console', message => {
    if (message.type() === 'error') errors.push(`${message.text()} @ ${message.location().url}`)
  })
  return errors
}

async function exposeCapabilities (page) {
  await page.route('**/api/capabilities', async route => {
    const response = await route.fetch()
    const capabilities = await response.json()
    await route.fulfill({ response, json: { ...capabilities, camera: true, journal: true } })
  })
}

async function expectNoHorizontalOverflow (page, width) {
  await expect.poll(() => page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth
  }))).toEqual({ clientWidth: width, scrollWidth: width })
}

async function expectMinTapTarget (locator) {
  const box = await locator.boundingBox()
  expect(box).toBeTruthy()
  expect(box.height).toBeGreaterThanOrEqual(44)
  expect(box.width).toBeGreaterThanOrEqual(44)
}

test.beforeEach(async ({ baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    await seedFullSmokeConfiguration(api)
  } finally {
    await api.dispose()
  }
})

test('Journal summary and editor fit all supported themes at desktop and mobile widths', async ({ page }) => {
  const errors = observeConsoleErrors(page)
  await exposeCapabilities(page)
  const journal = new JournalPage(page, new NavBar(page))
  await journal.installApiFixture({ exposeCapability: false })
  await page.goto('/')
  await page.emulateMedia({ reducedMotion: 'reduce' })

  for (const theme of THEMES) {
    await page.evaluate(value => window.localStorage.setItem('reefpi.theme', value), theme)
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport)
      await page.goto('/journal')
      const row = await journal.openSummary()
      await journal.expectNewestThree(row)
      await expectMinTapTarget(row.getByRole('button', { name: 'Actions for Tank Notes' }))
      await expectMinTapTarget(row.getByRole('button', { name: 'Add entry' }))
      await expectNoHorizontalOverflow(page, viewport.width)

      const form = await journal.openEditor(row)
      await expect(row.getByRole('heading', { name: 'Details' })).toHaveCount(0)
      await expectMinTapTarget(form.getByTestId('journal-cancel-btn'))
      await expectMinTapTarget(form.getByTestId('journal-save-btn'))
      await expectNoHorizontalOverflow(page, viewport.width)
      await journal.cancelEditor(row)
      await expectNoFatalError(page)
    }
  }

  expect(errors).toEqual([])
})

test('Camera actions, states, gallery, and latest image fit all supported themes at desktop and mobile widths', async ({ page }) => {
  const errors = observeConsoleErrors(page)
  await exposeCapabilities(page)
  const navBar = new NavBar(page)
  const camera = new CameraPage(page, navBar)
  const journal = new JournalPage(page, navBar)
  await camera.installApiFixture({
    exposeCapability: false,
    imageFailures: 1,
    images: [{ name: 'seed.gif' }]
  })
  await journal.installApiFixture({ exposeCapability: false })
  await page.goto('/')
  await page.emulateMedia({ reducedMotion: 'reduce' })

  let retried = false
  for (const theme of THEMES) {
    await page.evaluate(value => window.localStorage.setItem('reefpi.theme', value), theme)
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport)
      await page.goto('/camera')

      if (!retried) {
        const retry = page.getByTestId('camera-images-retry')
        await expect(retry).toBeVisible()
        await expectMinTapTarget(retry)
        errors.length = 0
        await retry.click()
        retried = true
      }

      await expect(page.getByTestId('smoke-camera-list')).toBeVisible()
      await expectMinTapTarget(page.getByTestId('smoke-camera-config-toggle'))
      await expectMinTapTarget(page.getByTestId('smoke-camera-capture'))
      const latest = page.getByTestId('camera-latest-preview').locator('img')
      await expect(latest).toBeVisible()
      const latestBox = await latest.boundingBox()
      expect(latestBox).toBeTruthy()
      expect(latestBox.width).toBeGreaterThan(0)
      expect(latestBox.width).toBeLessThanOrEqual(viewport.width)
      await expectNoHorizontalOverflow(page, viewport.width)
      await expectNoFatalError(page)
    }
  }

  expect(errors).toEqual([])
})
