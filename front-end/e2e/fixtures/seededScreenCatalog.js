const REQUIRED_LANDING_SCREEN_IDS = [
  'dashboard',
  'configuration-settings',
  'configuration-drivers',
  'configuration-connectors',
  'configuration-telemetry',
  'configuration-authentication',
  'configuration-errors',
  'configuration-admin',
  'configuration-about',
  'equipment',
  'timers',
  'lighting',
  'temperature',
  'ato',
  'ph',
  'doser',
  'macro',
  'camera',
  'journal',
  'manager'
]

const SEEDED_LANDING_SCREENS = [
  { id: 'dashboard', kind: 'dashboard', route: '/', expectedText: ['Temperature', 'pH', 'ATO'] },
  { id: 'configuration-settings', kind: 'configuration', route: '/configuration', tab: '#config-nomatch', expectedText: ['Interface', 'Language'] },
  { id: 'configuration-drivers', kind: 'configuration', route: '/configuration', tab: '#config-drivers', expectedText: ['Drivers', 'pca9685', 'ph', 'hs103'] },
  { id: 'configuration-connectors', kind: 'configuration', route: '/configuration', tab: '#config-connectors', expectedText: ['Add connector', 'O1', 'O8', 'I1', 'I3', 'J0', 'J1', 'AI1', 'AI2'] },
  { id: 'configuration-telemetry', kind: 'configuration', route: '/configuration', tab: '#config-telemetry', expectedText: ['Telemetry', 'Adafruit.IO', 'MQTT'] },
  { id: 'configuration-authentication', kind: 'configuration', route: '/configuration', tab: '#config-authentication', expectedText: ['Credentials', 'Username'] },
  { id: 'configuration-errors', kind: 'configuration', route: '/configuration', tab: '#config-errors', expectedText: ['No errors recorded'] },
  { id: 'configuration-admin', kind: 'configuration', route: '/configuration', tab: '#config-admin', expectedText: ['Reload', 'Download current database'] },
  { id: 'configuration-about', kind: 'configuration', route: '/configuration', tab: '#config-about', expectedText: ['Version', 'Website'] },
  { id: 'equipment', kind: 'module', route: '/equipment', expectedText: ['Return', 'Light', 'Heater', 'Skimmer', 'Fan', 'ATO Pump'] },
  { id: 'timers', kind: 'module', route: '/timers', expectedText: ['Nightly Skimmer Run'] },
  { id: 'lighting', kind: 'module', route: '/lighting', expectedText: ['Kessil A360'] },
  { id: 'temperature', kind: 'module', route: '/temperature', expectedText: ['Biocube29 Temperature'] },
  { id: 'ato', kind: 'module', route: '/ato', expectedText: ['Biocube29 ATO'] },
  { id: 'ph', kind: 'module', route: '/ph', expectedText: ['Biocube29 pH'] },
  { id: 'doser', kind: 'module', route: '/doser', expectedText: ['Two Part - CaCO3'] },
  { id: 'macro', kind: 'module', route: '/macro', expectedText: ['Feed Start', 'Water Change'] },
  { id: 'camera', kind: 'module', route: '/camera', expectedText: ['No images yet', 'Configure'] },
  { id: 'journal', kind: 'module', route: '/journal', expectedText: ['Tank Notes'] },
  { id: 'manager', kind: 'direct', route: '/manager', expectedText: ['Display Tank', 'Frag Tank'] }
]

function validateSeededLandingScreens (screens) {
  const ids = new Set()
  for (const screen of screens) {
    if (ids.has(screen.id)) {
      throw new Error(`Duplicate seeded screen id: ${screen.id}`)
    }
    ids.add(screen.id)

    const validKind = ['dashboard', 'configuration', 'module', 'direct'].includes(screen.kind)
    const validRoute = typeof screen.route === 'string' && screen.route.length > 0
    const validReadiness = Array.isArray(screen.expectedText) && screen.expectedText.length > 0 &&
      screen.expectedText.every(text => typeof text === 'string' && text.length > 0)
    const validTab = screen.kind !== 'configuration' || (typeof screen.tab === 'string' && screen.tab.length > 0)

    if (!screen.id || !validKind || !validRoute || !validReadiness || !validTab) {
      throw new Error(`Invalid seeded screen: ${screen.id || 'unknown'}`)
    }
  }

  return screens
}

validateSeededLandingScreens(SEEDED_LANDING_SCREENS)

module.exports = {
  REQUIRED_LANDING_SCREEN_IDS,
  SEEDED_LANDING_SCREENS,
  validateSeededLandingScreens
}
