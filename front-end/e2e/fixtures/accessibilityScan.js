const fs = require('fs').promises
const path = require('path')
const AxeBuilder = require('@axe-core/playwright').default
const { normalizeViolations, partitionFindings, sortFindings } = require('./accessibilityPolicy')

const AXE_WCAG_TAGS = [
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22a',
  'wcag22aa'
]

const THEMES = ['light', 'dark', 'actinic', 'classic']

function compareJson (left, right) {
  const leftJson = JSON.stringify(left)
  const rightJson = JSON.stringify(right)
  if (leftJson < rightJson) return -1
  if (leftJson > rightJson) return 1
  return 0
}

async function runAxeScan (page, context) {
  const results = await new AxeBuilder({ page })
    .withTags(AXE_WCAG_TAGS)
    .analyze()

  return normalizeViolations(context, results.violations)
}

function compareAccessibilityRun (findings, baselineKeys) {
  return partitionFindings(findings, baselineKeys)
}

async function writeAccessibilityReport (reportPath, { scanContexts, findings }) {
  const report = {
    schema: 'reef-pi.accessibility-report',
    version: 1,
    scanContexts: [...scanContexts].sort(compareJson),
    findings: sortFindings(findings)
  }

  await fs.mkdir(path.dirname(reportPath), { recursive: true })
  await fs.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`)
}

module.exports = {
  AXE_WCAG_TAGS,
  THEMES,
  compareAccessibilityRun,
  runAxeScan,
  writeAccessibilityReport
}
