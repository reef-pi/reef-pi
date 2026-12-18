import { validateEnvironment } from './desktop-runner-core.mjs'
import { classifyMetric } from './performance-core.mjs'

const VARIANTS = ['baseline', 'candidate']
const SHA_PATTERN = /^[0-9a-f]{40}$/i

function sameValues (left, right) {
  return JSON.stringify(left) === JSON.stringify(right)
}

export function validateEvidence (evidence) {
  const errors = []
  const rounds = Array.isArray(evidence?.rounds) ? evidence.rounds : []
  const invalidRounds = rounds.filter(round => round?.valid !== true)
  const validRounds = rounds.filter(round => round?.valid === true)

  if (evidence?.environment?.native !== true) errors.push('native physical-device evidence is required')

  for (const variant of VARIANTS) {
    const artifact = evidence?.artifacts?.[variant]
    if (!artifact || artifact.variant !== variant || !SHA_PATTERN.test(artifact.sha || '')) {
      errors.push(`${variant} artifact must have an immutable SHA`)
      continue
    }
    if (variant === 'candidate' && artifact.ref !== artifact.sha) {
      errors.push('candidate artifact ref must be an immutable full SHA')
    }
  }

  const seen = new Set()
  for (const round of rounds) {
    const key = `${round?.variant}:${round?.round}`
    if (seen.has(key)) errors.push(`duplicate round: ${key}`)
    seen.add(key)
  }
  for (const variant of VARIANTS) {
    const numbers = rounds.filter(round => round?.variant === variant).map(round => round.round).sort((a, b) => a - b)
    if (!sameValues(numbers, [1, 2, 3, 4, 5])) errors.push(`${variant} must contain exactly rounds 1 through 5`)
  }

  const expectedOrder = []
  for (let number = 1; number <= 5; number += 1) expectedOrder.push(`baseline:${number}`, `candidate:${number}`)
  const chronological = [...rounds].sort((left, right) => Date.parse(left.startedAt) - Date.parse(right.startedAt))
  const actualOrder = chronological.map(round => `${round.variant}:${round.round}`)
  if (!sameValues(actualOrder, expectedOrder) || chronological.some(round => !Number.isFinite(Date.parse(round.startedAt)))) {
    errors.push('round timestamps must preserve alternating baseline/candidate order')
  }

  if (invalidRounds.length > 0) errors.push(`${invalidRounds.length} invalid round(s) remain in evidence`)

  const polling = rounds[0]?.polling
  const expectedRoutes = rounds[0]?.routes?.map(route => route.id).sort() || []
  for (const round of rounds) {
    try {
      const client = validateEnvironment(round.environment || {})
      if (client.userAgent !== rounds[0]?.environment?.userAgent || client.origin !== rounds[0]?.environment?.baseUrl) {
        errors.push(`mixed browser or Pi origin in ${round.variant}:${round.round}`)
      }
      if (!evidence.environment.clientModel || !evidence.environment.clientOS ||
          client.userAgent.match(/Chrome\/([\d.]+)/)?.[1] !== evidence.environment.chromeVersion) {
        errors.push('browser host or version metadata is inconsistent')
      }
    } catch (error) {
      errors.push(error.message)
    }
    const artifact = evidence?.artifacts?.[round.variant]
    if (round?.metadata?.artifactSha !== artifact?.sha) errors.push(`artifact SHA mismatch for ${round?.variant}:${round?.round}`)
    if (round?.metadata?.device !== evidence?.environment?.clientModel) errors.push(`mixed device metadata in ${round?.variant}:${round?.round}`)
    if (round?.metadata?.browser !== evidence?.environment?.chromeVersion) errors.push(`mixed browser metadata in ${round?.variant}:${round?.round}`)
    if (round?.metadata?.daemonSha !== evidence?.environment?.daemonSha) errors.push(`mixed daemon metadata in ${round?.variant}:${round?.round}`)
    if (round?.metadata?.seedId !== evidence?.environment?.seedId) errors.push(`mixed seed metadata in ${round?.variant}:${round?.round}`)
    if (!round?.sampler || !Number.isInteger(round.sampler.rows) || round.sampler.rows < 1) errors.push(`missing sampler rows in ${round?.variant}:${round?.round}`)
    if (round?.polling?.route !== polling?.route || round?.polling?.seconds !== polling?.seconds) {
      errors.push(`mixed polling route or duration in ${round?.variant}:${round?.round}`)
    }
    const routes = round?.routes?.map(route => route.id).sort() || []
    if (!sameValues(routes, expectedRoutes)) errors.push(`route set mismatch in ${round?.variant}:${round?.round}`)
  }

  return { valid: errors.length === 0, errors, validRounds, invalidRounds }
}

function classify (id, kind, baseline, candidate) {
  return classifyMetric({ id, kind, baseline, candidate })
}

function roundValues (rounds, getter) {
  return rounds.map(getter)
}

