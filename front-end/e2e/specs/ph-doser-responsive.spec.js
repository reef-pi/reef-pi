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
let phCalibrationCalls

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

test.beforeEach(async ({ page, baseURL }) => {
  const api = await createSmokeApi(baseURL)
  try {
    await seedFullSmokeConfiguration(api)
  } finally {
    await api.dispose()
  }

  phCalibrationCalls = []
  await page.route('**/api/phprobes/*/read', route => route.fulfill({ json: { value: 8.12 } }))
  await page.route('**/api/phprobes/*/calibratepoint', async route => {
    phCalibrationCalls.push(await route.request().postDataJSON())
    await route.fulfill({ json: {} })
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

      await page.goto('/ph')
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
})
