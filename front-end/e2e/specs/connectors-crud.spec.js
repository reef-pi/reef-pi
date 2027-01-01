const { test, expect } = require('@playwright/test')
const { createSmokeApi, seedConfiguration, seedFullSmokeConfiguration } = require('../fixtures/apiSeed')
const { NavBar } = require('../pages/navBar')
const { ConfigurationPage } = require('../pages/configurationPage')
const { ConnectorsPage } = require('../pages/connectorsPage')
const { dismissAlertCenter } = require('../fixtures/e2eAssertions')

async function listNames (api, path) {
  const response = await api.get(path)
  await expect(response).toBeOK()
  return (await response.json()).map(item => item.name)
}

test('connectors can be created, renamed and deleted from the UI', async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    await seedConfiguration(api)

    const navBar = new NavBar(page)
    const connectors = new ConnectorsPage(page, new ConfigurationPage(page, navBar))
    await page.goto('/')
    await navBar.expectShell()
    await connectors.open()

    await connectors.expectValidation()
    await page.getByTestId('smoke-connector-cancel').click()

    await connectors.createOutlet({ name: 'Smoke Outlet', pin: '13' })
    await connectors.createInlet({ name: 'Smoke Inlet', pin: '25' })
    await connectors.createJack({ name: 'J7', pins: '7', driver: 'pca9685' })
    await connectors.createAnalogInput({ name: 'Smoke Analog', pin: '0', driver: 'ph' })

    expect(await listNames(api, '/api/outlets')).toContain('Smoke Outlet')
    expect(await listNames(api, '/api/inlets')).toContain('Smoke Inlet')
    expect(await listNames(api, '/api/jacks')).toContain('J7')
    expect(await listNames(api, '/api/analog_inputs')).toContain('Smoke Analog')

    await connectors.rename('Smoke Outlet', 'Smoke Outlet 2')
    expect(await listNames(api, '/api/outlets')).toContain('Smoke Outlet 2')
    expect(await listNames(api, '/api/outlets')).not.toContain('Smoke Outlet')

    await connectors.remove('Smoke Outlet 2')
    await expect.poll(() => listNames(api, '/api/outlets')).not.toContain('Smoke Outlet 2')
    await expect(page.getByText(/Something went wrong|This page could not be shown/)).toHaveCount(0)
  } finally {
    await api.dispose()
  }
})

test('connectors in use say what uses them and cannot be deleted', async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    // The full seed wires outlet O1 to the Return equipment and leaves O7 free.
    await seedFullSmokeConfiguration(api)
    const outlets = await (await api.get('/api/outlets')).json()
    const o1 = outlets.find(outlet => outlet.name === 'O1')
    expect(o1.used_by).toEqual(['Return'])
    expect(outlets.find(outlet => outlet.name === 'O7').used_by).toEqual([])

    // The controller refuses to delete it and says why.
    const refused = await api.delete('/api/outlets/' + o1.id)
    expect(refused.status()).toBe(409)
    expect((await refused.json()).message).toBe('Outlet O1 is used by Return. Remove it there first.')

    const navBar = new NavBar(page)
    const connectors = new ConnectorsPage(page, new ConfigurationPage(page, navBar))
    await page.goto('/')
    await navBar.expectShell()
    await connectors.open()

    const used = page.getByTestId('smoke-connector-row-O1')
    const free = page.getByTestId('smoke-connector-row-O7')
    await expect(used).toContainText('in use')
    await expect(used).toContainText('Return')
    await expect(free).toContainText('available')

    // The group header counts each pin once, whatever it can do, and counts the connectors in use.
    // The Raspberry Pi has 26 GPIO pins (each an input and an output) and 2 PWM channels; I1-I3 and
    // O1-O8 take 11 of them, and O1-O6 and I1 are in use.
    const rpi = page.locator('.connector-group-toggle', { hasText: 'Raspberry Pi' })
    await expect(rpi).toContainText('11 / 28 pins assigned')
    await expect(rpi).toContainText('7 of 11 connectors in use')

    // The In use filter keeps only connectors something uses.
    await page.getByLabel('In use').check()
    await expect(used).toBeVisible()
    await expect(free).toHaveCount(0)
    await page.getByLabel('In use').uncheck()

    // Neither the toolbar nor the row menu asks to delete it: the reason goes to the alert center.
    await connectors.select('O1')
    await page.getByTestId('smoke-connector-delete').click()
    await expect(page.locator('.reefpi-dialog')).toHaveCount(0)
    const actions = page.getByRole('button', { name: 'Actions for O1' })
    await actions.focus()
    await page.keyboard.press('Enter')
    await page.getByRole('menuitem', { name: 'Delete' }).focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('.reefpi-dialog')).toHaveCount(0)

    await page.getByRole('button', { name: /^Alerts/ }).first().click()
    await expect(page.getByText('O1 is used by Return. Remove it there first.').first()).toBeVisible()
    await dismissAlertCenter(page)

    expect(await listNames(api, '/api/outlets')).toContain('O1')
    await expect(page.getByText('Something went wrong')).toHaveCount(0)
  } finally {
    await api.dispose()
  }
})
