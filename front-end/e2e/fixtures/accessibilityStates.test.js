const { SEEDED_LANDING_SCREENS } = require('./seededScreenCatalog')
const {
  ACCESSIBILITY_STATES,
  EXPECTED_ACCESSIBILITY_SCAN_COUNT
} = require('./accessibilityStates')
const { THEMES } = require('./accessibilityScan')

const requiredStateIds = [
  'equipment-edit',
  'timer-edit',
  'macro-edit',
  'lighting-edit',
  'temperature-edit',
  'ato-edit',
  'ph-edit',
  'ph-calibration',
  'doser-edit',
  'doser-calibration',
  'destructive-confirmation'
]

describe('accessibility interactive states', () => {
  it('enumerates every required state exactly once', () => {
    const ids = ACCESSIBILITY_STATES.map(state => state.id)

    expect(ids).toEqual(requiredStateIds)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('declares readiness, opening, and cleanup behavior for every state', () => {
    for (const state of ACCESSIBILITY_STATES) {
      expect(state.readiness).toEqual({
        kind: expect.stringMatching(/^(testId|css)$/),
        value: expect.any(String)
      })
      expect(state.readiness.value.length).toBeGreaterThan(0)
      expect(state.open).toEqual(expect.any(Function))
      expect(state.close).toEqual(expect.any(Function))
    }
  })

  it('accounts for every landing and interactive state in all four themes', () => {
    expect(EXPECTED_ACCESSIBILITY_SCAN_COUNT).toBe(
      (SEEDED_LANDING_SCREENS.length + ACCESSIBILITY_STATES.length) * THEMES.length
    )
    expect(EXPECTED_ACCESSIBILITY_SCAN_COUNT).toBe(124)
  })
})
