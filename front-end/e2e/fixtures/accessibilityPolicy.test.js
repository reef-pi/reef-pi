const {
  findingKey,
  normalizeViolations,
  partitionFindings,
  sortFindings
} = require('./accessibilityPolicy')

const context = {
  screenId: 'equipment',
  stateId: 'edit-form',
  theme: 'dark'
}

function finding (overrides = {}) {
  return {
    ...context,
    ruleId: 'color-contrast',
    impact: 'moderate',
    help: 'Elements must meet minimum color contrast ratio thresholds',
    helpUrl: 'https://dequeuniversity.com/rules/axe/color-contrast',
    target: ['.equipment-name'],
    ...overrides
  }
}

describe('accessibility finding policy', () => {
  it('normalizes one stable record per axe node and sorts target selectors', () => {
    const violations = [{
      id: 'label',
      impact: 'serious',
      help: 'Form elements must have labels',
      helpUrl: 'https://dequeuniversity.com/rules/axe/label',
      nodes: [
        { target: ['#second', '.field'] },
        { target: ['#first'] }
      ]
    }]

    expect(normalizeViolations(context, violations)).toEqual([
      {
        ...context,
        ruleId: 'label',
        impact: 'serious',
        help: 'Form elements must have labels',
        helpUrl: 'https://dequeuniversity.com/rules/axe/label',
        target: ['#first']
      },
      {
        ...context,
        ruleId: 'label',
        impact: 'serious',
        help: 'Form elements must have labels',
        helpUrl: 'https://dequeuniversity.com/rules/axe/label',
        target: ['#second', '.field']
      }
    ])
  })

  it('sorts findings deterministically without mutating the input', () => {
    const input = [
      finding({ screenId: 'timers', target: ['#z'] }),
      finding({ screenId: 'equipment', target: ['#a'] })
    ]

    expect(sortFindings(input)).toEqual([input[1], input[0]])
    expect(input[0].screenId).toBe('timers')
  })

  it('keeps serious, critical, and unknown-impact findings blocking even when baselined', () => {
    const findings = [
      finding({ impact: 'serious', target: ['#serious'] }),
      finding({ impact: 'critical', target: ['#critical'] }),
      finding({ impact: null, target: ['#unknown'] })
    ]
    const baseline = findings.map(findingKey)

    expect(partitionFindings(findings, baseline)).toEqual({
      blocking: sortFindings(findings),
      matched: [],
      newLowerImpact: [],
      staleBaseline: baseline.slice().sort()
    })
  })

  it('reports matched, new, and stale lower-impact baseline entries', () => {
    const matched = finding({ impact: 'minor', target: ['#matched'] })
    const added = finding({ impact: 'moderate', target: ['#added'] })
    const stale = findingKey(finding({ impact: 'minor', target: ['#stale'] }))

    expect(partitionFindings([added, matched], [findingKey(matched), stale])).toEqual({
      blocking: [],
      matched: [matched],
      newLowerImpact: [added],
      staleBaseline: [stale]
    })
  })

  it('rejects duplicate baseline keys', () => {
    const key = findingKey(finding())

    expect(() => partitionFindings([], [key, key])).toThrow('Duplicate accessibility baseline key')
  })

  it.each([
    ['screenId', 'timers'],
    ['stateId', 'create-form'],
    ['theme', 'actinic'],
    ['ruleId', 'label'],
    ['target', ['#different']]
  ])('includes %s in the stable finding key', (field, value) => {
    expect(findingKey(finding({ [field]: value }))).not.toBe(findingKey(finding()))
  })
})
