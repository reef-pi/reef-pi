#!/usr/bin/env node

import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { opendir } from 'node:fs/promises'
import { extname, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const FONT_EXTENSIONS = new Set(['.eot', '.otf', '.ttf', '.woff', '.woff2'])

function toPosixPath (value) {
  return value.split(sep).join('/')
}

function categoryFor (filePath) {
  const extension = extname(filePath).toLowerCase()
  if (extension === '.js') return 'javascript'
  if (extension === '.css') return 'css'
  if (FONT_EXTENSIONS.has(extension)) return 'fonts'
  if (extension === '.map') return 'sourcemaps'
  return 'other'
}

export async function * walkFiles (root) {
  const directory = await opendir(root)
  for await (const entry of directory) {
    const absolutePath = join(root, entry.name)
    if (entry.isDirectory()) {
      yield * walkFiles(absolutePath)
    } else if (entry.isFile()) {
      yield absolutePath
    }
  }
}

async function digestFile (filePath) {
  const hash = createHash('sha256')
  let bytes = 0
  for await (const chunk of createReadStream(filePath)) {
    bytes += chunk.length
    hash.update(chunk)
  }
  return { bytes, sha256: hash.digest('hex') }
}

function emptyTotal () {
  return { count: 0, bytes: 0 }
}

export async function inventoryTree (root, { entry } = {}) {
  const absoluteRoot = resolve(root)
  const files = []
  const totals = {
    javascript: emptyTotal(),
    css: emptyTotal(),
    fonts: emptyTotal(),
    sourcemaps: emptyTotal(),
    other: emptyTotal()
  }

  for await (const absolutePath of walkFiles(absoluteRoot)) {
    const path = toPosixPath(relative(absoluteRoot, absolutePath))
    const category = categoryFor(path)
    const digest = await digestFile(absolutePath)
    files.push({ path, category, ...digest })
    totals[category].count += 1
    totals[category].bytes += digest.bytes
  }

  files.sort((left, right) => left.path.localeCompare(right.path))

  const selectedEntry = entry ? files.find(file => file.path === toPosixPath(entry)) : null
  if (entry && !selectedEntry) {
    throw new Error(`Entry file not found below ${root}: ${entry}`)
  }

  const scanned = Object.values(totals).reduce((total, group) => ({
    count: total.count + group.count,
    bytes: total.bytes + group.bytes
  }), emptyTotal())
  const rawJsCssFontsBytes = totals.javascript.bytes + totals.css.bytes + totals.fonts.bytes

  return {
    version: 1,
    scanned,
    totals,
    rawJsCssFontsBytes,
    appEntry: selectedEntry || null,
    files
  }
}

export function parseArgs (argv) {
  let root = null
  let entry = null
  let pretty = false

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--entry') {
      entry = argv[++index]
      if (!entry) throw new Error('--entry requires a relative file path')
    } else if (argument === '--pretty') {
      pretty = true
    } else if (argument.startsWith('-')) {
      throw new Error(`Unknown option: ${argument}`)
    } else if (!root) {
      root = argument
    } else {
      throw new Error('Only one asset-root argument is supported')
    }
  }

  if (!root) throw new Error('Usage: ui-asset-inventory.mjs <ui-root> [--entry <relative-path>] [--pretty]')
  return { root, entry, pretty }
}

async function main () {
  const { root, entry, pretty } = parseArgs(process.argv.slice(2))
  const inventory = await inventoryTree(root, { entry })
  process.stdout.write(`${JSON.stringify(inventory, null, pretty ? 2 : 0)}\n`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
