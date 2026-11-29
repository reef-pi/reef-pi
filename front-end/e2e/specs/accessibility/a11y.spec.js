const path = require('path')
const { test, expect } = require('@playwright/test')
const { createSmokeApi, seedFullSmokeConfiguration } = require('../../fixtures/apiSeed')
const { CameraPage } = require('../../pages/cameraPage')
const { InstancesPage } = require('../../pages/instancesPage')
const { JournalPage } = require('../../pages/journalPage')
const { NavBar } = require('../../pages/navBar')
const { SEEDED_LANDING_SCREENS } = require('../../fixtures/seededScreenCatalog')
const {
  ACCESSIBILITY_STATES,
  EXPECTED_ACCESSIBILITY_SCAN_COUNT,
  readinessLocator
} = require('../../fixtures/accessibilityStates')
const {
  THEMES,
  compareAccessibilityRun,
  runAxeScan,
  writeAccessibilityReport
} = require('../../fixtures/accessibilityScan')
const { sortFindings } = require('../../fixtures/accessibilityPolicy')
const baseline = require('../../accessibility/baseline.json')

const reportPath = path.join(process.cwd(), 'test-results', 'accessibility', 'axe-report.json')
const scanContexts = []
const findings = []

async function installMiscRouteFixtures (page) {
  const camera = new CameraPage(page, null)
  const instances = new InstancesPage(page, null)
  const journal = new JournalPage(page, null)
  await page.route('**/api/capabilities', async route => {
    const response = await route.fetch()
    const capabilities = await response.json()
    await route.fulfill({ response, json: { ...capabilities, camera: true, journal: true } })
  })
  await camera.installApiFixture({ exposeCapability: false })
  await instances.installApiFixture({ exposeCapability: false })
  await journal.installApiFixture({ exposeCapability: false })
}

async function setTheme (page, theme) {
  await page.evaluate(value => window.localStorage.setItem('reefpi.theme', value), theme)
  await page.reload()
  await expectTheme(page, theme)
}

async function expectTheme (page, theme) {
  const root = page.locator('html')
  if (theme === 'light') {
    await expect(root).not.toHaveAttribute('data-theme')
  } else {
    await expect(root).toHaveAttribute('data-theme', theme)
  }
}

async function openLandingScreen (page, screen) {
  await page.goto(screen.route)
  await expect(page.getByTestId('smoke-shell-root')).toBeVisible()
  if (screen.kind === 'configuration') {
    await page.locator(screen.tab).click()
  }
  for (const text of screen.expectedText) {
    await expect(page.locator('body')).toContainText(text)
  }
}

async function scanContext (page, context) {
  await expectTheme(page, context.theme)
  scanContexts.push(context)
  const contextFindings = await runAxeScan(page, context)
  findings.push(...contextFindings)
}

function formatPolicyFailure (comparison) {
  return JSON.stringify({
    blocking: comparison.blocking,
    newLowerImpact: comparison.newLowerImpact,
    staleBaseline: comparison.staleBaseline
  }, null, 2)
}

test.describe('seeded accessibility matrix', () => {
  test.describe.configure({ mode: 'serial' })
  test.setTimeout(300000)

  test.beforeAll(async ({ baseURL }) => {
    const api = await createSmokeApi(baseURL)
    try {
      await seedFullSmokeConfiguration(api)
    } finally {
      await api.dispose()
    }
  })

  test.afterAll(async () => {
    await writeAccessibilityReport(reportPath, { scanContexts, findings })
  })

  test('rejects a controlled serious defect and accepts the corrected fixture', async ({ page }) => {
    const context = { screenId: 'controlled-fixture', stateId: 'missing-label', theme: 'light' }
    await page.setContent('<html lang="en"><head><title>Accessibility fixture</title></head><body><main><input id="unlabelled"></main></body></html>')

    const broken = compareAccessibilityRun(await runAxeScan(page, context), [])
    expect(broken.blocking.some(finding => finding.ruleId === 'label')).toBe(true)

    await page.setContent('<html lang="en"><head><title>Accessibility fixture</title></head><body><main><label for="labelled">Name</label><input id="labelled"></main></body></html>')
    const corrected = compareAccessibilityRun(await runAxeScan(page, context), [])
    expect(corrected.blocking).toEqual([])
  })

  test('scans every seeded landing and interactive state in every theme', async ({ page }, testInfo) => {
    await installMiscRouteFixtures(page)
    const lightResponse = await page.request.get('/api/lights')
    expect(lightResponse.ok(), 'seeded lighting API should be available').toBe(true)
    const seededLightNames = (await lightResponse.json()).map(light => light.name)
    expect(seededLightNames, 'seeded lighting API should contain the accessibility fixture').toContain('Kessil A360')
    await page.goto('/')

    const navBar = new NavBar(page)
    for (const theme of THEMES) {
      await setTheme(page, theme)

      for (const screen of SEEDED_LANDING_SCREENS) {
        await openLandingScreen(page, screen)
        await scanContext(page, { screenId: screen.id, stateId: 'landing', theme })
      }

      for (const state of ACCESSIBILITY_STATES) {
        await page.goto('/')
        await expect(page.getByTestId('smoke-shell-root')).toBeVisible()
        await state.open({ page, navBar })
        await expect(readinessLocator(page, state.readiness)).toBeVisible()
        await scanContext(page, { screenId: state.screenId, stateId: state.id, theme })
        await state.close({ page, navBar })
      }
    }

    expect(scanContexts).toHaveLength(EXPECTED_ACCESSIBILITY_SCAN_COUNT)
    const comparison = compareAccessibilityRun(findings, baseline)
    if (comparison.blocking.length || comparison.newLowerImpact.length || comparison.staleBaseline.length) {
      await testInfo.attach('axe-findings', {
        body: Buffer.from(formatPolicyFailure(comparison)),
        contentType: 'application/json'
      })
    }

    expect(comparison, formatPolicyFailure(comparison)).toEqual({
      blocking: [],
      matched: sortFindings(findings),
      newLowerImpact: [],
      staleBaseline: []
    })
  })
})
