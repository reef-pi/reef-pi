const { test, expect } = require('@playwright/test')
const AxeBuilder = require('@axe-core/playwright').default
const { createSmokeApi, seedFullSmokeConfiguration, updateDashboard } = require('../fixtures/apiSeed')
const { expectNoHorizontalOverflow, expectMinTapTarget, setTheme } = require('../fixtures/responsiveAssertions')

test('configures and restores Stat sources alongside a legacy chart', async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const api = await createSmokeApi(baseURL)
  let seeded
  try {
    seeded = await seedFullSmokeConfiguration(api)
  } finally {
    await api.dispose()
  }
  const { temperature, phProbe, ato, timer, macros } = seeded
  let temperatureReads = 0
  await page.route(`**/api/tcs/${temperature.id}/read`, route => {
    temperatureReads++
    return route.fulfill({ json: { value: 78.5 } })
  })
  await page.route(`**/api/phprobes/${phProbe.id}/read`, route => route.fulfill({ json: { value: 8.12 } }))
  await page.route(`**/api/inlets/${ato.inlet}/read`, route => {
    expect(route.request().method()).toBe('POST')
    return route.fulfill({ json: 0 })
  })
  await page.route(`**/api/macros/${macros[0].id}`, route => route.fulfill({
    json: { ...macros[0], runtime: { state: 'running', step: 2, total: 3, step_type: 'wait' } }
  }))
  const sources = [
    [`temperature:${temperature.id}`, '78.50 °F'],
    [`ph:${phProbe.id}`, '8.12 pH'],
    [`ato:${ato.id}`, 'Low'],
    [`timer:${timer.id}`, 'Enabled'],
    [`macro:${macros[0].id}`, 'Running']
  ]

  await page.goto('/')
  await page.getByTestId('smoke-dashboard-configure').click()
  const cells = page.locator('.reef-pi-grid .grid-cell')
  const statCells = [0, 1, 2, 4, 5]
  for (const [index, [source]] of sources.entries()) {
    const cell = cells.nth(statCells[index])
    await cell.getByRole('button').first().click()
    await page.getByRole('menuitem', { name: 'Stat', exact: true }).click()
    const select = cell.getByRole('combobox', { name: 'Stat source' })
    await select.selectOption(source)
    await expect(select).toHaveValue(source)
    await expectMinTapTarget(select)
  }
  const saved = page.waitForResponse(response => response.url().endsWith('/api/dashboard') && response.request().method() === 'POST')
  await page.getByTestId('smoke-dashboard-save').click()
  expect((await saved).ok()).toBe(true)
  await page.reload()
  await expect(page.getByRole('combobox', { name: 'Stat source' })).toHaveCount(5)
  for (const [index, [source]] of sources.entries()) {
    await expect(page.getByRole('combobox', { name: 'Stat source' }).nth(index)).toHaveValue(source)
  }
  expect(temperatureReads).toBe(0)

  await page.getByTestId('smoke-dashboard-configure').click()
  const stats = page.getByTestId('dashboard-stat')
  for (const [index, [, value]] of sources.entries()) {
    await expect(stats.nth(index).getByTestId('stat-value')).toHaveText(value)
    await expect(stats.nth(index).locator('time')).toHaveAttribute('datetime', /T.*Z$/)
  }
  await expect(stats.nth(2)).toContainText('Inlet value 0')
  await expect(stats.nth(3)).toContainText('Execution status unavailable')
  await expect(stats.nth(4)).toContainText('Step 2 of 3 · wait')
  await expect(page.getByRole('group', { name: 'Saved equipment panel' })).toBeVisible()
  await expectNoHorizontalOverflow(page, 1440)
  await page.screenshot({ path: testInfo.outputPath('stat-desktop.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  for (const theme of ['light', 'dark', 'actinic', 'classic']) {
    await setTheme(page, theme)
    await expect(stats.last().getByTestId('stat-value')).toHaveText('Running')
    await expectNoHorizontalOverflow(page, 390)
    const axe = await new AxeBuilder({ page }).include('.reefpi-dashboard-stat').withTags(['wcag2a', 'wcag2aa']).analyze()
    expect(axe.violations, theme).toEqual([])
    if (theme === 'dark') {
      await page.screenshot({ path: testInfo.outputPath('stat-mobile-dark.png') })
    }
  }
})

test('Stat shares requests and distinguishes loading, unavailable and stale readings', async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  let temperature
  try {
    const seeded = await seedFullSmokeConfiguration(api)
    temperature = seeded.temperature
    const stat = { type: 'stat', id: `temperature:${temperature.id}` }
    await updateDashboard(api, {
      row: 2,
      column: 2,
      width: 360,
      height: 240,
      grid_details: [[stat, stat], [{ type: 'stat', id: 'none' }, { type: 'stat', id: 'timer:missing' }]]
    })
  } finally {
    await api.dispose()
  }
  let release
  const responseGate = new Promise(resolve => { release = resolve })
  let reads = 0
  await page.route(`**/api/tcs/${temperature.id}/read`, async route => {
    reads++
    if (reads === 1) {
      await responseGate
      await route.fulfill({ json: { value: 0 } })
    } else {
      await route.fulfill({ status: 503, json: {} })
    }
  })
  await page.clock.install()
  await page.goto('/')
  const stats = page.getByTestId('dashboard-stat')
  try {
    await expect(stats.first()).toContainText('Checking source')
    await expect(stats.nth(1)).toContainText('Checking source')
  } finally {
    release()
  }
  await expect(stats.first().getByTestId('stat-value')).toHaveText('0.00 °F')
  await expect(stats.nth(1).getByTestId('stat-value')).toHaveText('0.00 °F')
  await expect(page.locator('.reefpi-dashboard-stat[data-state="unconfigured"]')).toHaveCount(2)
  expect(reads).toBe(1)
  await page.clock.fastForward(16000)
  await expect(stats.first()).toContainText('Refresh failed')
  await expect(stats.first().getByTestId('stat-value')).toHaveText('0.00 °F')
  expect(reads).toBe(2)
  await page.clock.fastForward(46000)
  await expect(stats.first()).toContainText('Stale')
})

