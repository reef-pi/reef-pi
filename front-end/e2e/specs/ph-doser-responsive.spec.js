const { test, expect } = require('@playwright/test')
const { createSmokeApi, seedFullSmokeConfiguration } = require('../fixtures/apiSeed')
const {
  THEMES,
  VIEWPORTS,
  MOBILE_WIDTHS,
  setTheme,
  expectNoHorizontalOverflow,
  expectMinTapTarget,
  expectReducedMotion
} = require('../fixtures/responsiveAssertions')
const { NavBar } = require('../pages/navBar')

const PH_NAME = 'Biocube29 pH'
const DOSER_NAME = 'Two Part - CaCO3'
let phCalibrationCalls
let doserRunCalls
let doserSaveCalls
let unexpectedDoserCalibrationRequests
let holdDoserRun
let releaseDoserRun
let failFirstDoserSave
let browserErrors

function observeBrowserErrors (page) {
  const errors = []
  page.on('pageerror', error => errors.push(`pageerror: ${error.message}`))
  page.on('console', message => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`)
  })
  return errors
}

async function openPhSummary (page) {
  await page.goto('/ph')
  const row = page.locator('[data-controller-row="true"]').filter({ hasText: PH_NAME })
  await row.getByText(PH_NAME, { exact: true }).click()
  await expect(row.getByRole('heading', { name: 'Probe & sampling' })).toBeVisible()
  return row
}

async function openPhEditor (page, row) {
  await row.getByRole('button', { name: `Actions for ${PH_NAME}` }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  await expect(row.getByTestId('smoke-ph-name')).toBeVisible()
  await expect(row.getByTestId('smoke-ph-submit')).toBeVisible()
}

async function openPhCalibration (page, row) {
  await row.locator('button[name^="calibrate-probe-"]').click()
  const dialog = page.getByRole('dialog', { name: `Calibrate ${PH_NAME}` })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('8.12 pH', { exact: true })).toBeVisible()
  await expect(dialog.locator('[data-calibration-step="mid"]')).toHaveAttribute('data-status', 'ready')
  return dialog
}

async function openDoserSummary (page) {
  await page.goto('/doser')
  const row = page.locator('[data-controller-row="true"]').filter({ hasText: DOSER_NAME })
  await row.getByText(DOSER_NAME, { exact: true }).click()
  await expect(row.getByRole('heading', { name: 'Pump' })).toBeVisible()
  return row
}

async function openDoserEditor (page, row) {
  await row.getByRole('button', { name: `Actions for ${DOSER_NAME}` }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  await expect(row.getByTestId('smoke-doser-name')).toBeVisible()
  await expect(row.getByTestId('smoke-doser-submit')).toBeVisible()
}

async function openDoserCalibration (page, row) {
  await row.getByTestId(/smoke-doser-calibrate-/).click()
  const dialog = page.getByRole('dialog', { name: `Calibrate ${DOSER_NAME}` })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('[data-calibration-step="run"]')).toHaveAttribute('data-status', 'ready')
  return dialog
}

test.beforeEach(async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    await seedFullSmokeConfiguration(api)
  } finally {
    await api.dispose()
  }

  phCalibrationCalls = []
  doserRunCalls = []
  doserSaveCalls = []
  unexpectedDoserCalibrationRequests = []
  holdDoserRun = false
  releaseDoserRun = undefined
  failFirstDoserSave = false
  browserErrors = observeBrowserErrors(page)
  await page.route('**/api/phprobes/*/read', route => route.fulfill({ json: { value: 8.12 } }))
  await page.route('**/api/phprobes/*/calibratepoint', async route => {
    phCalibrationCalls.push(await route.request().postDataJSON())
    await route.fulfill({ json: {} })
  })
  await page.route('**/api/doser/pumps/**', async route => {
    const request = route.request()
    const pathname = new URL(request.url()).pathname
    const method = request.method()
    const runEndpoint = /^\/api\/doser\/pumps\/[^/]+\/calibrate$/.test(pathname)
    const saveEndpoint = /^\/api\/doser\/pumps\/[^/]+\/calibrate\/save$/.test(pathname)

    if (method === 'POST' && runEndpoint) {
      doserRunCalls.push(await request.postDataJSON())
      if (holdDoserRun) {
        await new Promise(resolve => { releaseDoserRun = resolve })
      }
      return route.fulfill({ json: {} })
    }

    if (method === 'POST' && saveEndpoint) {
      doserSaveCalls.push(await request.postDataJSON())
      if (failFirstDoserSave && doserSaveCalls.length === 1) {
        return route.fulfill({ status: 500, contentType: 'text/plain', body: 'calibration save failed' })
      }
      return route.fulfill({ json: {} })
    }

    if (!['GET', 'HEAD'].includes(method)) {
      unexpectedDoserCalibrationRequests.push(`${method} ${pathname}`)
      return route.abort()
    }
    return route.fallback()
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await new NavBar(page).expectShell()
})

test('pH keeps its summary, edit form, and calibration states distinct', async ({ page }) => {
  const row = await openPhSummary(page)
  await expect(row.getByRole('heading', { name: 'Chart & alerts' })).toBeVisible()
  await expect(row.getByRole('heading', { name: 'Control' })).toBeVisible()
  await expect(row.locator('form')).toHaveCount(0)

  await openPhEditor(page, row)
  await expect(row.getByTestId('smoke-ph-name')).toHaveValue(PH_NAME)

  await page.goto('/ph')
  const calibrationRow = await openPhSummary(page)
  await openPhCalibration(page, calibrationRow)
  expect(phCalibrationCalls).toEqual([])
  expect(browserErrors).toEqual([])
})

test('pH fits every supported theme and target width', async ({ page }) => {
  expect(THEMES).toEqual(['light', 'dark', 'actinic', 'classic'])
  expect(VIEWPORTS).toEqual([
    { width: 1440, height: 900 },
    { width: 768, height: 900 },
    { width: 390, height: 844 },
    { width: 320, height: 700 }
  ])

  for (const theme of THEMES) {
    await setTheme(page, theme)

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport)
      let row = await openPhSummary(page)
      const actions = row.getByRole('button', { name: `Actions for ${PH_NAME}` })
      const calibrate = row.locator('button[name^="calibrate-probe-"]')
      await expectNoHorizontalOverflow(page, viewport.width)
      await expectReducedMotion(page)
      if (MOBILE_WIDTHS.includes(viewport.width)) {
        await expectMinTapTarget(actions)
        await expectMinTapTarget(calibrate)
      }

      await openPhEditor(page, row)
      await expectNoHorizontalOverflow(page, viewport.width)

      row = await openPhSummary(page)
      const dialog = await openPhCalibration(page, row)
      await expectNoHorizontalOverflow(page, viewport.width)
      if (MOBILE_WIDTHS.includes(viewport.width)) {
        await expectMinTapTarget(dialog.getByRole('button', { name: 'Cancel' }))
        await expectMinTapTarget(dialog.getByRole('button', { name: 'Done' }))
      }
      await dialog.getByRole('button', { name: 'Cancel' }).click()
    }
  }

  expect(browserErrors).toEqual([])
})

test('Doser calibration keeps a failed measurement retryable without an extra pump run', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  holdDoserRun = true
  failFirstDoserSave = true

  const row = await openDoserSummary(page)
  const dialog = await openDoserCalibration(page, row)
  await expect(dialog.locator('.doser-calibration__notice')).toBeVisible()
  const runStep = dialog.locator('[data-calibration-step="run"]')
  const run = dialog.getByTestId('doser-calibration-run')
  await expectMinTapTarget(run)
  await run.click()
  await expect(runStep).toHaveAttribute('data-status', 'running')
  await expectNoHorizontalOverflow(page, 320)
  await expect.poll(() => typeof releaseDoserRun).toBe('function')
  releaseDoserRun()
  await expect(runStep).toHaveAttribute('data-status', 'started')
  await expectNoHorizontalOverflow(page, 320)

  const measureStep = dialog.locator('[data-calibration-step="measure"]')
  const measured = dialog.getByRole('spinbutton', { name: 'Measured volume' })
  const save = dialog.getByTestId('doser-calibration-save')
  await measured.fill('7.5')
  await expectMinTapTarget(save)
  await save.click()
  await expect(measureStep).toHaveAttribute('data-status', 'failed')
  await expectNoHorizontalOverflow(page, 320)
  await expect(measured).toHaveValue('7.5')
  await expect(save).toBeEnabled()
  await save.click()
  await expect(measureStep).toHaveAttribute('data-status', 'saved')
  await expectNoHorizontalOverflow(page, 320)

  await expectMinTapTarget(dialog.getByTestId('smoke-doser-calibration-close'))
  expect(doserRunCalls).toEqual([{ speed: 50, duration: 15 }])
  expect(doserSaveCalls).toEqual([
    { volume: 7.5, duration: 15, speed: 50 },
    { volume: 7.5, duration: 15, speed: 50 }
  ])
  expect(unexpectedDoserCalibrationRequests).toEqual([])
  expect(browserErrors).toEqual([
    'console: Failed to load resource: the server responded with a status of 500 (Internal Server Error)'
  ])
})

test('Doser fits every supported theme and target width', async ({ page }) => {
  for (const theme of THEMES) {
    await setTheme(page, theme)

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport)
      let row = await openDoserSummary(page)
      await expect(row.getByRole('heading', { name: 'Dosing' })).toBeVisible()
      await expect(row.locator('form')).toHaveCount(0)
      const actions = row.getByRole('button', { name: `Actions for ${DOSER_NAME}` })
      const calibrate = row.getByTestId(/smoke-doser-calibrate-/)
      await expectNoHorizontalOverflow(page, viewport.width)
      await expectReducedMotion(page)
      if (MOBILE_WIDTHS.includes(viewport.width)) {
        await expectMinTapTarget(actions)
        await expectMinTapTarget(calibrate)
      }

      await openDoserEditor(page, row)
      await expectNoHorizontalOverflow(page, viewport.width)

      row = await openDoserSummary(page)
      const dialog = await openDoserCalibration(page, row)
      await expectNoHorizontalOverflow(page, viewport.width)
      if (MOBILE_WIDTHS.includes(viewport.width)) {
        await expectMinTapTarget(dialog.getByTestId('doser-calibration-run'))
        await expectMinTapTarget(dialog.getByTestId('smoke-doser-calibration-close'))
      }
      await dialog.getByTestId('smoke-doser-calibration-close').click()
    }
  }

  expect(doserRunCalls).toEqual([])
  expect(doserSaveCalls).toEqual([])
  expect(unexpectedDoserCalibrationRequests).toEqual([])
  expect(browserErrors).toEqual([])
})

test('UX regression: distinguish loading, missing and disabled pH history', async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    await seedFullSmokeConfiguration(api, { fileDrivers: true })
  } finally {
    await api.dispose()
  }
  let release
  const pending = new Promise(resolve => { release = resolve })
  let missing = true
  await page.route('**/api/phprobes/*/readings', async route => {
    await pending
    await route.fulfill(missing ? { status: 404, json: {} } : { json: { current: [], historical: [] } })
  })
  await page.goto('/ph')
  const name = page.getByText(PH_NAME, { exact: true }).first()
  await name.click()
  try {
    await expect(page.getByText(/Loading pH history/)).toBeVisible()
  } finally {
    release()
  }
  await expect(page.getByText('No stored history found.')).toBeVisible()
  missing = false
  await page.reload()
  await name.click()
  await expect(page.getByText(/Sampling disabled/)).toBeVisible()
})
