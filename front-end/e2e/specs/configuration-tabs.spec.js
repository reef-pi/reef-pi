const { test, expect } = require('@playwright/test')
const { createSmokeApi, seedConfiguration } = require('../fixtures/apiSeed')
const { NavBar } = require('../pages/navBar')
const { ConfigurationPage } = require('../pages/configurationPage')

// Ids come from configRoutes in front-end/src/configuration/main.jsx; 'nomatch' is the Settings index route.
const subtabs = [
  { key: 'nomatch', path: /\/configuration$/, texts: ['Name', 'Interface', 'Language', 'Allow cross-origin requests (CORS)'] },
  { key: 'connectors', path: /\/configuration\/connectors$/, texts: ['Add connector', 'O1', 'O2'] },
  { key: 'telemetry', path: /\/configuration\/telemetry$/, texts: ['Adafruit.IO', 'MQTT', 'Email alerts'] },
  { key: 'authentication', path: /\/configuration\/authentication$/, texts: ['Credentials', 'Username', 'Password'] },
  { key: 'drivers', path: /\/configuration\/drivers$/, texts: ['pca9685', 'hs103', 'Raspberry Pi'] },
  { key: 'errors', path: /\/configuration\/errors$/, texts: ['Errors', 'Time', 'Module', 'Message', 'Clear all'] },
  { key: 'admin', path: /\/configuration\/admin$/, texts: ['Account', 'Controller service', 'System power', 'Database', 'Software update'] },
  { key: 'about', path: /\/configuration\/about$/, texts: ['Product', 'Controller status', 'Version', 'Website'] }
]

test.describe('configuration sub-tabs', () => {
  let api
  let page
  let configuration
  let problems

  test.beforeAll(async ({ browser, baseURL }) => {
    api = await createSmokeApi(baseURL)
    await seedConfiguration(api)
    page = await browser.newPage({ baseURL, storageState: 'front-end/e2e/.auth/user.json' })
    problems = []
    page.on('pageerror', error => problems.push(`pageerror: ${error.message}`))
    page.on('response', response => {
      if (response.status() >= 400) {
        problems.push(`${response.status()} ${response.url()}`)
      }
    })
    await page.route('**/api/errors', async route => {
      if (route.request().method() !== 'GET') return route.continue()
      await route.fulfill({
        json: [
          { id: 'alert:heater', time: '2026-11-28 08:15', message: 'Heater temperature exceeded the configured limit', count: 3 },
          { id: 'mystery_probe:7', time: '2026-11-28 08:20', message: 'Unrecognized probe returned an invalid sample', count: 1 }
        ]
      })
    })
    const navBar = new NavBar(page)
    configuration = new ConfigurationPage(page, navBar)
    await page.goto('/')
    await navBar.expectShell()
  })

  test.afterAll(async () => {
    await page.close()
    await api.dispose()
  })

  for (const subtab of subtabs) {
    test(`${subtab.key} renders without errors`, async () => {
      await configuration.open(subtab.key)
      await expect(page).toHaveURL(subtab.path)
      for (const text of subtab.texts) {
        await expect(page.locator('#main-panel')).toContainText(text)
      }
      await expect(page.getByText(/Something went wrong|This page could not be shown/)).toHaveCount(0)
      expect(problems).toEqual([])
    })
  }

  test('errors expose readable rows and accessible dismiss actions', async () => {
    await configuration.open('errors')
    const history = page.getByRole('list', { name: 'Error history' })
    await expect(history).toContainText('Alert')
    await expect(history).toContainText('Mystery probe 7')
    await expect(history).toContainText('3x')
    await expect(page.getByRole('button', { name: 'Dismiss Alert error' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Dismiss Mystery probe 7 error' })).toBeVisible()
    await expect(page.getByText('No errors recorded')).toHaveCount(0)
  })

  test('admin explains consequences and about groups controller information', async () => {
    await configuration.open('admin')
    await expect(page.getByText('Restart the reef-pi service without rebooting the host.')).toBeVisible()
    await expect(page.getByText('Restart the host operating system. Control will be unavailable while it restarts.')).toBeVisible()
    await expect(page.getByText('Replace the current database with the selected backup.')).toBeVisible()

    await configuration.open('about')
    await expect(page.getByRole('heading', { name: 'Product' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Controller status' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'reef-pi.com' })).toHaveAttribute('href', 'http://reef-pi.com')
    await expect(page.getByRole('link', { name: 'github.com/reef-pi/reef-pi' })).toHaveAttribute('href', 'https://github.com/reef-pi/reef-pi')
  })

  test('about shows the running version from /api/info', async () => {
    const response = await api.get('/api/info')
    await expect(response).toBeOK()
    const info = await response.json()
    await configuration.open('about')
    const product = page.locator('.reefpi-controller-summary__section').filter({ hasText: 'Product' })
    await expect(product).toContainText(info.version)
  })

  test('settings change persists across reload and is restored', async () => {
    const originalResponse = await api.get('/api/settings')
    await expect(originalResponse).toBeOK()
    const original = await originalResponse.json()

    try {
      await configuration.open('nomatch')
      const cors = page.locator('#cors')
      await expect(cors).toBeVisible()
      const before = await cors.isChecked()
      expect(Boolean(original.cors)).toBe(before)

      const saved = page.waitForResponse(response => (
        response.url().endsWith('/api/settings') && response.request().method() !== 'GET'
      ))
      await cors.setChecked(!before)
      await page.locator('#systemUpdateSettings').click()
      expect((await saved).ok()).toBeTruthy()

      const updated = await (await api.get('/api/settings')).json()
      expect(Boolean(updated.cors)).toBe(!before)

      await page.reload()
      await configuration.open('nomatch')
      await expect(page.locator('#cors')).toBeChecked({ checked: !before })
    } finally {
      const restore = await api.post('/api/settings', { data: original })
      expect(restore.ok()).toBeTruthy()
    }
  })
})

test('UX regression: the address label focuses the unique controller textbox', async ({ page }) => {
  await page.goto('/configuration')
  const address = page.getByRole('textbox', { name: 'Address', exact: true })
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(page.locator('#to-row-address')).toHaveCount(1)
    await expect(page.getByRole('group', { name: 'Protocol' })).toBeVisible()
    await page.locator('label[for="to-row-address"]').click()
    await expect(address).toBeFocused()
  }
})

test('UX regression: the selected settings tab stays visible across navigation and resize', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 })
  await page.goto('/configuration/admin')
  const admin = page.locator('#config-admin[aria-current="page"]')
  const visible = () => admin.evaluate(link => {
    const tab = link.getBoundingClientRect()
    const strip = link.closest('ul').getBoundingClientRect()
    return tab.width > 0 && tab.left >= Math.max(0, strip.left) && tab.right <= Math.min(innerWidth, strip.right)
  })
  await expect.poll(visible).toBe(true)
  await page.locator('#config-nomatch').click()
  await expect(page.locator('#config-nomatch')).toHaveAttribute('aria-current', 'page')
  await page.goBack()
  await expect.poll(visible).toBe(true)
  await page.setViewportSize({ width: 1440, height: 760 })
  await page.setViewportSize({ width: 320, height: 760 })
  await expect.poll(visible).toBe(true)

  // A rapid round trip can reset scrollLeft while the strip ends the
  // frame at its original width. ResizeObserver then has no size change.
  await admin.evaluate(async link => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    link.closest('ul').scrollLeft = 0
    window.dispatchEvent(new Event('resize'))
  })
  await expect.poll(visible).toBe(true)
})
