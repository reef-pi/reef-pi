import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { execFileSync } from 'node:child_process'

const EXTENSION_CATEGORIES = new Map([
  ['.js', 'js'],
  ['.css', 'css'],
  ['.woff', 'fonts'],
  ['.woff2', 'fonts'],
  ['.ttf', 'fonts'],
  ['.otf', 'fonts'],
  ['.eot', 'fonts']
])

function listFiles (directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const entryPath = path.join(directory, entry.name)
    return entry.isDirectory() ? listFiles(entryPath) : [entryPath]
  })
}

function emptyTotal () {
  return { files: 0, rawBytes: 0, gzipBytes: 0 }
}

export function inventoryUi (uiRoot) {
  if (!fs.existsSync(uiRoot) || !fs.statSync(uiRoot).isDirectory()) {
    throw new Error(`UI directory not found: ${uiRoot}`)
  }

  const files = listFiles(uiRoot).flatMap(file => {
    const category = EXTENSION_CATEGORIES.get(path.extname(file).toLowerCase())
    if (!category) return []
    const contents = fs.readFileSync(file)
    return [{
      path: path.relative(uiRoot, file).split(path.sep).join('/'),
      category,
      rawBytes: contents.length,
      gzipBytes: zlib.gzipSync(contents, { mtime: 0 }).length
    }]
  }).sort((left, right) => left.path.localeCompare(right.path))

  const totals = {
    js: emptyTotal(),
    css: emptyTotal(),
    fonts: emptyTotal(),
    all: emptyTotal()
  }
  for (const file of files) {
    for (const total of [totals[file.category], totals.all]) {
      total.files += 1
      total.rawBytes += file.rawBytes
      total.gzipBytes += file.gzipBytes
    }
  }

  return { files, totals }
}

export function resolveImmutableRef (repoRoot, ref) {
  try {
    return execFileSync('git', ['-C', repoRoot, 'rev-parse', '--verify', `${ref}^{commit}`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim()
  } catch (_error) {
    throw new Error(`Unable to resolve Git ref: ${ref}`)
  }
}

export function requireImmutableCandidateRef (ref) {
  if (typeof ref !== 'string' || !/^[0-9a-f]{40}$/i.test(ref)) {
    throw new Error('candidate must be a full 40-character commit SHA')
  }
  return ref
}

function resolvedPath (value) {
  const absolute = path.resolve(value)
  return fs.existsSync(absolute) ? fs.realpathSync(absolute) : absolute
}

export function validateWorkRoot ({ repoRoot, workRoot, homeDirectory }) {
  if (!path.isAbsolute(workRoot)) {
    throw new Error('work root must be an absolute path')
  }
  const resolvedWorkRoot = resolvedPath(workRoot)
  const resolvedRepoRoot = resolvedPath(repoRoot)
  const resolvedHome = resolvedPath(homeDirectory)
  if (resolvedWorkRoot === path.parse(resolvedWorkRoot).root) {
    throw new Error('work root must not be the filesystem root')
  }
  if (resolvedWorkRoot === resolvedHome) {
    throw new Error('work root must not be the home directory')
  }
  if (resolvedWorkRoot === resolvedRepoRoot || resolvedWorkRoot.startsWith(`${resolvedRepoRoot}${path.sep}`)) {
    throw new Error('work root must be outside the repository checkout')
  }
  return resolvedWorkRoot
}

export function ensureVariantDirectory ({ workRoot, variant, sha, resume = false }) {
  const variantDirectory = path.join(workRoot, variant)
  if (!fs.existsSync(variantDirectory)) {
    fs.mkdirSync(variantDirectory, { recursive: true })
    return { variantDirectory, reused: false }
  }

  const entries = fs.readdirSync(variantDirectory)
  if (entries.length === 0) return { variantDirectory, reused: false }
  if (!resume) {
    throw new Error(`${variant} artifact directory is not empty; pass --resume with a matching manifest`)
  }

  const manifestPath = path.join(variantDirectory, 'manifest.json')
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`${variant} artifact directory cannot resume without manifest.json`)
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  if (manifest.sha !== sha) {
    throw new Error(`${variant} manifest SHA does not match requested SHA`)
  }
  return { variantDirectory, reused: true }
}

function runCommand (command, cwd) {
  if (!command) return
  execFileSync(command.file, command.args || [], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  })
}

export function packageCommandsForCheckout (checkout) {
  if (fs.existsSync(path.join(checkout, 'package-lock.json'))) {
    return {
      installCommand: { file: 'npm', args: ['ci'], display: 'npm ci' },
      buildCommand: { file: 'npm', args: ['run', 'build'], display: 'npm run build' }
    }
  }
  if (fs.existsSync(path.join(checkout, 'yarn.lock'))) {
    return {
      installCommand: { file: 'yarn', args: ['install', '--frozen-lockfile'], display: 'yarn install --frozen-lockfile' },
      buildCommand: { file: 'yarn', args: ['build'], display: 'yarn build' }
    }
  }
  throw new Error('checkout has neither package-lock.json nor yarn.lock')
}

export function prepareVariantArtifact ({
  repoRoot,
  workRoot,
  variant,
  ref,
  sha,
  resume = false,
  installCommand,
  buildCommand,
  toolVersions,
  generatedAt = new Date().toISOString()
}) {
  const target = ensureVariantDirectory({ workRoot, variant, sha, resume })
  const manifestPath = path.join(target.variantDirectory, 'manifest.json')
  if (target.reused) return JSON.parse(fs.readFileSync(manifestPath, 'utf8'))

  const worktreeRoot = path.join(workRoot, '.worktrees')
  fs.mkdirSync(worktreeRoot, { recursive: true })
  const worktreePath = path.join(worktreeRoot, `${variant}-${sha.slice(0, 12)}`)
  if (fs.existsSync(worktreePath)) {
    throw new Error(`temporary worktree already exists: ${worktreePath}`)
  }

  let worktreeAdded = false
  try {
    execFileSync('git', ['-C', repoRoot, 'worktree', 'add', '--detach', worktreePath, sha], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    })
    worktreeAdded = true
    const selectedCommands = installCommand === undefined || buildCommand === undefined
      ? packageCommandsForCheckout(worktreePath)
      : null
    const resolvedInstallCommand = installCommand === undefined ? selectedCommands.installCommand : installCommand
    const resolvedBuildCommand = buildCommand === undefined ? selectedCommands.buildCommand : buildCommand
    runCommand(resolvedInstallCommand, worktreePath)
    runCommand(resolvedBuildCommand, worktreePath)

    const sourceUi = path.join(worktreePath, 'ui')
    const inventory = inventoryUi(sourceUi)
    const targetUi = path.join(target.variantDirectory, 'ui')
    fs.cpSync(sourceUi, targetUi, { recursive: true, errorOnExist: true })

    const manifest = {
      schemaVersion: 1,
      variant,
      ref,
      sha,
      toolVersions,
      installCommand: resolvedInstallCommand?.display || null,
      buildCommand: resolvedBuildCommand.display,
      generatedAt,
      inventory
    }
    const temporaryManifest = `${manifestPath}.tmp`
    fs.writeFileSync(temporaryManifest, `${JSON.stringify(manifest, null, 2)}\n`)
    fs.renameSync(temporaryManifest, manifestPath)
    return manifest
  } finally {
    if (worktreeAdded) {
      execFileSync('git', ['-C', repoRoot, 'worktree', 'remove', '--force', worktreePath], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe']
      })
    }
  }
}
