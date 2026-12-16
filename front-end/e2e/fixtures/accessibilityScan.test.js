const fs = require('fs').promises
const os = require('os')
const path = require('path')

const mockAnalyze = jest.fn()
const mockBuilder = {
  withTags: jest.fn(() => mockBuilder),
  analyze: mockAnalyze
}
const mockAxeBuilder = jest.fn(() => mockBuilder)

jest.mock('@axe-core/playwright', () => ({ default: mockAxeBuilder }))

const {
  AXE_WCAG_TAGS,
  THEMES,
  compareAccessibilityRun,
  runAxeScan,
  writeAccessibilityReport
} = require('./accessibilityScan')
const { findingKey } = require('./accessibilityPolicy')

const context = { screenId: 'equipment', stateId: 'landing', theme: 'dark' }

describe('accessibility scan helpers', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('runs axe with WCAG A and AA tags and normalizes its violations', async () => {
    const page = { name: 'page' }
    mockAnalyze.mockResolvedValue({
      violations: [{
        id: 'label',
        impact: 'serious',
        help: 'Form elements must have labels',
        helpUrl: 'https://dequeuniversity.com/rules/axe/label',
        nodes: [{ target: ['#field'] }]
      }]
    })

    await expect(runAxeScan(page, context)).resolves.toEqual([{
      ...context,
      ruleId: 'label',
      impact: 'serious',
      help: 'Form elements must have labels',
      helpUrl: 'https://dequeuniversity.com/rules/axe/label',
      target: ['#field']
    }])
    expect(mockAxeBuilder).toHaveBeenCalledWith({ page })
    expect(mockBuilder.withTags).toHaveBeenCalledWith(AXE_WCAG_TAGS)
    expect(AXE_WCAG_TAGS).toEqual([
      'wcag2a',
      'wcag2aa',
      'wcag21a',
      'wcag21aa',
      'wcag22a',
      'wcag22aa'
    ])
  })

  it('writes a deterministic versioned report and creates its parent directory', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'reef-pi-a11y-'))
    const reportPath = path.join(root, 'nested', 'axe-report.json')
    const findings = [
      { ...context, screenId: 'timers', ruleId: 'label', impact: 'serious', help: 'Label', helpUrl: 'help', target: ['#z'] },
      { ...context, screenId: 'equipment', ruleId: 'label', impact: 'serious', help: 'Label', helpUrl: 'help', target: ['#a'] }
    ]
    const scanContexts = [
      { screenId: 'timers', stateId: 'landing', theme: 'dark' },
      { screenId: 'equipment', stateId: 'landing', theme: 'light' }
    ]

    try {
      await writeAccessibilityReport(reportPath, { scanContexts, findings })
      const report = JSON.parse(await fs.readFile(reportPath, 'utf8'))

      expect(report).toEqual({
        schema: 'reef-pi.accessibility-report',
        version: 1,
        scanContexts: [scanContexts[1], scanContexts[0]],
        findings: [findings[1], findings[0]]
      })
    } finally {
      await fs.rm(root, { recursive: true, force: true })
    }
  })

  it('fails closed for a serious finding and allows an exact lower-impact baseline match', () => {
    const serious = { ...context, ruleId: 'label', impact: 'serious', target: ['#broken'] }
    const moderate = { ...context, ruleId: 'contrast', impact: 'moderate', target: ['#legacy'] }

    expect(compareAccessibilityRun([serious], [])).toMatchObject({ blocking: [serious] })
    expect(compareAccessibilityRun([moderate], [findingKey(moderate)])).toEqual({
      blocking: [],
      matched: [moderate],
      newLowerImpact: [],
      staleBaseline: []
    })
  })

  it('defines the four supported themes in traversal order', () => {
    expect(THEMES).toEqual(['light', 'dark', 'actinic', 'classic'])
  })
})
