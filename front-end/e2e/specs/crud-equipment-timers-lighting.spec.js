const { test, expect } = require('@playwright/test')
const { createSmokeApi, seedFullSmokeConfiguration } = require('../fixtures/apiSeed')
const { NavBar } = require('../pages/navBar')
const { EquipmentPage } = require('../pages/equipmentPage')
const { TimersPage } = require('../pages/timersPage')
const { LightingPage } = require('../pages/lightingPage')

async function names (api, path) {
  const response = await api.get(path)
  await expect(response).toBeOK()
  return (await response.json()).map(item => item.name)
}

test.describe('create, edit and delete round trips', () => {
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

  test('equipment', async ({ page }) => {
    const equipment = new EquipmentPage(page, navBar)
    await equipment.open()

    await equipment.create({ name: 'Smoke Pump', outlet: 'O8' })
    expect(await names(api, '/api/equipment')).toContain('Smoke Pump')

    await equipment.rename('Smoke Pump', 'Smoke Pump 2')
    expect(await names(api, '/api/equipment')).toContain('Smoke Pump 2')

    await equipment.remove('Smoke Pump 2')
    await expect.poll(() => names(api, '/api/equipment')).not.toContain('Smoke Pump 2')
  })

  // The row menu used to open inside the list row, whose content clips its overflow, so only Edit
  // showed and Delete was cut off below it. Check every item is drawn on top, without scrolling.
  test('equipment row menu shows every action in full', async ({ page }) => {
    const equipment = new EquipmentPage(page, navBar)
    await equipment.open()
    const rows = page.locator('[data-testid^="equipment-row-"]')
    await expect(rows.first()).toBeVisible()
    const count = await rows.count()

    for (const index of [0, count - 1]) {
      await rows.nth(index).getByRole('button', { name: /Equipment actions/ }).click()
      const items = page.getByRole('menuitem')
      await expect(items).toHaveText(['Edit', 'Delete'])
      const onTop = await items.evaluateAll(elements => elements.map(element => {
        const rect = element.getBoundingClientRect()
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
        return element === hit || element.contains(hit)
      }))
      expect(onTop).toEqual([true, true])
      // A menu that fits must not clip its overflow: the items' focus ring is drawn outside them.
      await expect(page.getByRole('menu')).toHaveCSS('overflow-y', 'visible')
      await page.keyboard.press('Escape')
      await expect(page.getByRole('menu')).toHaveCount(0)
    }
  })

  test('equipment switch turns the outlet on', async ({ page }) => {
    const equipment = new EquipmentPage(page, navBar)
    await equipment.open()
    const stateOf = async () => (await (await api.get('/api/equipment')).json()).find(item => item.name === 'Skimmer').on
    expect(await stateOf()).toBe(false)
    await equipment.toggle('Skimmer')
    await expect.poll(stateOf).toBe(true)
  })

  test('timers', async ({ page }) => {
    const timers = new TimersPage(page, navBar)
    await timers.open()

    await timers.createEquipmentTimer('Smoke Timer', 'Skimmer')
    expect(await names(api, '/api/timers')).toContain('Smoke Timer')
    // The schedule typed into the form (22:02:05 every day) is what gets saved.
    const saved = (await (await api.get('/api/timers')).json()).find(item => item.name === 'Smoke Timer')
    expect([saved.hour, saved.minute, saved.second]).toEqual(['22', '2', '5'])

    await timers.rename('Smoke Timer', 'Smoke Timer 2')
    await expect.poll(() => names(api, '/api/timers')).toContain('Smoke Timer 2')

    await timers.remove('Smoke Timer 2')
    await expect.poll(() => names(api, '/api/timers')).not.toContain('Smoke Timer 2')
  })

  test('lighting', async ({ page }) => {
    const lighting = new LightingPage(page, navBar)
    await lighting.open()

    const light = { name: 'Smoke Light', jack: 'J1', profile: 'fixed', start: '08:00:00', end: '20:00:00', value: '65' }
    await lighting.create(light)
    const channelValue = async () => Object.values((await lighting.findLight(light.name)).channels)[0].profile.config.value
    expect(String(await channelValue())).toBe('65')

    await lighting.setFixedValue(light.name, '40')
    await expect.poll(async () => String(await channelValue())).toBe('40')

    await lighting.remove(light.name)
    await expect.poll(() => names(api, '/api/lights')).not.toContain(light.name)
  })
})
