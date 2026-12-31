const { test, expect } = require('@playwright/test')
const { createSmokeApi, seedFullSmokeConfiguration } = require('../fixtures/apiSeed')
const { confirmDialog } = require('../fixtures/e2eAssertions')
const { NavBar } = require('../pages/navBar')
const { TemperaturePage } = require('../pages/temperaturePage')
const { PhPage } = require('../pages/phPage')
const { AtoPage } = require('../pages/atoPage')

async function findByName (api, path, name) {
  const response = await api.get(path)
  await expect(response).toBeOK()
  return (await response.json()).find(item => item.name === name)
}

async function openPanelAction (page, name, action) {
  await page.getByRole('button', { name: `Actions for ${name}` }).click()
  await page.getByRole('menuitem', { name: action }).click()
}

async function savePanelEdit (page, panel, name, fill, submitTestId) {
  const legacyEdit = page.locator(`#edit-${panel}`)
  if (await legacyEdit.count()) await legacyEdit.click()
  else await openPanelAction(page, name, 'Edit')
  await fill()
  await page.getByTestId(submitTestId).click()
}

async function deletePanel (page, panel, name) {
  const legacyDelete = page.locator(`#delete-${panel}`)
  if (await legacyDelete.count()) await legacyDelete.click()
  else await openPanelAction(page, name, 'Delete')
  await confirmDialog(page)
  await expect(page.getByText(name, { exact: true })).toHaveCount(0)
}

test.describe('sensor module create, edit and delete round trips', () => {
  let api
  let navBar

  test.beforeEach(async ({ page, baseURL }) => {
    api = await createSmokeApi(baseURL)
    await seedFullSmokeConfiguration(api)
    navBar = new NavBar(page)
    await page.goto('/')
    await navBar.expectShell()
  })

  test.afterEach(async () => {
    await api.dispose()
  })

  test('temperature saves Yes/No selects as booleans', async ({ page }) => {
    const temperature = new TemperaturePage(page, navBar)
    await temperature.open()
    await page.getByTestId('smoke-temperature-add-toggle').click()
    await page.getByTestId('smoke-temperature-name').fill('Select Temp')
    await page.getByTestId('smoke-temperature-sensor').selectOption('28-devmodeenable')
    await page.getByTestId('smoke-temperature-period').fill('60')
    await page.locator('select[name="fahrenheit"]').selectOption('false')
    await page.locator('select[name="enable"]').selectOption('false')
    await page.locator('select[name="alerts"]').selectOption('false')
    await page.getByTestId('smoke-temperature-submit').click()

    await expect.poll(() => findByName(api, '/api/tcs', 'Select Temp')).toBeTruthy()
    const saved = await findByName(api, '/api/tcs', 'Select Temp')
    expect([saved.fahrenheit, saved.enable, saved.notify.enable]).toEqual([false, false, false])
  })

  test('temperature', async ({ page }) => {
    const temperature = new TemperaturePage(page, navBar)
    await temperature.open()
    await temperature.create({ name: 'Smoke Temp', sensor: '28-devmodeenable', period: '120', heater: 'Heater', cooler: 'Fan', min: '78.5', max: '79.3' })

    const created = await findByName(api, '/api/tcs', 'Smoke Temp')
    expect(created).toBeTruthy()
    const panel = `panel-temperature-${created.id}`

    // The panel renders its chart/gauge area with no readings yet.
    await page.getByText('Smoke Temp', { exact: true }).click()
    await expect(page.getByText(/Something went wrong|This page could not be shown/)).toHaveCount(0)

    await savePanelEdit(page, panel, 'Smoke Temp', async () => {
      await page.getByTestId('smoke-temperature-name').fill('Smoke Temp 2')
      await page.getByTestId('smoke-temperature-max').fill('80')
    }, 'smoke-temperature-submit')
    await expect.poll(async () => (await findByName(api, '/api/tcs', 'Smoke Temp 2'))?.max).toBe(80)

    await deletePanel(page, panel, 'Smoke Temp 2')
    await expect.poll(() => findByName(api, '/api/tcs', 'Smoke Temp 2')).toBeUndefined()
  })

  test('ph', async ({ page }) => {
    const ph = new PhPage(page, navBar)
    await ph.open()
    await ph.create({ name: 'Smoke pH', period: '5', analogInput: 'AI2', min: '7.5', max: '8.5', control: 'equipment', lowerFunction: 'Heater', upperFunction: 'Fan' })

    const created = await findByName(api, '/api/phprobes', 'Smoke pH')
    expect(created).toBeTruthy()
    const panel = `panel-ph-${created.id}`

    await page.getByText('Smoke pH', { exact: true }).click()
    await expect(page.getByText(/Something went wrong|This page could not be shown/)).toHaveCount(0)

    await savePanelEdit(page, panel, 'Smoke pH', async () => {
      await page.getByTestId('smoke-ph-name').fill('Smoke pH 2')
      await page.getByTestId('smoke-ph-upper-threshold').fill('8.7')
    }, 'smoke-ph-submit')
    await expect.poll(async () => (await findByName(api, '/api/phprobes', 'Smoke pH 2'))?.max).toBe(8.7)

    await deletePanel(page, panel, 'Smoke pH 2')
    await expect.poll(() => findByName(api, '/api/phprobes', 'Smoke pH 2')).toBeUndefined()
  })

  test('ato', async ({ page }) => {
    const ato = new AtoPage(page, navBar)
    await ato.open()
    await ato.create({ name: 'Smoke ATO', inlet: 'I2', period: '90', pump: 'ATO Pump' })

    const created = await findByName(api, '/api/atos', 'Smoke ATO')
    expect(created).toBeTruthy()
    const panel = `panel-ato-${created.id}`

    await page.getByText('Smoke ATO', { exact: true }).click()
    await expect(page.getByText(/Something went wrong|This page could not be shown/)).toHaveCount(0)

    await savePanelEdit(page, panel, 'Smoke ATO', async () => {
      await page.getByTestId('smoke-ato-name').fill('Smoke ATO 2')
      await page.getByTestId('smoke-ato-period').fill('120')
    }, 'smoke-ato-submit')
    await expect.poll(async () => (await findByName(api, '/api/atos', 'Smoke ATO 2'))?.period).toBe(120)

    await deletePanel(page, panel, 'Smoke ATO 2')
    await expect.poll(() => findByName(api, '/api/atos', 'Smoke ATO 2')).toBeUndefined()
  })
})

