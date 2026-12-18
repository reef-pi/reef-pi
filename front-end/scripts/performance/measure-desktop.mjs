#!/usr/bin/env node

import fs from 'node:fs/promises'
import path from 'node:path'
import { execFile as execFileCallback, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { createRequire } from 'node:module'
import { chromium } from 'playwright'
import {
  PERFORMANCE_ROUTES,
  measureRound,
  writeRoundAtomic
} from './desktop-runner-core.mjs'

const require = createRequire(import.meta.url)
const { seedFullSmokeConfiguration } = require('../../e2e/fixtures/apiSeed.js')
const execFile = promisify(execFileCallback)

const usage = `Usage: node front-end/scripts/performance/measure-desktop.mjs \\
  [--cdp-url <http://127.0.0.1:9222>] \\
  --base-url <http://pi:8080> \\
  --variant <baseline|candidate> \\
  --round <1-5> \\
  --output <round.json> \\
  --target <ssh-alias> \\
  --target-workspace <absolute-path> [--polling-seconds <seconds>]

Use a disposable Pi origin. Record direct LAN and SSH-forwarded runs separately.`

function parseArguments (argv) {
  const options = { pollingSeconds: 30 }
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (flag === '--help' || flag === '-h') return { help: true }
    const value = argv[index + 1]
    if (!value || value.startsWith('--')) throw new Error(`Missing value for ${flag}`)
    index += 1
    switch (flag) {
      case '--cdp-url': options.cdpUrl = value; break
      case '--base-url': options.baseUrl = value; break
      case '--variant': options.variant = value; break
      case '--round': options.round = Number(value); break
      case '--output': options.output = value; break
      case '--target': options.target = value; break
      case '--target-workspace': options.targetWorkspace = value; break
      case '--polling-seconds': options.pollingSeconds = Number(value); break
      default: throw new Error(`Unknown argument: ${flag}`)
    }
  }

  for (const key of ['baseUrl', 'variant', 'round', 'output', 'target', 'targetWorkspace']) {
    if (options[key] === undefined) throw new Error(`Missing required argument: ${key}`)
  }
  if (!['baseline', 'candidate'].includes(options.variant)) throw new Error('Variant must be baseline or candidate')
  if (!Number.isInteger(options.round) || options.round < 1 || options.round > 5) throw new Error('Round must be 1 through 5')
  if (!Number.isInteger(options.pollingSeconds) || options.pollingSeconds < 1) throw new Error('Polling seconds must be a positive integer')
  if (!/^\/[\w./-]+$/.test(options.targetWorkspace) || options.targetWorkspace.includes('..')) {
    throw new Error('Target workspace must be a simple absolute path without parent traversal')
  }
  if (!/^[\w.@:-]+$/.test(options.target)) throw new Error('SSH target contains unsupported characters')
  const controlUrls = [options.baseUrl, options.cdpUrl].filter(Boolean).map(value => new URL(value))
  if (controlUrls.some(url => !['http:', 'https:'].includes(url.protocol))) {
    throw new Error('CDP and Pi URLs must use HTTP or HTTPS')
  }
  return options
}

const sshOptions = process.env.REEF_PI_SSH_SOCKET ? ['-S', process.env.REEF_PI_SSH_SOCKET] : []

async function ssh (target, args) {
  const { stdout } = await execFile('ssh', [...sshOptions, '--', target, ...args], { encoding: 'utf8' })
  return stdout.trim()
}

function waitForProcess (child) {
  return new Promise((resolve, reject) => {
    let stderr = ''
    child.stderr.on('data', chunk => { stderr += chunk })
    child.once('error', reject)
    child.once('exit', code => {
      if (code === 0) resolve()
      else reject(new Error(`Remote sampler exited ${code}: ${stderr.trim()}`))
    })
  })
}

function statStartTicks (statLine) {
  const close = statLine.lastIndexOf(') ')
  if (close < 0) throw new Error('Unable to parse remote process stat')
  const fields = statLine.slice(close + 2).trim().split(/\s+/)
  if (fields.length < 20 || !/^\d+$/.test(fields[19])) throw new Error('Remote process stat lacks start ticks')
  return Number(fields[19])
}

async function writeSamplerAtomic (destination, content) {
  await fs.mkdir(path.dirname(destination), { recursive: true })
  try {
    await fs.writeFile(destination, content, { flag: 'wx' })
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error(`Sampler output already exists: ${destination}`)
    throw error
  }
}

