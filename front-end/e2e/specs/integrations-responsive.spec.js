const { test, expect } = require('@playwright/test')
const { createSmokeApi, seedFullSmokeConfiguration } = require('../fixtures/apiSeed')
const { InstancesPage } = require('../pages/instancesPage')

const THEMES = ['light', 'dark', 'actinic', 'classic']
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 }
]

async function expectNoHorizontalOverflow (page, width) {
  await expect.poll(() => page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth
  }))).toEqual({ clientWidth: width, scrollWidth: width })
}

test('integration pages stay usable across themes and target widths', async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    await seedFullSmokeConfiguration(api)
  } finally {
    await api.dispose()
  }

  const instances = new InstancesPage(page, null)
  await instances.installApiFixture()
  await page.route('**/api/telemetry/test_message', route => route.fulfill({ json: {} }))
  await page.route('**/api/telemetry', async route => {
    if (route.request().method() !== 'GET') return route.fulfill({ json: {} })
    await route.fulfill({
      json: {
        historical_limit: 720,
        current_limit: 100,
        throttle: 10,
        notify: true,
        mailer: { server: 'smtp.example.com', port: 587, from: 'reef@example.com', to: ['owner@example.com'], username: '', password: '' },
        adafruitio: { enable: true, user: 'reef', token: 'token', prefix: 'tank' },
        mqtt: { enable: true, server: 'mqtt.example.com', username: '', client_id: 'reef-pi', password: '', qos: 0, prefix: 'reef', retained: false }
      }
    })
  })

  await page.goto('/')
  for (const theme of THEMES) {
    await page.evaluate(value => window.localStorage.setItem('reefpi.theme', value), theme)

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport)

      await page.goto('/configuration/drivers')
      await expect(page.locator('#config-drivers')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Driver actions' }).first()).toBeVisible()
      await expect(page.getByText(/dependent connector/).first()).toBeVisible()
      await expectNoHorizontalOverflow(page, viewport.width)

      await page.goto('/configuration/connectors')
      await expect(page.getByTestId('smoke-connector-add')).toBeVisible()
      await expect(page.locator('.connector-channel-list').first()).toBeVisible()
      await expectNoHorizontalOverflow(page, viewport.width)

      await page.goto('/configuration/telemetry')
      await expect(page.locator('#config-telemetry')).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Prometheus and retention' })).toBeVisible()
      await page.locator('#send-test-email').click()
      await expect(page.getByRole('status')).toContainText('Test message sent.')
      await expectNoHorizontalOverflow(page, viewport.width)

      await page.goto('/manager')
      await expect(page.getByRole('heading', { name: 'Instances' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Instance actions' }).first()).toBeVisible()
      await expectNoHorizontalOverflow(page, viewport.width)
    }
  }
})

for (const viewport of VIEWPORTS) {
  test(`Telemetry leads to the Prometheus switch at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await page.goto('/configuration/telemetry')
    await page.getByRole('link', { name: 'Prometheus settings' }).click()
    const toggle = page.getByRole('checkbox', { name: 'Enable Prometheus' })
    await expect(toggle).toBeFocused()
    await expect(toggle).toBeInViewport()
    await expect(page.locator('#systemUpdateSettings')).toBeDisabled()
    await expectNoHorizontalOverflow(page, viewport.width)
  })
}