test.describe('Controller in UTC, browser in Pacific time', () => {
  test.use({ timezoneId: 'America/Los_Angeles' })

  test('UX regression: distinguish old history from failed and fresh direct readings', async ({ page, baseURL }) => {
    const api = await createSmokeApi(baseURL)
    try {
      await seedFullSmokeConfiguration(api, { fileDrivers: true })
    } finally {
      await api.dispose()
    }
    await page.clock.install({ time: new Date('2026-12-15T18:00:00Z') })
    const time = 'Dec-15-12:00, 2026'
    const epoch = Date.parse('2026-12-15T12:00:00Z')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.route('**/api/tcs/*/usage', route => route.fulfill({ json: { current: [{ time, time_ms: epoch, value: 74.2 }] } }))
    let offline = true
    await page.route('**/api/tcs/*/read', route => route.fulfill(offline
      ? { status: 503, json: { message: 'Disconnected' } }
      : { json: { value: 79.4 } }))
    for (const state of ['offline', 'recovered']) {
      await page.goto('/temperature')
      await page.getByText('Biocube29 Temperature', { exact: true }).first().click()
      const meter = page.getByRole('meter')
      if (state === 'offline') {
        await expect(page.getByText('Live reading unavailable')).toBeVisible()
        await expect(page.getByText(/Stale.*Last recorded/)).toBeVisible()
        await expect(meter).toHaveAttribute('aria-valuenow', '74.2')
      } else {
        await expect(page.getByText(/Direct reading/)).toBeVisible()
        await expect(meter).toHaveAttribute('aria-valuenow', '79.4')
        await expect(page.getByText('Live reading unavailable')).toHaveCount(0)
        await page.clock.fastForward(301000)
        await expect(page.getByText(/Stale.*Direct reading/)).toBeVisible()
      }
      offline = false
    }
  })
})

test('UX regression: a stale ATO edit cannot rearm a tripped worker', async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    await seedFullSmokeConfiguration(api, { fileDrivers: true })
    const path = '/api/atos'
    const a = await findByName(api, path, 'Biocube29 ATO')
    const url = path + '/' + a.id
    const armed = { ...a, enable: true, period: 60, disable_on_alert: true }
    await expect(await api.post(url, { data: armed })).toBeOK()
    await page.goto('/ato')
    await savePanelEdit(page, 'panel-ato-' + a.id, a.name, async () => {
      await page.getByTestId('smoke-ato-name').fill('Edited ATO')
      // The stored state changes after the form has loaded.
      await expect(await api.post(url, { data: { ...armed, enable: false } })).toBeOK()
    }, 'smoke-ato-submit')
    const read = async () => (await api.get(url)).json()
    await expect.poll(async () => (await read()).name).toBe('Edited ATO')
    expect((await read()).enable).toBe(false)
    await page.reload()
    await page.getByRole('switch', { name: 'Edited ATO' }).click()
    await expect.poll(async () => (await read()).enable).toBe(true)
  } finally {
    await api.dispose()
  }
})

test('UX regression: a one-shot timeout survives edits from older clients', async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    const { ato } = await seedFullSmokeConfiguration(api, { fileDrivers: true })
    const url = '/api/atos/' + ato.id
    const read = async () => (await api.get(url)).json()
    await expect(await api.post(url, { data: { ...ato, enable: false } })).toBeOK()
    await page.goto('/ato')
    await savePanelEdit(page, 'panel-ato-' + ato.id, ato.name, async () => {
      await page.locator('select[name="one_shot"]').selectOption('true')
      await page.locator('input[name="one_shot_timeout"]').fill('120')
    }, 'smoke-ato-submit')
    await expect.poll(async () => (await read()).one_shot_timeout).toBe(120)
    const legacy = await read()
    delete legacy.one_shot_timeout
    await expect(await api.post(url, { data: legacy })).toBeOK()
    expect((await read()).one_shot_timeout).toBe(120)
    await expect(await api.post(url, { data: { ...legacy, one_shot_timeout: 0 } })).toBeOK()
    expect((await read()).one_shot_timeout).toBe(0)
  } finally {
    await api.dispose()
  }
})
