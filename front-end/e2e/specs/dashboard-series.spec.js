const { test, expect } = require('@playwright/test')
const { createSmokeApi, seedFullSmokeConfiguration } = require('../fixtures/apiSeed')
const { NavBar } = require('../pages/navBar')

// Make a seeded probe sample every second so readings accumulate quickly in dev mode.
async function speedUp (api, path, name, overrides = {}) {
  const items = await (await api.get(path)).json()
  const item = items.find(entry => entry.name === name)
  expect(item, `${name} should be seeded`).toBeTruthy()
  const response = await api.post(`${path}/${item.id}`, { data: { ...item, period: 1, ...overrides } })
  expect(response.ok(), `updating ${name}`).toBeTruthy()
}

test.describe('dashboard series', () => {
  let api

  test.beforeEach(async ({ baseURL }) => {
    api = await createSmokeApi(baseURL)
    await seedFullSmokeConfiguration(api)
  })

  test.afterEach(async () => {
    await api.dispose()
  })

  test('temperature and pH probes get recorded readings; ATO stays empty', async ({ page }) => {
    await speedUp(api, '/api/tcs', 'Biocube29 Temperature')
    // The seeded pH probe is disabled and drives macros; sample only, without control.
    await speedUp(api, '/api/phprobes', 'Biocube29 pH', { enable: true, control: false })

    for (const metric of ['temperature.display', 'ph.display']) {
      await expect.poll(async () => {
        const response = await api.get(`/api/telemetry/${metric}?range=1h`)
        expect(response.ok()).toBeTruthy()
        return (await response.json()).length
      }, { message: `${metric} should accumulate readings`, timeout: 30000 }).toBeGreaterThan(0)

      const points = await (await api.get(`/api/telemetry/${metric}?range=1h`)).json()
      expect(typeof points[0].t).toBe('number')
      expect(typeof points[0].v).toBe('number')
    }

    expect(await (await api.get('/api/telemetry/ato.reservoir?range=1h')).json()).toEqual([])

    const navBar = new NavBar(page)
    await page.goto('/')
    await navBar.expectShell()
    await expect(page.getByTestId('smoke-dashboard-v2').getByText(/Biocube29 Temperature/)).toBeVisible()
    await expect(page.getByRole('button', { name: /retry/i })).toHaveCount(0)
  })
})

test('UX regression: saved chart tooltips fit after a desktop to mobile resize', async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    await seedFullSmokeConfiguration(api, { fileDrivers: true })
  } finally {
    await api.dispose()
  }
  const current = Array.from({ length: 60 }, (_, i) => ({
    time: 'Jul-01-10:' + String(i).padStart(2, '0') + ', 2024',
    cpu: i / 10,
    memory: 35,
    cpu_temp: 42
  }))
  await page.route('**/api/health_stats', route => route.fulfill({ json: { current } }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  const chart = page.locator('.recharts-wrapper').filter({ has: page.locator('.recharts-line') }).last()
  await expect(chart.locator('.recharts-line')).toHaveCount(3)
  await expect(chart).toBeVisible()
  const box = await chart.boundingBox()
  await chart.hover({ position: { x: Math.floor(box.width * 0.65), y: 100 } })
  await expect(chart.locator('.recharts-tooltip-wrapper')).toBeVisible()
  await page.mouse.move(0, 0)
  for (const width of [768, 390, 320, 768]) {
    await page.setViewportSize({ width, height: 844 })
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
})
