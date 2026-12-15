import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { inventoryTree } from './ui-asset-inventory.mjs'

function sha256 (value) {
  return createHash('sha256').update(value).digest('hex')
}

test('inventories a generated package tree without following symlinks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'reef-pi-ui-inventory-'))
  const uiRoot = join(root, 'package', 'var', 'lib', 'reef-pi', 'ui')
  await mkdir(join(uiRoot, 'assets', 'js'), { recursive: true })
  await mkdir(join(uiRoot, 'assets', 'css'), { recursive: true })
  await mkdir(join(uiRoot, 'assets', 'fonts'), { recursive: true })

  await writeFile(join(uiRoot, 'assets', 'js', 'app.js'), 'app\n')
  await writeFile(join(uiRoot, 'assets', 'js', 'vendor.js'), Buffer.alloc(3, 1))
  await writeFile(join(uiRoot, 'assets', 'js', 'app.js.map'), Buffer.alloc(11, 2))
  await writeFile(join(uiRoot, 'assets', 'css', 'home.css'), Buffer.alloc(5, 3))
  await writeFile(join(uiRoot, 'assets', 'fonts', 'app.woff2'), Buffer.alloc(7, 4))
  await writeFile(join(uiRoot, 'README.txt'), Buffer.alloc(13, 5))
  await symlink('/etc/hosts', join(uiRoot, 'outside-link'))

  try {
    const inventory = await inventoryTree(uiRoot, { entry: 'assets/js/app.js' })
    assert.deepEqual(inventory.scanned, { count: 6, bytes: 43 })
    assert.deepEqual(inventory.totals.javascript, { count: 2, bytes: 7 })
    assert.deepEqual(inventory.totals.css, { count: 1, bytes: 5 })
    assert.deepEqual(inventory.totals.fonts, { count: 1, bytes: 7 })
    assert.deepEqual(inventory.totals.sourcemaps, { count: 1, bytes: 11 })
    assert.deepEqual(inventory.totals.other, { count: 1, bytes: 13 })
    assert.equal(inventory.rawJsCssFontsBytes, 19)
    assert.deepEqual(inventory.appEntry, {
      path: 'assets/js/app.js',
      category: 'javascript',
      bytes: 4,
      sha256: sha256('app\n')
    })
    assert.equal(inventory.files.some(file => file.path === 'outside-link'), false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('requires an existing app entry when one is requested', async () => {
  const root = await mkdtemp(join(tmpdir(), 'reef-pi-ui-inventory-'))
  try {
    await assert.rejects(
      inventoryTree(root, { entry: 'assets/js/missing.js' }),
      /Entry file not found/
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
