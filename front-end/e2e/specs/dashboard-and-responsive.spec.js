const { test, expect } = require('@playwright/test')
const { createSmokeApi, seedDashboard, seedFullSmokeConfiguration, updateDashboard } = require('../fixtures/apiSeed')
const { NavBar } = require('../pages/navBar')

async function expectDashboardReady (page) {
  await expect(page.getByTestId('smoke-dashboard-v2')).toBeVisible()
}

test('seeded dashboard survives reload', async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  const navBar = new NavBar(page)

  try {
    await seedDashboard(api)
  } finally {
    await api.dispose()
  }

  await page.goto('/')
  await navBar.expectShell()
  await expect(page.locator('body')).toContainText('Return')

  await page.reload()
  await expect(page.locator('body')).toContainText('Return')
  await expectDashboardReady(page)
})

test('stale dashboard config shows no error toasts', async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)

  try {
    await updateDashboard(api, {
      row: 1,
      column: 1,
      width: 400,
      height: 200,
      grid_details: [[{ type: 'temp_current', id: '99999' }]]
    })
  } finally {
    await api.dispose()
  }

  const navBar = new NavBar(page)
  await page.goto('/')
  await navBar.expectShell()

  await page.waitForTimeout(2000)
  await expect(page.locator('.alert-danger')).toHaveCount(0)
})

test('ignores obsolete overview subscriptions without rewriting them', async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)

  try {
    await seedDashboard(api)
  } finally {
    await api.dispose()
  }

  await page.addInitScript(() => {
    window.localStorage.setItem('dashboard_config', JSON.stringify({
      subscriptions: [
        { resource: 'temperature', id: '999', metric: 'temperature.display' }
      ]
    }))
  })

  const navBar = new NavBar(page)
  await page.goto('/')
  await navBar.expectShell()

  const dashboard = page.getByTestId('smoke-dashboard-v2')
  await expect(dashboard).toBeVisible()
  await expect(dashboard.getByRole('group', { name: 'Saved equipment panel' })).toBeVisible()
  await expect(page.getByTestId('dashboard-setup')).toHaveCount(0)
  expect(await page.evaluate(() => window.localStorage.getItem('dashboard_config'))).toContain('999')
})

test.describe('mobile shell', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('keeps the navbar usable', async ({ page, baseURL }) => {
    const api = await createSmokeApi(baseURL)

    try {
      await seedDashboard(api)
    } finally {
      await api.dispose()
    }

    await page.goto('/')
    await expect(page.getByTestId('smoke-shell-root')).toBeVisible()
    await expect(page.getByTestId('smoke-nav')).toBeVisible()
    await expect(page.getByTestId('smoke-tab-dashboard')).toBeVisible()
    await expect(page.getByRole('button', { name: 'More routes' })).toBeVisible()
    await expectDashboardReady(page)
  })

  test('fits small portrait and landscape viewports with dark theme and reduced motion', async ({ page, baseURL }) => {
    const api = await createSmokeApi(baseURL)

    try {
      await seedDashboard(api)
    } finally {
      await api.dispose()
    }

    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
    await page.addInitScript(() => window.localStorage.setItem('reefpi.theme', 'dark'))

    for (const viewport of [{ width: 375, height: 667 }, { width: 667, height: 375 }]) {
      await page.setViewportSize(viewport)
      await page.goto('/')

      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
      await expect(page.getByTestId('smoke-nav')).toBeVisible()
      await expectDashboardReady(page)
      await expect.poll(() => page.evaluate(() => ({
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: document.documentElement.clientWidth
      }))).toEqual({ documentWidth: viewport.width, viewportWidth: viewport.width })

      await page.getByRole('button', { name: 'More routes' }).click()
      const drawer = page.getByRole('dialog', { name: 'Navigation drawer' })
      await expect(drawer).toBeVisible()
      await expect(drawer).toHaveCSS('animation-name', 'none')
      const drawerBox = await drawer.boundingBox()
      expect(drawerBox.x).toBeGreaterThanOrEqual(0)
      expect(drawerBox.x + drawerBox.width).toBeLessThanOrEqual(viewport.width)
      await page.getByRole('button', { name: 'Close navigation' }).click()
    }
  })

  test('UX regression: drawer links are stationary from the first frame', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.goto('/')
    await new NavBar(page).expectShell()
    // Freeze the entrance at its first frame instead of racing a wall-clock deadline.
    await page.addStyleTag({ content: '.reefpi-drawer { animation-play-state: paused !important; }' })
    await page.getByRole('button', { name: 'More routes' }).click()
    const drawer = page.getByRole('dialog', { name: 'Navigation drawer' })
    await expect(drawer).toBeVisible()
    const link = drawer.getByTestId('smoke-tab-ato')
    await expect(link).toBeVisible()
    const initial = await link.boundingBox()
    await drawer.evaluate(element => element.getAnimations().forEach(animation => animation.finish()))
    const final = await link.boundingBox()
    expect(initial.x).toBeCloseTo(final.x)
    expect(initial.y).toBeCloseTo(final.y)
    await link.click()
    await expect(page).toHaveURL(/\/ato$/)
  })

  test('the navigation drawer opens above the Connectors page and its links work', async ({ page, baseURL }) => {
    const api = await createSmokeApi(baseURL)
    try {
      await seedFullSmokeConfiguration(api)
    } finally {
      await api.dispose()
    }

    // The Connectors page has a sticky filter row; it must not paint over the drawer.
    await page.goto('/configuration/connectors')
    await new NavBar(page).expectShell()
    await page.getByRole('button', { name: 'More routes' }).click()
    const link = page.getByTestId('smoke-tab-ato').locator('visible=true').first()
    await expect(link).toBeVisible()
    await link.click()
    await expect(page).toHaveURL(/\/ato$/)
  })

  test('a light can be created by choosing a jack from the menu', async ({ page, baseURL }) => {
    const api = await createSmokeApi(baseURL)
    try {
      await seedFullSmokeConfiguration(api)
    } finally {
      await api.dispose()
    }

    await page.goto('/lighting')
    await new NavBar(page).expectShell()
    await page.getByTestId('smoke-light-add-toggle').click()
    await page.getByTestId('smoke-light-jack').getByRole('button').click()

    // The menu stays inside the 390px viewport and its options can be tapped with a real click.
    const option = page.locator('[id^="select-jack-"]').first()
    await expect(option).toBeVisible()
    const box = await page.getByRole('menu').boundingBox()
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(390)
    const jack = await option.textContent()
    await option.click()

    // Choosing closes the menu and shows the jack on the trigger.
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(page.getByTestId('smoke-light-jack')).toContainText(jack)
  })
})

