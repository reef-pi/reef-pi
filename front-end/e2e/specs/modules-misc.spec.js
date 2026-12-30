const { test, expect } = require('@playwright/test')
const { createSmokeApi, seedFullSmokeConfiguration } = require('../fixtures/apiSeed')
const { NavBar } = require('../pages/navBar')
const { CameraPage } = require('../pages/cameraPage')
const { JournalPage } = require('../pages/journalPage')

function observeConsoleErrors (page) {
  const errors = []
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text())
  })
  return errors
}

test.beforeEach(async ({ baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    await seedFullSmokeConfiguration(api)
  } finally {
    await api.dispose()
  }
})

test('camera moves from initial loading to the empty state', async ({ page }) => {
  const errors = observeConsoleErrors(page)
  const navBar = new NavBar(page)
  const camera = new CameraPage(page, navBar)
  let releaseImageResponse
  const imageResponseGate = new Promise(resolve => { releaseImageResponse = resolve })
  await camera.installApiFixture({ imageResponseGate })

  await page.goto('/')
  await navBar.expectShell()
  errors.length = 0
  try {
    await camera.open()
    await expect(page.getByTestId('camera-images-loading')).toBeVisible()
  } finally {
    releaseImageResponse()
  }
  await camera.expectLandingState()
  expect(errors).toEqual([])
})

test('camera retries an image-list failure without losing the route', async ({ page }) => {
  const errors = observeConsoleErrors(page)
  const navBar = new NavBar(page)
  const camera = new CameraPage(page, navBar)
  await camera.installApiFixture({ imageFailures: 1 })

  await page.goto('/')
  await navBar.expectShell()
  errors.length = 0
  await camera.open()
  await camera.expectImageFailureAndRetry(async () => { errors.length = 0 })
  expect(errors).toEqual([])
})

test('camera retries capture and refreshes the gallery and latest image', async ({ page }) => {
  const errors = observeConsoleErrors(page)
  const navBar = new NavBar(page)
  const camera = new CameraPage(page, navBar)
  await camera.installApiFixture({ captureFailures: 1 })

  await page.goto('/')
  await navBar.expectShell()
  errors.length = 0
  await camera.open()
  await camera.expectLandingState()
  await camera.captureWithRetry(async () => { errors.length = 0 })
  expect(errors).toEqual([])
})

test('a disabled camera shows its off state without the motion stream or latest image', async ({ page }) => {
  const errors = observeConsoleErrors(page)
  const navBar = new NavBar(page)
  const camera = new CameraPage(page, navBar)
  const motionRequests = []
  page.on('request', request => {
    if (request.url().startsWith('http://localhost:8081')) motionRequests.push(request.url())
  })
  await camera.installApiFixture({
    enable: false,
    motion: { enable: true, url: 'http://localhost:8081', width: 800, height: 600 }
  })

  await page.goto('/')
  await navBar.expectShell()
  errors.length = 0
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/camera')

  const disabled = page.getByTestId('camera-disabled')
  await expect(disabled).toContainText('Camera is turned off')
  await expect(page.getByTestId('smoke-camera-capture')).toHaveCount(0)
  await expect(page.getByTestId('smoke-camera-empty')).toHaveCount(0)
  await expect(page.locator('.reefpi-camera__motion-image')).toHaveCount(0)
  await expect(page.getByTestId('camera-latest-preview')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  await expect(page.getByRole('button', { name: 'Configure' })).toHaveCount(1)
  await page.getByTestId('smoke-camera-config-toggle').click()
  await expect(page.locator('.reefpi-camera__configuration')).toBeVisible()
  expect(camera.latestRequests).toBe(0)
  expect(motionRequests).toEqual([])
  expect(errors).toEqual([])
})

test('journal opens from navigation with the seeded entry', async ({ page }) => {
  const errors = observeConsoleErrors(page)
  const navBar = new NavBar(page)
  const journal = new JournalPage(page, navBar)
  await journal.installApiFixture()

  await page.goto('/')
  await navBar.expectShell()
  errors.length = 0
  await journal.open()
  await journal.expectSeededEntry()
  const row = await journal.openSummary()
  await journal.expectNewestThree(row)
  await journal.openEditor(row)
  await journal.cancelEditor(row)
  expect(errors).toEqual([])
})
