#!/usr/bin/env node

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  prepareVariantArtifact,
  requireImmutableCandidateRef,
  resolveImmutableRef,
  validateWorkRoot
} from './artifact-core.mjs'

const HELP = `Usage:
  node front-end/scripts/performance/prepare-artifacts.mjs \\
    --candidate <sha> --work-root <absolute-path> [options]

Options:
  --candidate <sha>             Full 40-character candidate commit SHA
  --work-root <absolute-path>   Artifact and temporary worktree directory
  --baseline <ref>              Baseline Git ref (default: 6.0)
  --resume                      Reuse artifacts whose manifest SHA matches
  --repo-root <absolute-path>   Repository checkout (default: current directory)
  --help                        Show this help
`

function parseArguments (argv) {
  const options = { baseline: '6.0', resume: false, repoRoot: process.cwd() }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--help') return { help: true }
    if (argument === '--resume') {
      options.resume = true
      continue
    }
    const key = {
      '--candidate': 'candidate',
      '--work-root': 'workRoot',
      '--baseline': 'baseline',
      '--repo-root': 'repoRoot'
    }[argument]
    if (!key || index + 1 >= argv.length) throw new Error(`Unknown or incomplete argument: ${argument}`)
    options[key] = argv[index + 1]
    index += 1
  }
  return options
}

function prepare (options) {
  if (!options.candidate || !options.workRoot) throw new Error('--candidate and --work-root are required')
  const repoRoot = fs.realpathSync(path.resolve(options.repoRoot))
  const workRoot = validateWorkRoot({
    repoRoot,
    workRoot: options.workRoot,
    homeDirectory: os.homedir()
  })
  fs.mkdirSync(workRoot, { recursive: true })

  const candidateRef = requireImmutableCandidateRef(options.candidate)
  const candidateSha = resolveImmutableRef(repoRoot, candidateRef)
  if (candidateSha.toLowerCase() !== candidateRef.toLowerCase()) {
    throw new Error('candidate SHA did not resolve to the requested commit')
  }
  const baselineSha = resolveImmutableRef(repoRoot, options.baseline)
  const toolVersions = { node: process.version }

  try {
    prepareVariantArtifact({
      repoRoot,
      workRoot,
      variant: 'baseline',
      ref: options.baseline,
      sha: baselineSha,
      resume: options.resume,
      toolVersions
    })
  } catch (error) {
    if (options.baseline === '6.0') {
      throw new Error(`Baseline 6.0 build failed. Use a Node runtime supported by both refs and record it; do not alter the baseline source. ${error.message}`)
    }
    throw error
  }

  prepareVariantArtifact({
    repoRoot,
    workRoot,
    variant: 'candidate',
    ref: candidateRef,
    sha: candidateSha,
    resume: options.resume,
    toolVersions
  })

  process.stdout.write(`Prepared baseline and candidate artifacts in ${workRoot}\n`)
}

try {
  const options = parseArguments(process.argv.slice(2))
  if (options.help) {
    process.stdout.write(HELP)
  } else {
    prepare(options)
  }
} catch (error) {
  process.stderr.write(`${error.message}\n`)
  process.exitCode = 1
}
