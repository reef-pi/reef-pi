function sortedSamples (values) {
  if (!Array.isArray(values) || values.length === 0 || values.some(value => !Number.isFinite(value))) {
    throw new TypeError('samples must be a non-empty array of finite numbers')
  }
  return [...values].sort((left, right) => left - right)
}

export function median (values) {
  const sorted = sortedSamples(values)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle]
}

export function percentile (values, percentileValue) {
  const sorted = sortedSamples(values)
  if (!Number.isFinite(percentileValue) || percentileValue <= 0 || percentileValue > 100) {
    throw new RangeError('percentile must be greater than 0 and at most 100')
  }
  const index = Math.ceil((percentileValue / 100) * sorted.length) - 1
  return sorted[index]
}

export function medianAbsoluteDeviation (values) {
  const center = median(values)
  return median(values.map(value => Math.abs(value - center)))
}

export function summarizeSamples (values) {
  const sorted = sortedSamples(values)
  return {
    count: sorted.length,
    median: median(sorted),
    p95: percentile(sorted, 95),
    mad: medianAbsoluteDeviation(sorted),
    min: sorted[0],
    max: sorted[sorted.length - 1]
  }
}

const METRIC_KINDS = new Set(['timing', 'bytes', 'cpu', 'rss'])

export function classifyMetric ({ id, kind, baseline, candidate }) {
  if (!METRIC_KINDS.has(kind)) {
    throw new TypeError('metric kind must be one of timing, bytes, cpu, or rss')
  }
  const baselineSummary = summarizeSamples(baseline)
  const candidateSummary = summarizeSamples(candidate)
  if (baselineSummary.median < 0 || (baselineSummary.median === 0 && kind === 'timing')) {
    throw new RangeError('baseline median must be greater than zero')
  }

  const delta = candidateSummary.median - baselineSummary.median
  const deltaPercent = baselineSummary.median === 0 ? null : (delta / baselineSummary.median) * 100
  const variabilityAllowance = Math.max(baselineSummary.mad, candidateSummary.mad)
  const exceedsPercent = deltaPercent === null ? delta > 0 : deltaPercent > 10
  const exceedsVariability = delta > variabilityAllowance
  const exceedsTimingMinimum = kind !== 'timing' || delta >= 50
  const material = exceedsPercent && exceedsVariability && exceedsTimingMinimum
  const reasons = []

  if (material) {
    reasons.push('material-regression')
  } else {
    if (!exceedsPercent) reasons.push('percent-threshold')
    if (!exceedsVariability) reasons.push('variability-threshold')
    if (!exceedsTimingMinimum) reasons.push('absolute-timing-threshold')
  }

  return {
    id,
    kind,
    baseline: baselineSummary,
    candidate: candidateSummary,
    delta,
    deltaPercent,
    variabilityAllowance,
    material,
    reasons
  }
}

export function classifyComparison ({ baselineRounds, candidateRounds }) {
  if (!Array.isArray(baselineRounds) || baselineRounds.length === 0 ||
      !Array.isArray(candidateRounds) || candidateRounds.length === 0) {
    throw new TypeError('baselineRounds and candidateRounds must be non-empty arrays')
  }

  return Object.keys(baselineRounds[0]).sort().map(id => {
    const baselineMetrics = baselineRounds.map(round => round[id])
    const candidateMetrics = candidateRounds.map(round => round[id])
    const kind = baselineMetrics[0]?.kind
    if (baselineMetrics.some(metric => metric?.kind !== kind) ||
        candidateMetrics.some(metric => metric?.kind !== kind)) {
      throw new TypeError(`metric kind mismatch for ${id}`)
    }
    return classifyMetric({
      id,
      kind,
      baseline: baselineMetrics.map(metric => metric.value),
      candidate: candidateMetrics.map(metric => metric.value)
    })
  })
}
