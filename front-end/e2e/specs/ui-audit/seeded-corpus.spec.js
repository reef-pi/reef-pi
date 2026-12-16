const { test, expect } = require('@playwright/test')
const { createSmokeApi, seedFullSmokeConfiguration } = require('../../fixtures/apiSeed')
const { NavBar } = require('../../pages/navBar')
const { CameraPage } = require('../../pages/cameraPage')
const { InstancesPage } = require('../../pages/instancesPage')
const { JournalPage } = require('../../pages/journalPage')
const { SEEDED_LANDING_SCREENS } = require('../../fixtures/seededScreenCatalog')
const {
  captureUiAuditScreenshot,
  collectObjectiveFindings,
  createUiAuditObserver
} = require('../../fixtures/uiAudit')

const designSystemReferences = [
  'front-end/design-system/SKILL.md',
  'front-end/design-system/colors_and_type.css',
  'front-end/design-system/ui_kits/reef-pi-app'
]

const desktopViewport = { name: 'desktop', size: { width: 1440, height: 1000 } }
const mobileViewport = { name: 'mobile', size: { width: 390, height: 844 } }

async function expectNoFatalError (page) {
  await expect(page.getByText('Something went wrong')).toHaveCount(0)
}

async function expectPageText (page, values) {
  for (const value of values) {
    await expect(page.locator('body')).toContainText(value)
  }
  await expectNoFatalError(page)
}

async function seedForCapture (baseURL) {
  const api = await createSmokeApi(baseURL)
  try {
    await seedFullSmokeConfiguration(api)
  } finally {
    await api.dispose()
  }
}

async function expectShellForViewport (page, viewport) {
  await expect(page.getByTestId('smoke-shell-root')).toBeVisible()

  if (viewport.name === 'mobile') {
    await expect(page.getByTestId('smoke-nav')).toBeVisible()
    await expect(page.getByRole('button', { name: 'More routes' })).toBeVisible()
  } else {
    await expect(page.getByTestId('smoke-tab-dashboard')).toBeVisible()
  }
}

async function openRoute (page, navBar, viewport, moduleId) {
  const tab = navBar.tab(moduleId).first()
  if (!await tab.isVisible()) {
    await page.getByRole('button', { name: 'More routes' }).click()
    await expect(tab).toBeVisible()
  }
  await tab.click()
}

async function captureCurrentScreen ({ page, moduleId, screenName, viewport, route, tab = null, auditObserver }) {
  const objectiveFindings = await collectObjectiveFindings(page, {
    requiredAnchors: ['[data-testid="smoke-shell-root"]']
  })
  if (auditObserver) {
    const eventFindings = auditObserver.findings()
    objectiveFindings.consoleErrors = eventFindings.consoleErrors
    objectiveFindings.failedRequests = eventFindings.failedRequests
    auditObserver.reset()
  }

  await captureUiAuditScreenshot({
    page,
    moduleId,
    screenName,
    viewportName: viewport.name,
    viewport: viewport.size,
    seedProfile: 'full-smoke',
    route,
    tab,
    objectiveFindings,
    designSystemReferences
  })
}

async function openDashboard (page, navBar, viewport, auditObserver) {
  await page.goto('/')
  await expectShellForViewport(page, viewport)
  await expectPageText(page, ['Temperature', 'pH', 'ATO'])
  await captureCurrentScreen({
    page,
    moduleId: 'dashboard',
    screenName: 'landing',
    viewport,
    route: '/',
    auditObserver
  })
}

async function openConfigurationTab (page, navBar, viewport, tabId, moduleId, expectedText, auditObserver) {
  await openRoute(page, navBar, viewport, 'configuration')
  await page.locator(tabId).click()
  await expectPageText(page, expectedText)
  await captureCurrentScreen({
    page,
    moduleId,
    screenName: 'landing',
    viewport,
    route: '/configuration',
    tab: tabId.replace(/^#config-/, ''),
    auditObserver
  })
}

async function openModule (page, navBar, viewport, moduleId, expectedText, auditObserver) {
  await openRoute(page, navBar, viewport, moduleId)
  await expectPageText(page, expectedText)
  await captureCurrentScreen({
    page,
    moduleId,
    screenName: 'landing',
    viewport,
    route: `/${moduleId}`,
    auditObserver
  })
}

async function openDirectModule (page, viewport, moduleId, expectedText, auditObserver) {
  await page.goto(`/${moduleId}`)
  await expectShellForViewport(page, viewport)
  await expectPageText(page, expectedText)
  await captureCurrentScreen({
    page,
    moduleId,
    screenName: 'landing',
    viewport,
    route: `/${moduleId}`,
    auditObserver
  })
}

async function captureLandingScreen (page, navBar, viewport, screen, auditObserver) {
  if (screen.kind === 'dashboard') {
    await openDashboard(page, navBar, viewport, auditObserver)
    return
  }

  if (screen.kind === 'configuration') {
    await openConfigurationTab(page, navBar, viewport, screen.tab, screen.id, screen.expectedText, auditObserver)
    return
  }

  if (screen.kind === 'direct') {
    await openDirectModule(page, viewport, screen.id, screen.expectedText, auditObserver)
    return
  }

  await openModule(page, navBar, viewport, screen.id, screen.expectedText, auditObserver)
}

async function captureLandingScreens (page, navBar, viewport, screens, auditObserver) {
  for (const screen of screens) {
    await captureLandingScreen(page, navBar, viewport, screen, auditObserver)
  }
}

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

test.describe('seeded UI audit screenshot corpus', () => {
  test.setTimeout(120000)

  test('captures desktop screenshots for the seeded module corpus', async ({ page, baseURL }) => {
    await page.setViewportSize(desktopViewport.size)
    await seedForCapture(baseURL)
    await installMiscRouteFixtures(page)

    const navBar = new NavBar(page)
    const auditObserver = createUiAuditObserver(page)
    try {
      await captureLandingScreens(page, navBar, desktopViewport, SEEDED_LANDING_SCREENS, auditObserver)
    } finally {
      auditObserver.dispose()
    }
  })

  test('captures mobile shell and major module landing states', async ({ page, baseURL }) => {
    await page.setViewportSize(mobileViewport.size)
    await seedForCapture(baseURL)
    await installMiscRouteFixtures(page)

    const navBar = new NavBar(page)
    const auditObserver = createUiAuditObserver(page)
    const mobileScreenIds = new Set([
      'dashboard',
      'configuration-settings',
      'configuration-drivers',
      'configuration-connectors',
      'configuration-telemetry',
      'equipment',
      'lighting',
      'temperature',
      'ato',
      'ph',
      'camera',
      'journal',
      'manager'
    ])
    const mobileScreens = SEEDED_LANDING_SCREENS.filter(screen => mobileScreenIds.has(screen.id))
    try {
      await captureLandingScreens(page, navBar, mobileViewport, mobileScreens, auditObserver)
    } finally {
      auditObserver.dispose()
    }
  })
})
