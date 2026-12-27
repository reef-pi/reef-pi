const { test, expect } = require('@playwright/test')
const { createSmokeApi, seedFullSmokeConfiguration } = require('../fixtures/apiSeed')
const { expectNoHorizontalOverflow, expectMinTapTarget, setTheme } = require('../fixtures/responsiveAssertions')

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const RANGES = [
  ['1h', 'Showing last 1 hour', 1],
  ['6h', 'Showing last 6 hours', 2],
  ['1d', 'Showing last 1 day', 3],
  ['7d', 'Showing last 7 days', 4],
  ['30d', 'Showing last 30 days', 5]
]
const ROUTES = [
  { path: '/temperature', name: 'Biocube29 Temperature', unit: '°F' },
  { path: '/ato', name: 'Biocube29 ATO', unit: 's' },
  { path: '/ph', name: 'Biocube29 pH', unit: 'pH' }
]

function timestamp (epoch) {
  const date = new Date(epoch)
  return `${MONTHS[date.getMonth()]}-${String(date.getDate()).padStart(2, '0')}-${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}, ${date.getFullYear()}`
}

function samples (now, values) {
  const ages = [30 * 60000, 3 * 3600000, 12 * 3600000, 3 * 86400000, 15 * 86400000]
  return ages.map((age, index) => ({ time: timestamp(now - age), value: values[index], pump: values[index] }))
}

async function openChart (page, route) {
  await page.goto(route.path)
  const row = page.locator('[data-controller-row="true"]').filter({ hasText: route.name })
  await row.getByText(route.name, { exact: true }).click()
  const chart = row.locator('.reefpi-detail-chart')
  await expect(chart).toBeVisible()
  return chart
}

test.beforeEach(async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    await seedFullSmokeConfiguration(api)
  } finally {
    await api.dispose()
  }

  const now = Date.now()
  const temperature = samples(now, [78.5, 78.3, 78.1, 77.9, 77.7])
  const ph = samples(now, [8.2, 8.15, 8.1, 8.05, 8])
  const ato = samples(now, [5, 4, 3, 2, 1])

  await page.route('**/api/tcs/*/usage', route => route.fulfill({
    json: { current: temperature.slice(0, 3), historical: temperature.slice(2) }
  }))
  await page.route('**/api/phprobes/*/readings', route => route.fulfill({
    json: { current: ph.slice(0, 3), historical: ph.slice(2) }
  }))
  await page.route('**/api/atos/*/usage', route => route.fulfill({
    json: { current: [], historical: ato }
  }))
})

test('detail charts expose axes, units, full timestamps, and five true time domains', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })

  for (const route of ROUTES) {
    const chart = await openChart(page, route)
    await expect(chart.locator('[data-axis="x"]')).toHaveCount(1)
    await expect(chart.locator('[data-axis="y"]')).toHaveCount(1)

    for (const [range, extent, expectedPoints] of RANGES) {
      const input = chart.locator(`input[value="${range}"]`)
      await input.locator('xpath=..').click()
      await expect(input).toBeChecked()
      await expect(chart.locator('output')).toContainText(extent)
      await expect.poll(async () => {
        const value = await chart.locator('polyline').getAttribute('points')
        return value.trim().split(/\s+/).length
      }).toBe(expectedPoints)
    }

    const svg = chart.getByRole('img')
    await svg.focus()
    await page.keyboard.press('End')
    await expect(svg).toContainText(new Date().getFullYear().toString())
    await expect(svg).toContainText(route.unit)
  }

  await page.goto('/')
  await expect(page.locator('.grid-cell [data-axis]')).toHaveCount(0)
})

test('detail charts stay operable and unclipped on touch and keyboard layouts', async ({ page }) => {
  for (const theme of ['light', 'dark', 'actinic', 'classic']) {
    await page.goto('/')
    await setTheme(page, theme)
    for (const viewport of [{ width: 390, height: 844 }, { width: 667, height: 375 }]) {
      await page.setViewportSize(viewport)
      for (const route of ROUTES) {
        const chart = await openChart(page, route)
        await expectNoHorizontalOverflow(page, viewport.width)
        for (const label of await chart.locator('.reefpi-range-selector label').all()) {
          await expectMinTapTarget(label)
        }

        const lastRange = chart.locator('input[value="30d"]')
        await lastRange.focus()
        await expect(lastRange.locator('xpath=..')).toHaveCSS('outline-style', 'solid')

        const svg = chart.getByRole('img')
        const box = await svg.boundingBox()
        await svg.dispatchEvent('pointerdown', {
          pointerType: 'touch',
          clientX: box.x + box.width - 20,
          clientY: box.y + box.height / 2
        })
        await expect(svg).toContainText(route.unit)
      }
    }
  }
})
