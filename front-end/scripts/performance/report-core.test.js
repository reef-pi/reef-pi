const { execFileSync } = require('child_process')
const path = require('path')

const corePath = path.join(__dirname, 'report-core.mjs')

function runCore (source, input) {
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import * as core from ${JSON.stringify(`file://${corePath}`)};
    const input = ${JSON.stringify(input)};
    const value = await (async () => { ${source} })();
    process.stdout.write(JSON.stringify(value));
  `], { encoding: 'utf8' })
  return JSON.parse(output)
}

function inventory (factor) {
  return {
    totals: {
      js: { files: 2, rawBytes: 1000 * factor, gzipBytes: 500 * factor },
      css: { files: 1, rawBytes: 200 * factor, gzipBytes: 100 * factor },
      fonts: { files: 1, rawBytes: 300 * factor, gzipBytes: 250 * factor },
      all: { files: 4, rawBytes: 1500 * factor, gzipBytes: 850 * factor }
    }
  }
}

function evidence () {
  const baselineSha = 'a'.repeat(40)
  const candidateSha = 'b'.repeat(40)
  const environment = {
    native: true,
    piModel: 'Raspberry Pi Zero 2 W',
    architecture: 'armv7l',
    clientModel: 'Linux workstation',
    clientOS: 'Linux',
    chromeVersion: '142.0',
    connection: 'LAN',
    daemonSha: candidateSha,
    seedId: 'full-smoke-v1'
  }
  const rounds = []
  for (let number = 1; number <= 5; number += 1) {
    for (const variant of ['baseline', 'candidate']) {
      const candidate = variant === 'candidate'
      rounds.push({
        schema: 'reef-pi.performance-round.v1',
        variant,
        round: number,
        startedAt: `2026-11-29T00:${String((number - 1) * 2 + (candidate ? 1 : 0)).padStart(2, '0')}:00.000Z`,
        valid: true,
        polling: { route: 'dashboard', seconds: 60 },
        errors: [],
        environment: {
          userAgent: 'Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/142.0 Safari/537.36',
          baseUrl: 'http://pi.local:8080',
          pageUrl: 'http://pi.local:8080/'
        },
        metadata: {
          device: environment.clientModel,
          browser: environment.chromeVersion,
          daemonSha: environment.daemonSha,
          seedId: environment.seedId,
          artifactSha: candidate ? candidateSha : baselineSha
        },
        coldLoad: { durationMs: candidate ? 500 + number : 300 + number, ready: true },
        routes: [
          { id: 'dashboard', durationMs: candidate ? 150 + number : 100 + number, ready: true },
          { id: 'equipment', durationMs: candidate ? 110 + number : 105 + number, ready: true }
        ],
        aggregate: { durationMs: candidate ? 400 + number : 380 + number, ready: true },
        sampler: {
          rows: 3,
          cpuMean: candidate ? 6 + number : 5 + number,
          cpuPeak: candidate ? 9 + number : 8 + number,
          rssMeanKb: candidate ? 11000 + number : 10000 + number,
          rssPeakKb: candidate ? 12000 + number : 11000 + number,
          reference: `../sampler/${variant}-${number}.csv`
        },
        source: `rounds/${variant}-${number}.json`
      })
    }
  }
  return {
    environment,
    artifacts: {
      baseline: { variant: 'baseline', ref: '6.0', sha: baselineSha, inventory: inventory(1) },
      candidate: { variant: 'candidate', ref: candidateSha, sha: candidateSha, inventory: inventory(1.2) }
    },
    rounds,
    dispositions: {},
    files: rounds.flatMap(round => [round.source, round.sampler.reference])
  }
}

describe('performance evidence validation', () => {
  it('accepts five alternating native rounds for each immutable artifact', () => {
    const result = runCore('return core.validateEvidence(input)', evidence())
    expect(result.valid).toBe(true)
    expect(result.validRounds).toHaveLength(10)
  })

  it.each([
    ['missing round', value => value.rounds.pop(), 'rounds 1 through 5'],
    ['duplicate round', value => value.rounds.push({ ...value.rounds[0] }), 'duplicate'],
    ['mutable candidate ref', value => { value.artifacts.candidate.ref = 'HEAD' }, 'immutable'],
    ['mismatched artifact SHA', value => { value.rounds[0].metadata.artifactSha = 'c'.repeat(40) }, 'artifact SHA'],
    ['mixed device', value => { value.rounds[0].metadata.device = 'desktop' }, 'device'],
    ['unsupported browser client', value => { value.rounds[0].environment.userAgent = 'Android Chrome/142.0' }, 'Linux or macOS'],
    ['mixed browser', value => { value.rounds[0].metadata.browser = '141.0' }, 'browser'],
    ['mixed daemon', value => { value.rounds[0].metadata.daemonSha = 'c'.repeat(40) }, 'daemon'],
    ['mixed seed', value => { value.rounds[0].metadata.seedId = 'other' }, 'seed'],
    ['mixed polling duration', value => { value.rounds[1].polling.seconds = 30 }, 'polling'],
    ['mixed polling route', value => { delete value.rounds[1].polling.route }, 'polling'],
    ['non-alternating timestamps', value => { value.rounds[1].startedAt = '2026-11-28T00:00:00.000Z' }, 'alternating'],
    ['invalid round', value => { value.rounds[0].valid = false; value.rounds[0].errors = ['request failed'] }, 'invalid'],
    ['missing sampler rows', value => { value.rounds[0].sampler.rows = 0 }, 'sampler'],
    ['different route sets', value => { value.rounds[1].routes.pop() }, 'route set'],
    ['local validation data', value => { value.environment.native = false }, 'native']
  ])('rejects %s', (_label, mutate, expected) => {
    const value = evidence()
    mutate(value)
    const result = runCore('return core.validateEvidence(input)', value)
    expect(result.valid).toBe(false)
    expect(result.errors.join(' ')).toContain(expected)
  })
})

describe('performance report generation', () => {
  it('builds sorted bundle, timing, route, CPU, and RSS comparisons', () => {
    const comparison = runCore('return core.buildComparison(input)', evidence())
    expect(comparison.metrics.map(metric => metric.id)).toEqual([...comparison.metrics.map(metric => metric.id)].sort())
    expect(comparison.metrics.map(metric => metric.id)).toEqual(expect.arrayContaining([
      'bundle:js:raw',
      'bundle:css:gzip',
      'bundle:fonts:raw',
      'cold-load',
      'route:dashboard',
      'route:equipment',
      'route-sequence',
      'polling:cpu-mean',
      'polling:cpu-peak',
      'polling:rss-mean',
      'polling:rss-peak'
    ]))
    expect(comparison.metrics.find(metric => metric.id === 'cold-load').material).toBe(true)
    expect(comparison.generatedAt).toBeUndefined()
  })

  it('requires dispositions for material rows and renders deterministic evidence links', () => {
    const value = evidence()
    let missing = runCore(`
      const comparison = core.buildComparison(input);
      try { core.renderMarkdown(comparison); return null }
      catch (error) { return error.message }
    `, value)
    expect(missing).toContain('disposition')

    const preliminary = runCore('return core.buildComparison(input)', value)
    for (const metric of preliminary.metrics.filter(metric => metric.material)) {
      value.dispositions[metric.id] = { status: 'fixed', reason: 'Rerun evidence is linked', evidence: 'summary.json' }
    }
    const report = runCore(`
      const comparison = core.buildComparison(input);
      return { markdown: core.renderMarkdown(comparison), comparison };
    `, value)
    expect(report.markdown).toContain('| Raspberry Pi | Raspberry Pi Zero 2 W |')
    expect(report.markdown).toContain(`| Baseline | 6.0 | ${'a'.repeat(40)} |`)
    expect(report.markdown).toContain('| Metric | Kind | Baseline median | Baseline p95 | Baseline MAD | Candidate median | Candidate p95 | Candidate MAD | Delta | Delta % | Material | Disposition |')
    expect(report.markdown).toContain('[rounds/baseline-1.json](rounds/baseline-1.json)')
    expect(report.markdown).toContain('[../sampler/baseline-1.csv](../sampler/baseline-1.csv)')
    expect(report.markdown).toContain('Invalid rounds')
    expect(report.markdown).toContain('None.')
  })
})
