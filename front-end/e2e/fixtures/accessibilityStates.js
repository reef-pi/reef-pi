const { SEEDED_LANDING_SCREENS } = require('./seededScreenCatalog')
const { THEMES } = require('./accessibilityScan')

async function openModule (navBar, moduleId) {
  await navBar.open(moduleId)
}

async function openAction (page, name, action) {
  await page.getByRole('button', { name: `Actions for ${name}` }).click()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}

async function openEquipmentAction (page, name, action) {
  const row = page.locator('[data-testid^="equipment-row-"]').filter({ hasText: name }).first()
  await row.getByRole('button', { name: 'Equipment actions' }).click()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}

function editState ({ id, screenId, name, readiness, equipment = false }) {
  return {
    id,
    screenId,
    readiness: { kind: 'testId', value: readiness },
    open: async ({ page, navBar }) => {
      await openModule(navBar, screenId)
      if (equipment) {
        await openEquipmentAction(page, name, 'Edit')
      } else {
        await openAction(page, name, 'Edit')
      }
    },
    close: async ({ page }) => page.goto('/')
  }
}

const ACCESSIBILITY_STATES = [
  editState({ id: 'equipment-edit', screenId: 'equipment', name: 'Return', readiness: 'smoke-equipment-name', equipment: true }),
  editState({ id: 'timer-edit', screenId: 'timers', name: 'Nightly Skimmer Run', readiness: 'smoke-timer-name' }),
  editState({ id: 'macro-edit', screenId: 'macro', name: 'Feed Start', readiness: 'smoke-macro-name' }),
  editState({ id: 'lighting-edit', screenId: 'lighting', name: 'Kessil A360', readiness: 'lighting-profile-selector' }),
  editState({ id: 'temperature-edit', screenId: 'temperature', name: 'Biocube29 Temperature', readiness: 'smoke-temperature-name' }),
  editState({ id: 'ato-edit', screenId: 'ato', name: 'Biocube29 ATO', readiness: 'smoke-ato-name' }),
  editState({ id: 'ph-edit', screenId: 'ph', name: 'Biocube29 pH', readiness: 'smoke-ph-name' }),
  {
    id: 'ph-calibration',
    screenId: 'ph',
    readiness: { kind: 'css', value: '.reefpi-dialog' },
    open: async ({ page, navBar }) => {
      await openModule(navBar, 'ph')
      await page.locator('button[name^="calibrate-probe-"]').click()
    },
    close: async ({ page }) => page.locator('.reefpi-dialog button[data-action="abort"]').click()
  },
  editState({ id: 'doser-edit', screenId: 'doser', name: 'Two Part - CaCO3', readiness: 'smoke-doser-name' }),
  {
    id: 'doser-calibration',
    screenId: 'doser',
    readiness: { kind: 'css', value: '.reefpi-dialog' },
    open: async ({ page, navBar }) => {
      await openModule(navBar, 'doser')
      const response = await page.request.get('/api/doser/pumps')
      const dosers = await response.json()
      const doser = dosers.find(item => item.name === 'Two Part - CaCO3')
      await page.getByTestId(`smoke-doser-calibrate-${doser.id}`).click()
    },
    close: async ({ page }) => page.getByTestId('smoke-doser-calibration-close').click()
  },
  {
    id: 'destructive-confirmation',
    screenId: 'equipment',
    readiness: { kind: 'css', value: '.reefpi-dialog' },
    open: async ({ page, navBar }) => {
      await openModule(navBar, 'equipment')
      await openEquipmentAction(page, 'Return', 'Delete')
    },
    close: async ({ page }) => page.locator('.reefpi-dialog button[data-action="abort"]').click()
  }
]

const EXPECTED_ACCESSIBILITY_SCAN_COUNT =
  (SEEDED_LANDING_SCREENS.length + ACCESSIBILITY_STATES.length) * THEMES.length

function readinessLocator (page, readiness) {
  if (readiness.kind === 'testId') {
    return page.getByTestId(readiness.value)
  }
  return page.locator(readiness.value)
}

module.exports = {
  ACCESSIBILITY_STATES,
  EXPECTED_ACCESSIBILITY_SCAN_COUNT,
  readinessLocator
}
