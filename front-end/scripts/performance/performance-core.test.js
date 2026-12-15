const path = require('path')
const { execFileSync } = require('child_process')

const corePath = path.resolve(__dirname, 'performance-core.mjs')

function runCore (source, input = {}) {
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import * as core from ${JSON.stringify(`file://${corePath}`)};
    const input = ${JSON.stringify(input)};
    ${source}
  `], { encoding: 'utf8' })
  return JSON.parse(output)
}

describe('performance statistics', () => {
  it('summarizes ordered and unordered samples without mutating them', () => {
    const input = [90, 100, 300, 110, 100]
    const result = runCore(`
      const before = [...input];
      console.log(JSON.stringify({
        oddMedian: core.median([3, 1, 2]),
        evenMedian: core.median([9, 1, 5, 3]),
        p95: core.percentile(input, 95),
        summary: core.summarizeSamples(input),
        unchanged: JSON.stringify(input) === JSON.stringify(before)
      }));
    `, input)

    expect(result).toEqual({
      oddMedian: 2,
      evenMedian: 4,
      p95: 300,
      summary: {
        count: 5,
        median: 100,
        p95: 300,
        mad: 10,
        min: 90,
        max: 300
      },
      unchanged: true
    })
  })

  it('rejects empty and non-finite samples', () => {
    const result = runCore(`
      const attempts = [
        () => core.median([]),
        () => core.median([1, Number.NaN]),
        () => core.percentile([1, Number.POSITIVE_INFINITY], 95),
        () => core.percentile([1, 2], 0)
      ];
      console.log(JSON.stringify(attempts.map(attempt => {
        try {
          attempt();
          return null;
        } catch (error) {
          return error.message;
        }
      })));
    `)

    expect(result).toEqual([
      'samples must be a non-empty array of finite numbers',
      'samples must be a non-empty array of finite numbers',
      'samples must be a non-empty array of finite numbers',
      'percentile must be greater than 0 and at most 100'
    ])
  })
})

describe('performance regression policy', () => {
  function classify (overrides = {}) {
    return runCore(`
      console.log(JSON.stringify(core.classifyMetric(input)));
    `, {
      id: 'bundle:js',
      kind: 'bytes',
      baseline: [100, 100, 100, 100, 100],
      candidate: [120, 120, 120, 120, 120],
      ...overrides
    })
  }

  it('requires more than ten percent regression', () => {
    const result = classify({ candidate: [110, 110, 110, 110, 110] })

    expect(result.delta).toBe(10)
    expect(result.deltaPercent).toBe(10)
    expect(result.material).toBe(false)
    expect(result.reasons).toContain('percent-threshold')
  })

  it('requires timing regressions to be at least fifty milliseconds', () => {
    const result = classify({
      id: 'cold-load',
      kind: 'timing',
      candidate: [145, 145, 145, 145, 145]
    })

    expect(result.material).toBe(false)
    expect(result.reasons).toContain('absolute-timing-threshold')
  })

  it('does not flag a delta hidden by observed variability', () => {
    const result = classify({
      candidate: [40, 80, 120, 160, 200]
    })

    expect(result.delta).toBe(20)
    expect(result.variabilityAllowance).toBe(40)
    expect(result.material).toBe(false)
    expect(result.reasons).toContain('variability-threshold')
  })

  it.each(['bytes', 'cpu', 'rss'])('flags material %s regressions from medians', kind => {
    const result = classify({ kind })

    expect(result).toMatchObject({
      kind,
      delta: 20,
      deltaPercent: 20,
      variabilityAllowance: 0,
      material: true,
      reasons: ['material-regression']
    })
    expect(result.baseline).toMatchObject({ median: 100, p95: 100, mad: 0 })
    expect(result.candidate).toMatchObject({ median: 120, p95: 120, mad: 0 })
  })

  it('uses medians rather than p95 to classify regressions', () => {
    const result = classify({
      baseline: [100, 100, 100, 100, 1000]
    })

    expect(result.baseline.p95).toBe(1000)
    expect(result.candidate.p95).toBe(120)
    expect(result.material).toBe(true)
  })

  it('classifies every route independently from the aggregate sequence', () => {
    const baselineRounds = Array.from({ length: 5 }, () => ({
      'route:ph': { kind: 'timing', value: 100 },
      'route-sequence': { kind: 'timing', value: 1000 }
    }))
    const candidateRounds = Array.from({ length: 5 }, () => ({
      'route:ph': { kind: 'timing', value: 160 },
      'route-sequence': { kind: 'timing', value: 1040 }
    }))
    const result = runCore(`
      console.log(JSON.stringify(core.classifyComparison(input)));
    `, { baselineRounds, candidateRounds })

    expect(result.map(metric => ({ id: metric.id, material: metric.material }))).toEqual([
      { id: 'route-sequence', material: false },
      { id: 'route:ph', material: true }
    ])
  })

  it('reports absolute growth from a zero-byte baseline', () => {
    const result = classify({ id: 'fonts', kind: 'bytes', baseline: [0], candidate: [82584] })
    expect(result.deltaPercent).toBeNull()
    expect(result.delta).toBe(82584)
    expect(result.material).toBe(true)
  })

  it('rejects unsupported metric kinds and zero timing baselines', () => {
    const result = runCore(`
      const attempts = [
        () => core.classifyMetric({ id: 'bad', kind: 'watts', baseline: [1], candidate: [2] }),
        () => core.classifyMetric({ id: 'load', kind: 'timing', baseline: [0], candidate: [1] })
      ];
      console.log(JSON.stringify(attempts.map(attempt => {
        try {
          attempt();
          return null;
        } catch (error) {
          return error.message;
        }
      })));
    `)

    expect(result).toEqual([
      'metric kind must be one of timing, bytes, cpu, or rss',
      'baseline median must be greater than zero'
    ])
  })
})