test('saved equipment panel shows equipment that is on', async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  const navBar = new NavBar(page)

  try {
    await seedFullSmokeConfiguration(api)
    const equipment = await (await api.get('/api/equipment')).json()
    const item = equipment.find(entry => entry.name === 'Skimmer')
    expect((await api.post(`/api/equipment/${item.id}/control`, { data: { on: true } })).ok()).toBeTruthy()

    await page.goto('/')
    await navBar.expectShell()
    const strip = page.getByRole('group', { name: 'Saved equipment panel' })
    await expect(strip).toBeVisible()
    await expect(strip.getByRole('switch', { name: 'Skimmer' })).toHaveAttribute('aria-checked', 'true')
    await expect(strip.getByRole('switch', { checked: true })).toHaveCount(1)
  } finally {
    await api.dispose()
  }
})

test('UX regression: retain a dashboard draft until Update succeeds', async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    await seedFullSmokeConfiguration(api, { fileDrivers: true })
  } finally {
    await api.dispose()
  }
  const endpoint = '**/api/dashboard'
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
  await page.goto('/')
  await page.getByRole('button', { name: 'Configure', exact: true }).click()
  const width = page.locator('#to-row-width')
  const save = page.getByTestId('smoke-dashboard-save')
  await expect(width).toHaveValue('500')
  await width.fill('513')
  await save.click()
  try {
    await expect.poll(() => attempts).toBe(1)
    await expect(save).toBeDisabled()
    await expect(width).toHaveValue('513')
  } finally {
    release()
  }
  const failure = page.getByText(/Layout not saved/)
  await expect(failure).toBeVisible()
  await expect(width).toHaveValue('513')
  await save.click()
  await expect.poll(() => attempts).toBe(2)
  await expect(save).toBeEnabled()
  await expect(failure).toHaveCount(0)
  await expect(width).toHaveValue('513')
  const storedWidth = async () => {
    const response = await page.request.get('/api/dashboard')
    expect(response.ok()).toBeTruthy()
    return (await response.json()).width
  }
  expect(await storedWidth()).toBe(513)
  await page.reload()
  await expect(width).toHaveValue('513')
})

