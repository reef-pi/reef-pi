const { test, expect } = require('@playwright/test')
const { createSmokeApi, seedFullSmokeConfiguration } = require('../fixtures/apiSeed')
const { NavBar } = require('../pages/navBar')
const { DoserPage } = require('../pages/doserPage')
const { MacrosPage } = require('../pages/macrosPage')

async function list (api, path) {
  const response = await api.get(path)
  await expect(response).toBeOK()
  return response.json()
}

test.describe('doser and macro create, edit and delete round trips', () => {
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

  test('dc pump doser', async ({ page }) => {
    const doser = new DoserPage(page, navBar)
    await doser.open()
    // Created off: Calibrate is only offered while the pump is off (#3322).
    await doser.createDcPump({ name: 'Smoke Doser', enable: 'false', jack: 'J1', pin: '1', hour: '3', minute: '5', second: '0', duration: '10', speed: '40' })
    const created = (await list(api, '/api/doser/pumps')).find(item => item.name === 'Smoke Doser')
    expect(created).toBeTruthy()
    expect(created.type).toBe('dcpump')

    const dialog = await doser.openCalibration('Smoke Doser')
    await doser.closeCalibration(dialog)

    await doser.editSchedule('Smoke Doser', {
      name: 'Smoke Doser 2',
      hour: '4',
      minute: '10',
      second: '15',
      duration: '20',
      speed: '55'
    })
    await expect.poll(async () => {
      const updated = (await list(api, '/api/doser/pumps')).find(item => item.name === 'Smoke Doser 2')
      return updated && {
        hour: updated.regiment.schedule.hour,
        minute: updated.regiment.schedule.minute,
        second: updated.regiment.schedule.second,
        duration: updated.regiment.duration,
        speed: updated.regiment.speed
      }
    }).toEqual({ hour: '4', minute: '10', second: '15', duration: 20, speed: 55 })

    await doser.remove('Smoke Doser 2')
    await expect.poll(async () => (await list(api, '/api/doser/pumps')).some(item => item.name === 'Smoke Doser 2')).toBe(false)
  })

  test('stepper doser form validates', async ({ page }) => {
    const doser = new DoserPage(page, navBar)
    await doser.open()
    await doser.expectStepperValidation()
    await expect(page.getByText(/Something went wrong|This page could not be shown/)).toHaveCount(0)
  })

  test('macros', async ({ page }) => {
    const macros = new MacrosPage(page, navBar)
    await macros.open()
    await macros.createEquipmentMacro('Smoke Macro', 'Fan', 'Turn On')
    expect((await list(api, '/api/macros')).some(item => item.name === 'Smoke Macro')).toBe(true)

    await macros.rename('Smoke Macro', 'Smoke Macro 2')
    await expect.poll(async () => (await list(api, '/api/macros')).some(item => item.name === 'Smoke Macro 2')).toBe(true)

    await macros.remove('Smoke Macro 2')
    await expect.poll(async () => (await list(api, '/api/macros')).some(item => item.name === 'Smoke Macro 2')).toBe(false)
  })

  test('macro run applies its steps', async ({ page }) => {
    const macros = new MacrosPage(page, navBar)
    await macros.open()
    await macros.createEquipmentMacro('Smoke Macro', 'Fan', 'Turn On')

    const fanOn = async () => (await list(api, '/api/equipment')).find(item => item.name === 'Fan').on
    expect(await fanOn()).toBe(false)
    await macros.run('Smoke Macro')
    await expect.poll(fanOn).toBe(true)
  })
})

test('UX regression: a one-shot ATO lets the next macro step run before sampling', async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    const { ato, equipment } = await seedFullSmokeConfiguration(api, { fileDrivers: true })
    const fan = equipment.find(item => item.name === 'Fan')
    const path = '/api/atos/' + ato.id
    const settings = { ...ato, enable: false, one_shot: true, period: 60 }
    await expect(await api.post(path, { data: settings })).toBeOK()
    const name = 'Watch level and run fan'
    await expect(await api.put('/api/macros', {
      data: {
        name,
        steps: [
          { type: 'ato', config: { id: ato.id, on: true } },
          { type: 'equipment', config: { id: fan.id, on: true } }
        ]
      }
    })).toBeOK()
    await page.goto('/macro')
    const macros = new MacrosPage(page, new NavBar(page))
    const fanOn = async () => (await list(api, '/api/equipment')).find(item => item.id === fan.id).on
    expect(await fanOn()).toBe(false)
    for (let i = 0; i < 2; i++) {
      const [response] = await Promise.all([
        page.waitForResponse(r => r.url().endsWith('/run') && r.request().method() === 'POST', { timeout: 5000 }),
        macros.run(name)
      ])
      expect(response.status()).toBe(200)
      expect(await fanOn()).toBe(true)
      expect((await list(api, path)).enable).toBe(true)
    }
    await expect(await api.post(path, { data: settings })).toBeOK()
    expect((await list(api, path)).enable).toBe(false)
  } finally {
    await api.dispose()
  }
})

test('an unavailable ATO fails Run without starting the next device', async ({ baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    const { equipment } = await seedFullSmokeConfiguration(api, { fileDrivers: true })
    const fan = equipment.find(item => item.name === 'Fan')
    const name = 'Missing target'
    await expect(await api.put('/api/macros', {
      data: {
        name,
        steps: [
          { type: 'ato', config: { id: '99999', on: true } },
          { type: 'equipment', config: { id: fan.id, on: true } }
        ]
      }
    })).toBeOK()
    const macro = (await list(api, '/api/macros')).find(item => item.name === name)
    const result = await api.post('/api/macros/' + macro.id + '/run')
    expect(result.status()).toBe(500)
    expect((await result.json()).message).toContain('step 1')
    expect((await list(api, '/api/equipment')).find(item => item.id === fan.id).on).toBe(false)
  } finally {
    await api.dispose()
  }
})