export function buildComparison (evidence) {
  const validation = validateEvidence(evidence)
  if (!validation.valid) throw new Error(`Evidence is incomplete:\n${validation.errors.join('\n')}`)
  const baseline = validation.validRounds.filter(round => round.variant === 'baseline').sort((a, b) => a.round - b.round)
  const candidate = validation.validRounds.filter(round => round.variant === 'candidate').sort((a, b) => a.round - b.round)
  const metrics = []

  for (const category of ['css', 'fonts', 'js']) {
    for (const size of ['gzipBytes', 'rawBytes']) {
      const suffix = size === 'gzipBytes' ? 'gzip' : 'raw'
      metrics.push(classify(
        `bundle:${category}:${suffix}`,
        'bytes',
        [evidence.artifacts.baseline.inventory.totals[category][size]],
        [evidence.artifacts.candidate.inventory.totals[category][size]]
      ))
    }
  }

  metrics.push(classify('cold-load', 'timing', roundValues(baseline, round => round.coldLoad.durationMs), roundValues(candidate, round => round.coldLoad.durationMs)))
  const routeIds = baseline[0].routes.map(route => route.id).sort()
  for (const routeId of routeIds) {
    const value = round => round.routes.find(route => route.id === routeId).durationMs
    metrics.push(classify(`route:${routeId}`, 'timing', roundValues(baseline, value), roundValues(candidate, value)))
  }
  metrics.push(classify('route-sequence', 'timing', roundValues(baseline, round => round.aggregate.durationMs), roundValues(candidate, round => round.aggregate.durationMs)))
  metrics.push(classify('polling:cpu-mean', 'cpu', roundValues(baseline, round => round.sampler.cpuMean), roundValues(candidate, round => round.sampler.cpuMean)))
  metrics.push(classify('polling:cpu-peak', 'cpu', roundValues(baseline, round => round.sampler.cpuPeak), roundValues(candidate, round => round.sampler.cpuPeak)))
  metrics.push(classify('polling:rss-mean', 'rss', roundValues(baseline, round => round.sampler.rssMeanKb), roundValues(candidate, round => round.sampler.rssMeanKb)))
  metrics.push(classify('polling:rss-peak', 'rss', roundValues(baseline, round => round.sampler.rssPeakKb), roundValues(candidate, round => round.sampler.rssPeakKb)))

  return {
    schema: 'reef-pi.performance-comparison.v1',
    environment: evidence.environment,
    artifacts: evidence.artifacts,
    metrics: metrics.sort((left, right) => left.id.localeCompare(right.id)),
    invalidRounds: validation.invalidRounds,
    dispositions: evidence.dispositions || {},
    files: [...new Set(evidence.files || [])].sort()
  }
}

function fixed (value) {
  return Number(value).toFixed(2)
}

function dispositionText (metric, dispositions) {
  if (!metric.material) return 'not required'
  const disposition = dispositions[metric.id]
  if (!disposition || !['fixed', 'accepted', 'split'].includes(disposition.status) || !disposition.reason || !disposition.evidence) {
    throw new Error(`Material metric ${metric.id} requires a disposition with status, reason, and evidence`)
  }
  return `${disposition.status}: ${disposition.reason} (${disposition.evidence})`
}

export function renderMarkdown (comparison) {
  const lines = [
    '# Raspberry Pi frontend performance',
    '',
    '## Environment',
    '',
    '| Property | Value |',
    '| --- | --- |',
    `| Raspberry Pi | ${comparison.environment.piModel} |`,
    `| Architecture | ${comparison.environment.architecture} |`,
    `| Browser host | ${comparison.environment.clientModel} |`,
    `| Client OS | ${comparison.environment.clientOS} |`,
    `| Chrome | ${comparison.environment.chromeVersion} |`,
    `| Connection | ${comparison.environment.connection} |`,
    '',
    '## Artifacts',
    '',
    '| Variant | Ref | SHA |',
    '| --- | --- | --- |',
    `| Baseline | ${comparison.artifacts.baseline.ref} | ${comparison.artifacts.baseline.sha} |`,
    `| Candidate | ${comparison.artifacts.candidate.ref} | ${comparison.artifacts.candidate.sha} |`,
    '',
    '## Comparison',
    '',
    '| Metric | Kind | Baseline median | Baseline p95 | Baseline MAD | Candidate median | Candidate p95 | Candidate MAD | Delta | Delta % | Material | Disposition |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |'
  ]

  for (const metric of comparison.metrics) {
    lines.push(`| ${metric.id} | ${metric.kind} | ${fixed(metric.baseline.median)} | ${fixed(metric.baseline.p95)} | ${fixed(metric.baseline.mad)} | ${fixed(metric.candidate.median)} | ${fixed(metric.candidate.p95)} | ${fixed(metric.candidate.mad)} | ${fixed(metric.delta)} | ${metric.deltaPercent === null ? 'n/a' : fixed(metric.deltaPercent) + '%'} | ${metric.material ? 'yes' : 'no'} | ${dispositionText(metric, comparison.dispositions)} |`)
  }

  lines.push('', '## Raw evidence', '')
  for (const file of comparison.files) lines.push(`- [${file}](${file})`)
  lines.push('', '## Invalid rounds', '')
  if (comparison.invalidRounds.length === 0) lines.push('None.')
  else for (const round of comparison.invalidRounds) lines.push(`- ${round.variant} ${round.round}: ${(round.errors || []).join('; ')}`)
  lines.push('')
  return lines.join('\n')
}