test('saved controller name follows the dashboard, browser title and navigation', async ({ page }) => {
  const capabilities = { dashboard: true, configuration: true }
  let settings = {
    name: 'Planted',
    address: 'localhost:8080',
    interface: 'lo',
    capabilities,
    rpi_pwm_freq: 100,
    health_check: { max_memory: 500, max_cpu: 2 }
  }
  await page.route('**/api/settings', route => {
    if (route.request().method() === 'POST') settings = route.request().postDataJSON()
    return route.fulfill({ json: settings })
  })
  await page.route('**/api/info', route => route.fulfill({ json: { name: settings.name } }))
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/configuration')
  await expect(page.getByRole('heading', { name: 'Configuration', level: 1 })).toBeVisible()
  const name = 'Freshwater <b> & Lotus — East Conservatory'
  const field = page.locator('#to-row-name')
  await expect(field).toHaveValue('Planted')
  await field.fill('Unsaved')
  await page.route('**/api/settings', route => route.fulfill({ status: 500, body: 'Rejected' }), { times: 1 })
  await page.locator('#systemUpdateSettings').click()
  await expect(page.locator('.reefpi-save-bar')).toContainText('Save failed')
  await expect(page).toHaveTitle('Planted')
  await field.fill(name)
  await expect(page).toHaveTitle('Planted')
  await page.locator('#systemUpdateSettings').click()
  await expect(page).toHaveTitle(name)
  const brand = page.getByTestId('smoke-brand')
  await expect(brand).toHaveText(name)
  await expect(brand).toHaveAccessibleName(name)
  await page.getByRole('button', { name: 'Collapse navigation' }).click()
  await expect(brand).toHaveAccessibleName(name)
  await expect(brand).toHaveAttribute('href', '/')
  await page.getByRole('button', { name: 'Expand navigation' }).click()
  await new NavBar(page).open('dashboard')
  await expect(page.getByTestId('smoke-dashboard-v2')).toBeAttached()
  await expect(brand).toHaveText(name)
  await page.reload()
  await expect(page).toHaveTitle(name)
  await expect(brand).toHaveText(name)
  for (const width of [390, 820]) {
    await page.setViewportSize({ width, height: 844 })
    await page.getByRole('button', { name: /More routes|Open navigation/ }).click()
    await expect(brand).toHaveText(name)
    await expect(page.locator('.reefpi-drawer-head button')).toBeInViewport()
    await page.keyboard.press('Escape')
  }
})

for (const populated of [false, true]) {
  test('saved grid only with ' + (populated ? 'equipment' : 'blank cells'), async ({ page }) => {
    if (!populated) await page.setViewportSize({ width: 390, height: 844 })
    const blank = { type: 'blank_panel', id: 'none' }
    const panel = { type: 'equipment_ctrlpanel', id: 'current' }
    let grid = { row: 1, column: 1, width: 400, height: 250, grid_details: [[populated ? panel : blank]] }
    await page.route('**/api/capabilities', route => route.fulfill({ json: { dashboard: true, equipment: true, temperature: true, ph: true, ato: true } }))
    await page.route('**/api/equipment', route => route.fulfill({ json: [{ id: '1', name: 'Planted filter', on: true }] }))
    await page.route('**/api/dashboard', route => {
      if (route.request().method() === 'POST') grid = route.request().postDataJSON()
      return route.fulfill({ json: grid })
    })
    const loaded = page.waitForResponse('**/api/dashboard')
    await page.goto('/')
    await loaded
    const dashboard = page.getByTestId('smoke-dashboard-v2')
    await expect(dashboard).toBeAttached()
    // One level-one heading for assistive tech, hidden on screen (#3459, #3592).
    const heading = page.getByRole('heading', { name: 'Dashboard', level: 1 })
    await expect(page.locator('main h1')).toHaveCount(1)
    await expect(heading).toBeAttached()
    expect(await heading.evaluate(node => node.getBoundingClientRect().width)).toBeLessThanOrEqual(1)
    await expect(page.getByRole('region', { name: 'Dashboard', exact: true })).toBeAttached()
    await expect(page.getByTestId('smoke-tab-dashboard')).toHaveAccessibleName('Dashboard')
    await expect(page.locator('.page-description')).toHaveCount(0)
    await expect(dashboard.getByRole('switch')).toHaveCount(populated ? 1 : 0)
    await expect(dashboard).toHaveText(populated ? /^Equipment\s*Planted filter$/ : '')
    await expect(dashboard.locator('.reefpi-system-strip, [data-testid^="dashboard-tile-"], [data-testid="dashboard-setup"]')).toHaveCount(0)
    await page.getByRole('button', { name: 'Configure', exact: true }).click()
    const cell = page.locator('.grid-cell').getByRole('button').first()
    await cell.click()
    await page.getByRole('menuitem', { name: populated ? 'Unassigned (Blank)' : 'Equipment(Switch Panel)', exact: true }).click()
    await page.getByTestId('smoke-dashboard-save').click()
    await expect.poll(() => grid.grid_details[0][0].type).toBe(populated ? blank.type : panel.type)
    await expect(page.getByTestId('smoke-dashboard-save')).toBeEnabled()
    await page.getByRole('button', { name: 'Back to dashboard' }).click()
    await expect(dashboard).toHaveText(populated ? '' : /^Equipment\s*Planted filter$/)
    const reloaded = page.waitForResponse('**/api/dashboard')
    await page.reload()
    await reloaded
    await expect(dashboard).toHaveText(populated ? '' : /^Equipment\s*Planted filter$/)
  })
}