function createRemoteSampler ({ target, workspace, variant, round, localOutput, daemon }) {
  const remoteOutput = `${workspace}/results/sampler/${variant}-${round}.csv`
  const script = `${workspace}/scripts/performance/sample-process.sh`
  return {
    async start (seconds) {
      const pid = Number(await ssh(target, ['cat', `${workspace}/run/reef-pi.pid`]))
      if (!Number.isInteger(pid) || pid < 1) throw new Error('Remote daemon PID is invalid')
      const startTicks = statStartTicks(await ssh(target, ['cat', `/proc/${pid}/stat`]))
      daemon.startPid = pid
      const child = spawn('ssh', [...sshOptions, '--', target, 'sh', script, '--pid', String(pid), '--duration', String(seconds), '--interval', '1', '--output', remoteOutput], {
        stdio: ['ignore', 'ignore', 'pipe']
      })
      return { completion: waitForProcess(child).then(() => null, error => error), pid, startTicks }
    },
    async finish (token) {
      const failure = await token.completion
      if (failure) throw failure
      const csv = `${await ssh(target, ['cat', remoteOutput])}\n`
      const lines = csv.trim().split('\n')
      if (lines.length < 2) throw new Error('Remote sampler returned no data rows')
      const endPid = Number(await ssh(target, ['cat', `${workspace}/run/reef-pi.pid`]))
      const endStartTicks = statStartTicks(await ssh(target, ['cat', `/proc/${endPid}/stat`]))
      daemon.endPid = endPid
      const samplerDirectory = path.resolve(path.dirname(localOutput), '..', 'sampler')
      const samplerPath = path.join(samplerDirectory, `${variant}-${round}.csv`)
      await writeSamplerAtomic(samplerPath, csv)
      return {
        reference: path.relative(path.dirname(localOutput), samplerPath),
        rows: lines.length - 1,
        startPid: token.pid,
        endPid,
        startTicks: token.startTicks,
        endStartTicks
      }
    }
  }
}

function optionalRequest (url) {
  return ['/api/alerts?since=0', '/api/telemetry/'].some(pattern => url.includes(pattern))
}

function collectEntryEvidence (entries) {
  return entries.map(entry => ({
    name: entry.name,
    initiatorType: entry.initiatorType,
    durationMs: entry.duration,
    transferSize: entry.transferSize,
    encodedBodySize: entry.encodedBodySize,
    decodedBodySize: entry.decodedBodySize
  }))
}

async function createBrowserAdapter (browser, page, baseUrl) {
  const session = await page.context().newCDPSession(page)
  await session.send('Network.enable')

  await page.addInitScript(() => {
    globalThis.__reefPiLongTasks = []
    if (globalThis.PerformanceObserver?.supportedEntryTypes.includes('longtask')) {
      new globalThis.PerformanceObserver(list => {
        for (const entry of list.getEntries()) globalThis.__reefPiLongTasks.push({ durationMs: entry.duration, startTimeMs: entry.startTime })
      }).observe({ type: 'longtask', buffered: true })
    }
  })

  function observeFailures () {
    const failedRequests = []
    const onRequestFailed = request => failedRequests.push({
      url: request.url(),
      method: request.method(),
      error: request.failure()?.errorText || 'request failed',
      required: !optionalRequest(request.url())
    })
    const onResponse = response => {
      if (response.status() >= 400) {
        failedRequests.push({
          url: response.url(),
          method: response.request().method(),
          status: response.status(),
          required: !optionalRequest(response.url())
        })
      }
    }
    page.on('requestfailed', onRequestFailed)
    page.on('response', onResponse)
    return {
      failedRequests,
      stop () {
        page.off('requestfailed', onRequestFailed)
        page.off('response', onResponse)
      }
    }
  }

  async function navigate (route, { phase }) {
    const { failedRequests, stop } = observeFailures()

    try {
      const documentStart = await page.evaluate(() => {
        performance.clearResourceTimings()
        globalThis.__reefPiLongTasks = []
        return performance.timeOrigin
      })
      const started = performance.now()
      if (phase === 'cold') {
        await page.goto(new URL(route.route, baseUrl).href, { waitUntil: 'domcontentloaded' })
      } else {
        const tab = route.route.slice(1) || 'dashboard'
        await page.locator(`#tab-${tab}:visible, [data-testid="smoke-tab-${tab}"]:visible`).first().click()
      }
      if (route.tab && route.tab !== '#config-nomatch') await page.locator(route.tab).click()
      let ready = true
      for (const text of route.readiness) {
        try {
          await page.getByText(text, { exact: false }).first().waitFor({ state: 'visible', timeout: 15000 })
        } catch (_) {
          ready = false
        }
      }
      const durationMs = performance.now() - started
      // Let this document finish its outstanding requests before the next navigation.
      await page.waitForLoadState('networkidle')
      const pageEvidence = await page.evaluate(() => ({
        documentStart: performance.timeOrigin,
        resources: performance.getEntriesByType('resource').map(entry => entry.toJSON()),
        longTasks: globalThis.__reefPiLongTasks || []
      }))
      return {
        phase,
        durationMs,
        ready: ready && (phase === 'cold' || pageEvidence.documentStart === documentStart),
        documentReloaded: pageEvidence.documentStart !== documentStart,
        resources: collectEntryEvidence(pageEvidence.resources),
        failedRequests,
        longTasks: pageEvidence.longTasks
      }
    } finally {
      stop()
    }
  }

  return {
    environment: async () => ({ userAgent: await page.evaluate(() => navigator.userAgent), pageUrl: page.url() }),
    setCacheDisabled: value => session.send('Network.setCacheDisabled', { cacheDisabled: value }),
    navigate,
    async measureSequence (routes) {
      const measurements = []
      for (const route of routes) measurements.push(await navigate(route, { phase: 'aggregate' }))
      return {
        durationMs: measurements.reduce((sum, item) => sum + item.durationMs, 0),
        ready: measurements.every(measurement => measurement.ready),
        resources: measurements.flatMap(measurement => measurement.resources),
        failedRequests: measurements.flatMap(measurement => measurement.failedRequests),
        longTasks: measurements.flatMap(measurement => measurement.longTasks)
      }
    },
    async poll (seconds) {
      const { failedRequests, stop } = observeFailures()
      try {
        await page.evaluate(() => {
          performance.clearResourceTimings()
          globalThis.__reefPiLongTasks = []
        })
        await page.waitForTimeout(seconds * 1000)
        const { resources, longTasks } = await page.evaluate(() => ({
          resources: performance.getEntriesByType('resource').map(entry => entry.toJSON()),
          longTasks: globalThis.__reefPiLongTasks
        }))
        return { resources: collectEntryEvidence(resources), failedRequests, longTasks }
      } finally {
        stop()
      }
    },
    isConnected: () => browser.isConnected()
  }
}

