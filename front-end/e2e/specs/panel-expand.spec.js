const { test, expect } = require('@playwright/test')
const { createSmokeApi, seedFullSmokeConfiguration } = require('../fixtures/apiSeed')
const { NavBar } = require('../pages/navBar')

// ATO, pH and temperature show a read-only summary before entering edit mode.
const panels = [
  { tab: 'ato', title: 'Biocube29 ATO', summary: 'Sensor & timing' },
  { tab: 'ph', title: 'Biocube29 pH', summary: 'Probe & sampling' },
  { tab: 'temperature', title: 'Biocube29 Temperature', summary: 'Sensor & sampling' }
]

test('expanding ATO, pH and temperature panels shows the intended details without crashing', async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    await seedFullSmokeConfiguration(api)
  } finally {
    await api.dispose()
  }

  const navBar = new NavBar(page)
  await page.goto('/')
  await navBar.expectShell()

  for (const panel of panels) {
    await navBar.open(panel.tab)
    await page.getByText(panel.title, { exact: true }).click()
    await expect(page.getByRole('heading', { name: panel.summary })).toBeVisible()
    await expect(page.locator('li form')).toHaveCount(0)
    await expect(page.getByText(/Something went wrong|This page could not be shown/)).toHaveCount(0)
  }
})

test('UX regression: reject malformed sensor values and preserve valid raw counts', async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    await seedFullSmokeConfiguration(api, { fileDrivers: true })
  } finally {
    await api.dispose()
  }
  const date = new Date(Date.now() - 6 * 3600000)
  const pad = value => String(value).padStart(2, '0')
  const time = date.toLocaleString('en-US', { month: 'short' }) + '-' + pad(date.getDate()) +
    '-' + pad(date.getHours()) + ':' + pad(date.getMinutes()) + ', ' + date.getFullYear()
  await page.route('**/api/tcs/*/usage', route => route.fulfill({ json: { current: [] } }))
  await page.route('**/api/tcs/*/read', route => route.fulfill({ json: { value: 'bad' } }))
  await page.goto('/temperature')
  await page.getByText('Biocube29 Temperature', { exact: true }).first().click()
  await expect(page.getByText('Invalid reading ignored.')).toBeVisible()
  await expect(page.getByRole('meter')).toHaveCount(0)
  await page.route('**/api/phprobes', async route => {
    const response = await route.fetch()
    const probes = await response.json()
    await route.fulfill({ json: probes.map(probe => ({ ...probe, control: false, chart: { unit: 'counts' } })) })
  })
  await page.route('**/api/phprobes/*/readings', route => route.fulfill({
    json: { current: [{ time, value: -32768 }, { time, value: 'bad' }] }
  }))
  await page.goto('/ph')
  await page.getByText('Biocube29 pH', { exact: true }).first().click()
  await expect(page.getByText(/Invalid reading ignored/)).toBeVisible()
  await expect(page.getByText('-32768 counts', { exact: true })).toBeVisible()
  await expect(page.getByText('bad counts')).toHaveCount(0)
})
