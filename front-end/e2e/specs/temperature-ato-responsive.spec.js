const { test, expect } = require('@playwright/test')
const { createSmokeApi, seedFullSmokeConfiguration } = require('../fixtures/apiSeed')
const { NavBar } = require('../pages/navBar')

const THEMES = ['light', 'dark', 'actinic', 'classic']
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 768, height: 900 },
  { width: 667, height: 375 },
  { width: 390, height: 844 },
  { width: 375, height: 812 },
  { width: 320, height: 700 }
]

async function expectNoHorizontalOverflow (page, width) {
  await expect.poll(() => page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth
  }))).toEqual({ clientWidth: width, scrollWidth: width })
}

async function expectMinTapTarget (locator) {
  const box = await locator.boundingBox()
  expect(box).toBeTruthy()
  expect(box.height).toBeGreaterThanOrEqual(44)
  expect(box.width).toBeGreaterThanOrEqual(44)
}

test.beforeEach(async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    await seedFullSmokeConfiguration(api)
  } finally {
    await api.dispose()
  }
  await page.goto('/')
  await new NavBar(page).expectShell()
})

test('UX regression: chart ranges and sidebar links have 44px hit surfaces', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/temperature')
  const equipment = page.locator('.reefpi-sidebar a[href="/equipment"]')
  await expect(equipment).toBeVisible()
  await expectMinTapTarget(equipment)
  await page.setViewportSize({ width: 320, height: 700 })
  await page.getByText('Biocube29 Temperature', { exact: true }).first().click()
  const labels = page.locator('.reefpi-range-selector').first().locator('label')
  await expect(labels).toHaveCount(5)
  for (const size of ['100%', '150%']) {
    await page.evaluate(value => { document.documentElement.style.fontSize = value }, size)
    for (const label of await labels.all()) await expectMinTapTarget(label)
    await expectNoHorizontalOverflow(page, 320)
  }
})

test('temperature and ATO separate readable summaries from edit forms', async ({ page }) => {
  await page.goto('/temperature')
  await page.getByText('Biocube29 Temperature', { exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Sensor & sampling' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Visualization & alerts' })).toBeVisible()
  await expect(page.locator('li form')).toHaveCount(0)

  const temperatureActions = page.getByRole('button', { name: 'Actions for Biocube29 Temperature' })
  await temperatureActions.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Edit' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(temperatureActions).toBeFocused()
  await temperatureActions.click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  await expect(page.getByTestId('smoke-temperature-name')).toBeVisible()
  await page.getByTestId('temperature-cancel').click()
  await expect(page.getByRole('heading', { name: 'Sensor & sampling' })).toBeVisible()

  await page.goto('/ato')
  await page.getByText('Biocube29 ATO', { exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Sensor & timing' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Safety & alerts' })).toBeVisible()
  await expect(page.locator('li form')).toHaveCount(0)
  await expectMinTapTarget(page.getByRole('button', { name: 'Actions for Biocube29 ATO' }))
  await expectMinTapTarget(page.getByRole('switch'))
})

test('temperature and ATO fit every supported theme and target width', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })

  for (const theme of THEMES) {
    await page.evaluate(value => window.localStorage.setItem('reefpi.theme', value), theme)

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport)

      await page.goto('/temperature')
      await page.getByText('Biocube29 Temperature', { exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Control & safety' })).toBeVisible()
      await expectNoHorizontalOverflow(page, viewport.width)

      await page.goto('/ato')
      await page.getByText('Biocube29 ATO', { exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Pump control' })).toBeVisible()
      await expectNoHorizontalOverflow(page, viewport.width)
    }
  }
})

test('UX regression: failed calibration retains its reference and retries once', async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    await seedFullSmokeConfiguration(api, { fileDrivers: true })
  } finally {
    await api.dispose()
  }
  const endpoint = '**/api/tcs/*/calibrate'
  let release
  const pending = new Promise(resolve => { release = resolve })
  let attempts = 0
  await page.route(endpoint, async route => {
    if (route.request().method() !== 'POST') return route.continue()
    attempts++
    if (attempts === 1) {
      await pending
      return route.fulfill({ status: 503, json: { message: 'Unavailable' } })
    }
    await route.continue()
  })
  await page.route('**/api/tcs/*/read', route => route.fulfill({ json: { value: 77.2 } }))
  await page.goto('/temperature')
  const trigger = page.getByRole('button', { name: 'Calibrate', exact: true })
  await trigger.click()
  const field = page.getByRole('spinbutton', { name: /Set Temperature/i })
  const apply = page.locator('[data-action="confirm"]')
  await field.fill('78.4')
  await apply.click()
  try {
    await expect.poll(() => attempts).toBe(1)
    await expect(apply).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(field).toHaveValue('78.4')
  } finally {
    release()
  }
  await expect(page.getByText(/Calibration not saved/)).toBeVisible()
  await expect(field).toHaveValue('78.4')
  await apply.click()
  await expect(field).toHaveCount(0)
  await expect(trigger).toBeFocused()
  expect(attempts).toBe(2)
  const fresh = await page.request.get('/api/tcs')
  expect(fresh.ok()).toBeTruthy()
  const saved = (await fresh.json()).find(tc => tc.name === 'Biocube29 Temperature')
  expect(saved.calibration_points).toEqual([{ expected: 78.4, observed: 77.2 }])
  await page.reload()
  await trigger.click()
  await expect(field).toHaveValue('78.4')
})
