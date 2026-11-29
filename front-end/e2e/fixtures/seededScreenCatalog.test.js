const {
  REQUIRED_LANDING_SCREEN_IDS,
  SEEDED_LANDING_SCREENS,
  validateSeededLandingScreens
} = require('./seededScreenCatalog')

const requiredIds = [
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

describe('seeded screen catalog', () => {
  it('enumerates every required landing screen exactly once', () => {
    const ids = SEEDED_LANDING_SCREENS.map(screen => screen.id)

    expect(REQUIRED_LANDING_SCREEN_IDS).toEqual(requiredIds)
    expect(ids).toEqual(requiredIds)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('provides valid navigation and readiness metadata for every screen', () => {
    expect(() => validateSeededLandingScreens(SEEDED_LANDING_SCREENS)).not.toThrow()

    for (const screen of SEEDED_LANDING_SCREENS) {
      expect(['dashboard', 'configuration', 'module', 'direct']).toContain(screen.kind)
      expect(screen.route).toEqual(expect.any(String))
      expect(screen.route.length).toBeGreaterThan(0)
      expect(screen.expectedText.length).toBeGreaterThan(0)
    }
  })

  it('rejects duplicate catalog IDs', () => {
    expect(() => validateSeededLandingScreens([
      { id: 'same', kind: 'module', route: '/one', expectedText: ['One'] },
      { id: 'same', kind: 'module', route: '/two', expectedText: ['Two'] }
    ])).toThrow('Duplicate seeded screen id: same')
  })

  it.each([
    ['unsupported kind', { id: 'invalid', kind: 'unknown', route: '/route', expectedText: ['Ready'] }],
    ['missing route', { id: 'invalid', kind: 'module', route: '', expectedText: ['Ready'] }],
    ['missing readiness text', { id: 'invalid', kind: 'module', route: '/route', expectedText: [] }]
  ])('rejects an entry with %s', (description, screen) => {
    expect(() => validateSeededLandingScreens([screen])).toThrow('Invalid seeded screen: invalid')
  })
})
