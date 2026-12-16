const { test, expect } = require('@playwright/test')
const { createSmokeApi, seedConfiguration } = require('../fixtures/apiSeed')
const { NavBar } = require('../pages/navBar')

const THEMES = ['light', 'dark', 'actinic', 'classic']
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 }
]
const LONG_ERROR = 'The temperature probe returned a value outside the calibrated range and reef-pi could not safely apply the reading.'

async function expectNoHorizontalOverflow (page, width) {
  await expect.poll(() => page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth
  }))).toEqual({ clientWidth: width, scrollWidth: width })
}

async function expectWithinViewport (page, locator) {
  const box = await locator.boundingBox()
  const viewport = page.viewportSize()
  expect(box).toBeTruthy()
  expect(viewport).toBeTruthy()
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1)
}

async function expectMinTapTarget (locator) {
  const box = await locator.boundingBox()
  expect(box).toBeTruthy()
  expect(box.height).toBeGreaterThanOrEqual(44)
  expect(box.width).toBeGreaterThanOrEqual(44)
}

test('configuration sub-pages fit every supported theme and target width', async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    await seedConfiguration(api)
  } finally {
    await api.dispose()
  }

  const problems = []
  page.on('pageerror', error => problems.push(`pageerror: ${error.message}`))
  page.on('response', response => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`)
  })

  await page.route('**/api/errors', async route => {
    if (route.request().method() !== 'GET') return route.continue()
    await route.fulfill({
      json: [
        { id: 'alert:temperature', time: '2026-11-28 08:15', message: LONG_ERROR, count: 4 },
        { id: 'unmapped_controller:99', time: '2026-11-28 08:20', message: 'Unknown controller source', count: 1 }
      ]
    })
  })
  await page.route('**/api/settings', async route => {
    if (route.request().method() !== 'GET') return route.continue()
    const response = await route.fetch()
    const settings = await response.json()
    await route.fulfill({ response, json: { ...settings, display: true } })
  })
  await page.route('**/api/display', async route => {
    if (route.request().method() !== 'GET') return route.continue()
    await route.fulfill({ json: { on: true, brightness: 128 } })
  })
  await page.route('**/api/info', async route => {
    const response = await route.fetch()
    const info = await response.json()
    await route.fulfill({ response, json: { ...info, model: 'Raspberry Pi controller with a deliberately long hardware model description' } })
  })

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await new NavBar(page).expectShell()

  for (const theme of THEMES) {
    await page.evaluate(value => window.localStorage.setItem('reefpi.theme', value), theme)
    await page.reload()
    if (theme === 'light') {
      await expect(page.locator('html')).not.toHaveAttribute('data-theme')
    } else {
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    }

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport)

      await page.goto('/configuration/errors')
      await expect(page.getByRole('heading', { name: 'Errors' })).toBeVisible()
      const errorMessage = page.getByText(LONG_ERROR, { exact: true })
      await expect(errorMessage).toBeVisible()
      await expectWithinViewport(page, errorMessage)
      await expectMinTapTarget(page.getByRole('button', { name: 'Dismiss Alert error' }))
      await expectNoHorizontalOverflow(page, viewport.width)

      await page.goto('/configuration/admin')
      await expect(page.getByRole('heading', { name: 'Account' })).toBeVisible()
      const consequence = page.getByText('Restart the host operating system. Control will be unavailable while it restarts.')
      await expect(consequence).toBeVisible()
      await expectWithinViewport(page, consequence)
      await expectMinTapTarget(page.getByRole('button', { name: 'Reload' }))
      await expectNoHorizontalOverflow(page, viewport.width)

      await page.goto('/configuration/about')
      await expect(page.getByRole('heading', { name: 'Product' })).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Controller status' })).toBeVisible()
      const controllerStatus = page.locator('.reefpi-controller-summary__section').filter({ hasText: 'Controller status' })
      const model = controllerStatus.getByText('Raspberry Pi controller with a deliberately long hardware model description')
      await expect(model).toBeVisible()
      await expectWithinViewport(page, model)
      await expectMinTapTarget(page.getByRole('link', { name: 'reef-pi.com' }))
      await expectNoHorizontalOverflow(page, viewport.width)

      await page.goto('/configuration')
      await expect(page.getByRole('heading', { name: 'Controller' })).toBeVisible()
      await expect(page.locator('.reefpi-display-panel').getByText('Display', { exact: true })).toBeVisible()
      const slider = page.getByRole('slider', { name: 'Brightness' })
      await expect(slider).toHaveValue('128')
      await expectWithinViewport(page, page.locator('.reefpi-settings-address'))
      await expectMinTapTarget(page.getByRole('button', { name: 'Turn off' }))
      await expectNoHorizontalOverflow(page, viewport.width)
    }
  }

  expect(problems).toEqual([])
})

test('UX regression: configuration sections follow the page heading', async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    await seedConfiguration(api)
  } finally {
    await api.dispose()
  }
  for (const section of ['drivers', 'telemetry', 'about']) {
    await page.goto('/configuration/' + section)
    await expect(page.locator('section :is(h2, h3)').first()).toBeVisible()
    expect(await page.locator('h1, h2, h3').evaluateAll(headings =>
      headings.slice(0, 2).map(heading => heading.tagName)
    ), section).toEqual(['H1', 'H2'])
  }
})
