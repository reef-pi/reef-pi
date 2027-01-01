const { test, expect } = require('@playwright/test')
const { createSmokeApi, seedFullSmokeConfiguration } = require('../fixtures/apiSeed')
const { NavBar } = require('../pages/navBar')

test('saved dashboard charts load without automatic overview requests', async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    await seedFullSmokeConfiguration(api)
  } finally {
    await api.dispose()
  }

  const failed = []
  page.on('response', response => {
    if (response.status() >= 400) failed.push(`${response.status()} ${response.url()}`)
  })

  await page.goto('/')
  await new NavBar(page).expectShell()
  const dashboard = page.getByTestId('smoke-dashboard-v2')
  for (const name of ['Biocube29 Temperature', 'Biocube29 pH', 'Biocube29 ATO']) {
    await expect(dashboard.getByText(name, { exact: false })).toBeVisible()
  }
  await expect(dashboard.getByRole('group', { name: 'Saved equipment panel' })).toHaveCount(1)
  const requests = await page.evaluate(() => performance.getEntriesByType('resource').map(entry => entry.name))
  expect(requests.filter(url => /\/api\/telemetry\/(temperature.display|ph.display|ato.reservoir)/.test(url))).toEqual([])
  expect(failed).toEqual([])
})

test('saved cells keep their own stale, failed and empty reading states', async ({ page }) => {
  const grid = {
    row: 2,
    column: 2,
    width: 430,
    height: 220,
    grid_details: [
      [{ type: 'temp_current', id: '1' }, { type: 'ph_current', id: '2' }],
      [{ type: 'ato', id: '3' }, { type: 'temp_current', id: '4' }]
    ]
  }
  const fixtures = {
    capabilities: { dashboard: true, temperature: true, ph: true, ato: true },
    dashboard: grid,
    tcs: [{ id: '1', name: 'Planted tank', chart: {} }, { id: '4', name: 'Nursery', chart: {} }],
    'tcs/1/usage': { current: [{ time: 'Jan-01-09:00, 2024', value: 24 }] },
    'tcs/4/usage': { current: [] },
    phprobes: [{ id: '2', name: 'Water pH', enable: true }],
    atos: [{ id: '3', name: 'Reservoir' }],
    'atos/3/usage': { historical: [] }
  }
  for (const [path, json] of Object.entries(fixtures)) {
    await page.route('**/api/' + path, route => route.fulfill({ json }))
  }
  await page.route('**/api/phprobes/2/readings', route => route.fulfill({ status: 500, json: {} }))
  await page.goto('/')
  const dashboard = page.getByTestId('smoke-dashboard-v2')
  await expect(dashboard).toContainText('Planted tank — Last recorded')
  // Each cell is framed and titled; an empty or failed one says so below its title (#3592).
  const cells = dashboard.getByTestId('dashboard-cell')
  await expect(cells).toHaveCount(4)
  await expect(cells.locator('.h6')).toHaveText([/^Planted tank — Last recorded/, 'Water pH', 'Reservoir', 'Nursery'])
  await expect(cells.nth(1).locator('.reefpi-dashboard-cell__empty')).toHaveText(/^History unavailable/)
  await expect(cells.nth(2).locator('.reefpi-dashboard-cell__empty')).toHaveText(/^No top-off usage yet/)
  await expect(cells.nth(3).locator('.reefpi-dashboard-cell__empty')).toHaveText('No temperature readings yet')
  await expect(dashboard.locator(':scope > div')).toHaveCount(2)
})

test('the system chart legend lists each series apart, with the chart date format (#3594)', async ({ page }) => {
  await page.route('**/api/dashboard', route => route.fulfill({ json: { row: 1, column: 1, width: 500, height: 240, grid_details: [[{ type: 'health', id: 'current' }]] } }))
  await page.goto('/')
  const latest = page.getByTestId('smoke-dashboard-v2').locator('.health-chart-latest')
  await expect(latest.locator('time')).toHaveText(/^[A-Z][a-z]{2} \d{1,2}, \d{4} \d{2}:\d{2}$/)
  await expect(latest.getByRole('listitem')).toHaveCount(3)
  await expect(latest.getByRole('listitem').first()).toHaveText(/^Load \(5 min\)\s*\S+$/)
})

test('a chart whose usage is not recorded yet says so instead of drawing empty axes (#3593)', async ({ page }) => {
  const fixtures = {
    capabilities: { dashboard: true, lighting: true, doser: true, journal: true },
    dashboard: { row: 1, column: 3, width: 300, height: 200, grid_details: [[{ type: 'lights', id: '1' }, { type: 'doser', id: '2' }, { type: 'journal', id: '3' }]] },
    lights: [{ id: '1', name: 'Kessil', enable: true, jack: '1', channels: { 0: { name: 'Blue', color: '#0000ff', pin: 0, min: 0, max: 100, profile: { type: 'fixed', config: { value: 0 } } } } }],
    'doser/pumps': [{ id: '2', name: 'Kalk' }],
    journal: [{ id: '3', name: 'Nitrate', unit: 'ppm' }]
  }
  for (const [path, json] of Object.entries(fixtures)) {
    await page.route('**/api/' + path, route => route.fulfill({ json }))
  }
  for (const path of ['lights/1/usage', 'doser/pumps/2/usage', 'journal/3/usage']) {
    await page.route('**/api/' + path, route => route.fulfill({ status: 404, body: 'not found' }))
  }
  await page.goto('/')
  const empty = page.getByTestId('smoke-dashboard-v2').getByTestId('chart-empty')
  await expect(empty).toHaveCount(3)
  await expect(empty.locator('.h6')).toHaveText(['Kessil', /^Kalk/, 'Nitrate'])
  await expect(empty.getByRole('status')).toHaveText(['No data yet', 'No data yet', 'No data yet'])
  await expect(page.getByTestId('smoke-dashboard-v2').locator('.recharts-wrapper')).toHaveCount(0)
})
