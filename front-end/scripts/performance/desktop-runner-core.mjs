import fs from 'node:fs/promises'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { SEEDED_LANDING_SCREENS } = require('../../e2e/fixtures/seededScreenCatalog.js')

const PERFORMANCE_SCREEN_IDS = [
  'dashboard',
  'equipment',
  'temperature',
  'ato',
  'lighting',
  'ph',
  'doser',
  'timers',
  'macro',
  'configuration-settings'
]

export const PERFORMANCE_ROUTES = Object.freeze(PERFORMANCE_SCREEN_IDS.map(id => {
  const screen = SEEDED_LANDING_SCREENS.find(candidate => candidate.id === id)
  if (!screen || !Array.isArray(screen.expectedText) || screen.expectedText.length === 0) {
    throw new Error(`Performance route lacks a readiness anchor: ${id}`)
  }
  return Object.freeze({
    id: screen.id,
    route: screen.route,
    tab: screen.tab || null,
    readiness: Object.freeze([...screen.expectedText])
  })
}))

function requiredUrl (value, label) {
  try {
    return new URL(value)
  } catch (_) {
    throw new Error(`${label} must be a valid absolute URL`)
  }
}

export function validateEnvironment ({ userAgent, baseUrl, pageUrl }) {
  if (typeof userAgent !== 'string' || !/(?:Linux|Macintosh)/i.test(userAgent) || /(?:Android|Mobile)/i.test(userAgent) || !/Chrome\/[\d.]+/i.test(userAgent)) {
    throw new Error('Chromium on Linux or macOS is required')
  }

  const base = requiredUrl(baseUrl, 'Base URL')
  const page = requiredUrl(pageUrl, 'Page URL')
  if (!['http:', 'https:'].includes(base.protocol) || !['http:', 'https:'].includes(page.protocol)) {
    throw new Error('Base URL and page URL must use HTTP or HTTPS')
  }
  if (base.origin !== page.origin) {
    throw new Error(`Browser page origin ${page.origin} does not match Pi origin ${base.origin}`)
  }

  return {
    userAgent,
    baseUrl: base.origin,
    pageUrl: page.href,
    origin: base.origin,
    clientPlatform: /Macintosh/i.test(userAgent) ? 'macOS' : 'Linux'
  }
}

export function validateRound (round) {
  const errors = []
  if (!round || round.schema !== 'reef-pi.performance-round.v1') errors.push('round schema is invalid')
  if (!['baseline', 'candidate'].includes(round?.variant)) errors.push('round variant is invalid')
  if (!Number.isInteger(round?.round) || round.round < 1 || round.round > 5) errors.push('round number must be 1 through 5')

  try {
    validateEnvironment(round?.environment || {})
  } catch (error) {
    errors.push(error.message)
  }

  if (!round?.coldLoad?.ready) errors.push('cold-load readiness anchor was not observed')
  if (!Array.isArray(round?.routes) || round.routes.length === 0) {
    errors.push('route measurements are missing')
  } else {
    for (const route of round.routes) {
      if (!route?.ready) errors.push(`route readiness anchor missing: ${route?.id || 'unknown'}`)
    }
  }
  if (!round?.aggregate?.ready) errors.push('aggregate route readiness failed')

  const requiredFailures = Array.isArray(round?.failedRequests)
    ? round.failedRequests.filter(request => request?.required !== false)
    : []
  if (requiredFailures.length > 0) errors.push(`${requiredFailures.length} required request failure(s) recorded`)
  if (round?.disconnected) errors.push('browser disconnected during the round')

  if (!round?.daemon || round.daemon.startPid !== round.daemon.endPid) {
    errors.push('daemon PID changed during the round')
  }

  if (!round?.sampler || !Number.isInteger(round.sampler.rows) || round.sampler.rows < 1) {
    errors.push('sampler rows are absent')
  } else if (round.sampler.startPid !== round.sampler.endPid || round.sampler.startTicks !== round.sampler.endStartTicks) {
    errors.push('sampler identity changed during collection')
  }

  return { valid: errors.length === 0, errors }
}

function appendEvidence (target, measurement) {
  target.resources.push(...(measurement?.resources || []))
  target.failedRequests.push(...(measurement?.failedRequests || []))
  target.longTasks.push(...(measurement?.longTasks || []))
}

export async function measureRound ({
  browser,
  baseUrl,
  variant,
  round,
  routes = PERFORMANCE_ROUTES,
  pollingSeconds,
  remoteSampler,
  daemon,
  now = () => new Date().toISOString()
}) {
  if (!['baseline', 'candidate'].includes(variant)) throw new Error('Variant must be baseline or candidate')
  if (!Number.isInteger(round) || round < 1 || round > 5) throw new Error('Round must be 1 through 5')
  if (!Number.isInteger(pollingSeconds) || pollingSeconds < 1) throw new Error('Polling seconds must be a positive integer')
  if (!Array.isArray(routes) || routes.length === 0) throw new Error('At least one route is required')
  for (const route of routes) {
    if (!Array.isArray(route.readiness) || route.readiness.length === 0) {
      throw new Error(`Performance route lacks a readiness anchor: ${route.id || 'unknown'}`)
    }
  }

  const evidence = { resources: [], failedRequests: [], longTasks: [] }
  const startedAt = now()

  await browser.setCacheDisabled(true)
  let coldLoad
  try {
    coldLoad = await browser.navigate(routes[0], { phase: 'cold' })
  } finally {
    await browser.setCacheDisabled(false)
  }
  const environment = validateEnvironment({ ...(await browser.environment()), baseUrl })
  appendEvidence(evidence, coldLoad)

  for (const route of routes) await browser.navigate(route, { phase: 'warmup' })

  const routeMeasurements = []
  for (const route of routes) {
    const measurement = await browser.navigate(route, { phase: 'route' })
    routeMeasurements.push({ id: route.id, ...measurement })
    appendEvidence(evidence, measurement)
  }

  const aggregate = await browser.measureSequence(routes)
  appendEvidence(evidence, aggregate)

  const dashboard = await browser.navigate(routes[0], { phase: 'polling' })
  if (!dashboard.ready) throw new Error('Dashboard is not ready for polling')
  appendEvidence(evidence, dashboard)
  const samplerToken = await remoteSampler.start(pollingSeconds)
  const polling = await browser.poll(pollingSeconds)
  const sampler = await remoteSampler.finish(samplerToken)
  appendEvidence(evidence, polling)

  const measured = {
    schema: 'reef-pi.performance-round.v1',
    variant,
    round,
    startedAt,
    completedAt: now(),
    environment,
    coldLoad,
    routes: routeMeasurements,
    aggregate,
    resources: evidence.resources,
    failedRequests: evidence.failedRequests,
    longTasks: evidence.longTasks,
    polling: { route: routes[0].id, seconds: pollingSeconds, ...polling },
    sampler,
    daemon,
    disconnected: !browser.isConnected()
  }
  const validation = validateRound(measured)
  return { ...measured, ...validation }
}

export async function writeRoundAtomic (output, round) {
  const destination = path.resolve(output)
  await fs.mkdir(path.dirname(destination), { recursive: true })
  const temporary = `${destination}.tmp.${process.pid}`
  const body = `${JSON.stringify(round, null, 2)}\n`

  try {
    await fs.writeFile(temporary, body, { flag: 'wx' })
    try {
      await fs.link(temporary, destination)
    } catch (error) {
      if (error.code === 'EEXIST') throw new Error(`Round output already exists: ${destination}`)
      throw error
    }
  } finally {
    await fs.rm(temporary, { force: true })
  }
}
