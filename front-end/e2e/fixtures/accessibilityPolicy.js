function normalizeTarget (target) {
  if (!Array.isArray(target)) {
    return target == null ? [] : [String(target)]
  }

  return target.map(selector => String(selector)).sort(compareStrings)
}

function compareStrings (left, right) {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

function findingKey (finding) {
  return JSON.stringify([
    finding.screenId,
    finding.stateId,
    finding.theme,
    finding.ruleId,
    normalizeTarget(finding.target)
  ])
}

function sortFindings (findings) {
  return [...findings].sort((left, right) => {
    const keyOrder = compareStrings(findingKey(left), findingKey(right))
    if (keyOrder !== 0) return keyOrder
    return compareStrings(JSON.stringify(left), JSON.stringify(right))
  })
}

function normalizeViolations (context, violations = []) {
  const findings = violations.flatMap(violation => {
    return (violation.nodes || []).map(node => ({
      screenId: context.screenId,
      stateId: context.stateId,
      theme: context.theme,
      ruleId: violation.id,
      impact: violation.impact == null ? null : violation.impact,
      help: violation.help,
      helpUrl: violation.helpUrl,
      target: normalizeTarget(node.target)
    }))
  })

  return sortFindings(findings)
}

function partitionFindings (findings, baselineKeys = []) {
  const baseline = new Set()
  for (const key of baselineKeys) {
    if (baseline.has(key)) {
      throw new Error(`Duplicate accessibility baseline key: ${key}`)
    }
    baseline.add(key)
  }

  const blocking = []
  const matched = []
  const newLowerImpact = []
  const observedBaselineKeys = new Set()

  for (const finding of findings) {
    if (finding.impact !== 'minor' && finding.impact !== 'moderate') {
      blocking.push(finding)
      continue
    }

    const key = findingKey(finding)
    if (baseline.has(key)) {
      matched.push(finding)
      observedBaselineKeys.add(key)
    } else {
      newLowerImpact.push(finding)
    }
  }

  return {
    blocking: sortFindings(blocking),
    matched: sortFindings(matched),
    newLowerImpact: sortFindings(newLowerImpact),
    staleBaseline: [...baseline]
      .filter(key => !observedBaselineKeys.has(key))
      .sort(compareStrings)
  }
}

module.exports = {
  findingKey,
  normalizeViolations,
  partitionFindings,
  sortFindings
}
