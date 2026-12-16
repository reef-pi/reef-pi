#!/usr/bin/env node

import fs from 'node:fs/promises'
import path from 'node:path'
import { buildComparison, renderMarkdown } from './report-core.mjs'

const usage = 'Usage: node front-end/scripts/performance/generate-report.mjs --results <absolute-results-directory>'

function parseArguments (argv) {
  if (argv.includes('--help') || argv.includes('-h')) return { help: true }
  if (argv.length !== 2 || argv[0] !== '--results' || !path.isAbsolute(argv[1])) throw new Error(usage)
  return { results: path.resolve(argv[1]) }
}

async function readJson (file) {
  return JSON.parse(await fs.readFile(file, 'utf8'))
}

function samplerMetrics (contents) {
  const lines = contents.trim().split('\n')
  const header = lines.shift()?.split(',')
  const expected = ['timestamp_ms', 'pid', 'start_ticks', 'rss_kb', 'process_ticks', 'uptime_ticks', 'cpu_count']
  if (JSON.stringify(header) !== JSON.stringify(expected)) throw new Error('Sampler CSV header is invalid')
  const rows = lines.map(line => {
    const values = line.split(',').map(Number)
    if (values.length !== expected.length || values.some(value => !Number.isFinite(value))) throw new Error('Sampler CSV row is invalid')
    return Object.fromEntries(expected.map((name, index) => [name, values[index]]))
  })
  if (rows.length < 2) throw new Error('Sampler CSV requires at least two rows')
  const cpu = []
  for (let index = 1; index < rows.length; index += 1) {
    const processDelta = rows[index].process_ticks - rows[index - 1].process_ticks
    const uptimeDelta = rows[index].uptime_ticks - rows[index - 1].uptime_ticks
    if (processDelta < 0 || uptimeDelta <= 0 || rows[index].cpu_count < 1) throw new Error('Sampler CSV counters are invalid')
    cpu.push((processDelta / uptimeDelta / rows[index].cpu_count) * 100)
  }
  const rss = rows.map(row => row.rss_kb)
  return {
    rows: rows.length,
    cpuMean: cpu.reduce((sum, value) => sum + value, 0) / cpu.length,
    cpuPeak: Math.max(...cpu),
    rssMeanKb: rss.reduce((sum, value) => sum + value, 0) / rss.length,
    rssPeakKb: Math.max(...rss)
  }
}

async function atomicWrite (destination, contents) {
  const temporary = `${destination}.tmp.${process.pid}`
  await fs.writeFile(temporary, contents)
  await fs.rename(temporary, destination)
}

async function loadEvidence (results) {
  const environment = await readJson(path.join(results, 'environment.json'))
  const artifacts = {
    baseline: await readJson(path.join(results, 'artifacts', 'baseline.json')),
    candidate: await readJson(path.join(results, 'artifacts', 'candidate.json'))
  }
  const roundDirectory = path.join(results, 'rounds')
  const names = (await fs.readdir(roundDirectory)).filter(name => name.endsWith('.json')).sort()
  const rounds = []
  const files = ['environment.json', 'artifacts/baseline.json', 'artifacts/candidate.json']
  for (const name of names) {
    const roundPath = path.join(roundDirectory, name)
    const round = await readJson(roundPath)
    const samplerPath = path.resolve(roundDirectory, round.sampler.reference)
    const relativeSampler = path.relative(results, samplerPath).split(path.sep).join('/')
    const derived = samplerMetrics(await fs.readFile(samplerPath, 'utf8'))
    round.sampler = { ...round.sampler, ...derived, reference: relativeSampler }
    round.source = `rounds/${name}`
    round.metadata = {
      device: environment.clientModel,
      browser: environment.chromeVersion,
      daemonSha: environment.daemonSha,
      seedId: environment.seedId,
      artifactSha: artifacts[round.variant]?.sha,
      ...(round.metadata || {})
    }
    rounds.push(round)
    files.push(round.source, relativeSampler)
  }

  let dispositions = {}
  try {
    dispositions = await readJson(path.join(results, 'dispositions.json'))
    files.push('dispositions.json')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  return { environment, artifacts, rounds, dispositions, files }
}

try {
  const options = parseArguments(process.argv.slice(2))
  if (options.help) {
    console.log(usage)
  } else {
    const evidence = await loadEvidence(options.results)
    const comparison = buildComparison(evidence)
    const markdown = renderMarkdown(comparison)
    await atomicWrite(path.join(options.results, 'summary.json'), `${JSON.stringify(comparison, null, 2)}\n`)
    await atomicWrite(path.join(options.results, 'report.md'), markdown)
    console.log(`Wrote ${path.join(options.results, 'summary.json')} and report.md`)
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