test('macro Stat reads an authenticated runtime snapshot from the controller', async ({ page, browser, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  let path
  try {
    await seedFullSmokeConfiguration(api)
    const created = await api.put('/api/macros', {
      data: { name: 'Wait-only Stat fixture', steps: [{ type: 'wait', config: { duration: 6 } }] }
    })
    expect(created.ok()).toBe(true)
    const macro = await created.json()
    path = `/api/macros/${macro.id}`
    await updateDashboard(api, {
      row: 1,
      column: 1,
      width: 360,
      height: 240,
      grid_details: [[{ type: 'stat', id: `macro:${macro.id}` }]]
    })
  } finally {
    await api.dispose()
  }
  const anonymous = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } })
  try {
    expect((await anonymous.request.get(path)).status()).toBe(401)
  } finally {
    await anonymous.close()
  }
  const stat = page.getByTestId('dashboard-stat')
  await page.goto('/')
  await expect(stat.getByTestId('stat-value')).toHaveText('Idle')
  const run = page.request.post(path + '/run')
  try {
    await expect.poll(async () => (await (await page.request.get(path)).json()).runtime).toMatchObject({
      state: 'running', step: 1, total: 1, step_type: 'wait'
    })
    await page.reload()
    await expect(stat.getByTestId('stat-value')).toHaveText('Running')
    await expect(stat).toContainText('Step 1 of 1 · wait')
  } finally {
    expect((await run).ok()).toBe(true)
  }
  await page.reload()
  await expect(stat.getByTestId('stat-value')).toHaveText('Idle')
  await expect(stat).not.toContainText('Step 1 of 1')
})