async function ensureAuthenticatedAndSeeded (request) {
  const deadline = Date.now() + 30000
  while (true) {
    try {
      const probe = await request.get('/', { timeout: 2000 })
      if (probe.ok()) break
    } catch (error) {
      if (Date.now() >= deadline) throw error
    }
    if (Date.now() >= deadline) throw new Error('Benchmark HTTP server did not become ready')
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  const response = await request.post('/auth/signin', { data: { user: 'reef-pi', password: 'reef-pi' } })
  if (!response.ok()) throw new Error(`Benchmark sign-in failed: ${response.status()}`)
  await seedFullSmokeConfiguration(request, { fileDrivers: true })
}

async function assertOutputAvailable (output, variant, round) {
  const destinations = [
    path.resolve(output),
    path.resolve(path.dirname(output), '..', 'sampler', `${variant}-${round}.csv`)
  ]
  for (const destination of destinations) {
    try {
      await fs.access(destination)
      throw new Error(`Output already exists: ${destination}`)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
}

let options
try {
  options = parseArguments(process.argv.slice(2))
  if (options.help) {
    console.log(usage)
    process.exit(0)
  }

  await assertOutputAvailable(options.output, options.variant, options.round)
  const targetScript = `${options.targetWorkspace}/scripts/performance/target-control.sh`
  const targetBinary = `${options.targetWorkspace}/reef-pi`
  const targetDatabase = `${options.targetWorkspace}/data/benchmark.db`
  await ssh(options.target, ['sh', targetScript, 'activate', '--workspace', options.targetWorkspace, '--variant', options.variant, '--binary', targetBinary, '--database', targetDatabase])

  const browser = options.cdpUrl ? await chromium.connectOverCDP(options.cdpUrl) : await chromium.launch()
  try {
    const context = await browser.newContext({ baseURL: options.baseUrl })
    const page = await context.newPage()
    await ensureAuthenticatedAndSeeded(context.request)
    const daemon = { startPid: null, endPid: null }
    const adapter = await createBrowserAdapter(browser, page, options.baseUrl)
    const remoteSampler = createRemoteSampler({
      target: options.target,
      workspace: options.targetWorkspace,
      variant: options.variant,
      round: options.round,
      localOutput: options.output,
      daemon
    })
    const measured = await measureRound({
      browser: adapter,
      baseUrl: options.baseUrl,
      variant: options.variant,
      round: options.round,
      routes: PERFORMANCE_ROUTES,
      pollingSeconds: options.pollingSeconds,
      remoteSampler,
      daemon
    })
    await writeRoundAtomic(options.output, measured)
    console.log(`Wrote ${measured.valid ? 'valid' : 'invalid'} ${options.variant} round ${options.round} to ${options.output}`)
    if (!measured.valid) process.exitCode = 1
  } finally {
    await browser.close()
  }
} catch (error) {
  console.error(error.message)
  console.error(usage)
  process.exitCode = 1
}
