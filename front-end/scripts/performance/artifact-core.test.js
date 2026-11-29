const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')

const corePath = path.resolve(__dirname, 'artifact-core.mjs')
const preparePath = path.resolve(__dirname, 'prepare-artifacts.mjs')

function temporaryDirectory () {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'reef-pi-performance-artifact-'))
}

function writeFixture (root, relativePath, contents) {
  const file = path.join(root, relativePath)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, contents)
}

function runCore (source, input = {}) {
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import * as core from ${JSON.stringify(`file://${corePath}`)};
    const input = ${JSON.stringify(input)};
    ${source}
  `], { encoding: 'utf8' })
  return JSON.parse(output)
}

describe('performance artifact inventory', () => {
  it('inventories supported UI assets with deterministic raw and gzip totals', () => {
    const root = temporaryDirectory()
    const uiRoot = path.join(root, 'ui')
    writeFixture(uiRoot, 'assets/js/app.js', 'console.log(1)\n')
    writeFixture(uiRoot, 'assets/css/main.css', 'body{}\n')
    writeFixture(uiRoot, 'assets/fonts/app.woff2', 'font-bytes')
    writeFixture(uiRoot, 'assets/app.js.map', 'ignored-map')
    writeFixture(uiRoot, 'assets/logo.png', 'ignored-image')
    writeFixture(uiRoot, 'home.html', 'ignored-html')

    const before = fs.readdirSync(path.join(uiRoot, 'assets')).sort()
    const result = runCore(`
      console.log(JSON.stringify(core.inventoryUi(input.uiRoot)));
    `, { uiRoot })

    expect(result).toEqual({
      files: [
        { path: 'assets/css/main.css', category: 'css', rawBytes: 7, gzipBytes: 27 },
        { path: 'assets/fonts/app.woff2', category: 'fonts', rawBytes: 10, gzipBytes: 30 },
        { path: 'assets/js/app.js', category: 'js', rawBytes: 15, gzipBytes: 35 }
      ],
      totals: {
        js: { files: 1, rawBytes: 15, gzipBytes: 35 },
        css: { files: 1, rawBytes: 7, gzipBytes: 27 },
        fonts: { files: 1, rawBytes: 10, gzipBytes: 30 },
        all: { files: 3, rawBytes: 32, gzipBytes: 92 }
      }
    })
    expect(fs.readdirSync(path.join(uiRoot, 'assets')).sort()).toEqual(before)
    expect(fs.readFileSync(path.join(uiRoot, 'assets/js/app.js'), 'utf8')).toBe('console.log(1)\n')
  })

  it('rejects a missing UI directory', () => {
    const missing = path.join(temporaryDirectory(), 'missing-ui')
    const result = runCore(`
      try {
        core.inventoryUi(input.missing);
        console.log(JSON.stringify(null));
      } catch (error) {
        console.log(JSON.stringify(error.message));
      }
    `, { missing })

    expect(result).toBe(`UI directory not found: ${missing}`)
  })
})

describe('performance artifact safety', () => {
  function temporaryRepository () {
    const repo = temporaryDirectory()
    execFileSync('git', ['init', '-q', repo])
    execFileSync('git', ['-C', repo, 'config', 'user.name', 'Performance Test'])
    execFileSync('git', ['-C', repo, 'config', 'user.email', 'performance@example.com'])
    fs.writeFileSync(path.join(repo, 'tracked.txt'), 'tracked\n')
    execFileSync('git', ['-C', repo, 'add', 'tracked.txt'])
    execFileSync('git', ['-C', repo, 'commit', '-qm', 'fixture'])
    return repo
  }

  it('resolves refs to full commit SHAs and rejects missing refs', () => {
    const repo = temporaryRepository()
    const expected = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    const result = runCore(`
      const resolved = core.resolveImmutableRef(input.repo, 'HEAD');
      let missing;
      try {
        core.resolveImmutableRef(input.repo, 'missing-ref');
      } catch (error) {
        missing = error.message;
      }
      console.log(JSON.stringify({ resolved, missing }));
    `, { repo })

    expect(result).toEqual({
      resolved: expected,
      missing: 'Unable to resolve Git ref: missing-ref'
    })
  })

  it('requires recorded candidate refs to already be immutable SHAs', () => {
    const sha = 'a'.repeat(40)
    const result = runCore(`
      const refs = ['main', 'HEAD', 'abc1234', input.sha];
      console.log(JSON.stringify(refs.map(ref => {
        try {
          return core.requireImmutableCandidateRef(ref);
        } catch (error) {
          return error.message;
        }
      })));
    `, { sha })

    expect(result).toEqual([
      'candidate must be a full 40-character commit SHA',
      'candidate must be a full 40-character commit SHA',
      'candidate must be a full 40-character commit SHA',
      sha
    ])
  })

  it('selects the lockfile-native package manager for each detached ref', () => {
    const npmCheckout = temporaryDirectory()
    const yarnCheckout = temporaryDirectory()
    fs.writeFileSync(path.join(npmCheckout, 'package-lock.json'), '{}\n')
    fs.writeFileSync(path.join(yarnCheckout, 'yarn.lock'), '# lock\n')

    const result = runCore(`
      const selected = [input.npmCheckout, input.yarnCheckout].map(core.packageCommandsForCheckout);
      let missing;
      try { core.packageCommandsForCheckout(input.missing) } catch (error) { missing = error.message }
      console.log(JSON.stringify({ selected, missing }));
    `, { npmCheckout, yarnCheckout, missing: temporaryDirectory() })

    expect(result).toEqual({
      selected: [
        {
          installCommand: { file: 'npm', args: ['ci'], display: 'npm ci' },
          buildCommand: { file: 'npm', args: ['run', 'build'], display: 'npm run build' }
        },
        {
          installCommand: { file: 'yarn', args: ['install', '--frozen-lockfile'], display: 'yarn install --frozen-lockfile' },
          buildCommand: { file: 'yarn', args: ['build'], display: 'yarn build' }
        }
      ],
      missing: 'checkout has neither package-lock.json nor yarn.lock'
    })
  })

  it('rejects unsafe artifact work roots', () => {
    const repo = temporaryRepository()
    const safe = temporaryDirectory()
    const result = runCore(`
      const roots = [
        input.repo,
        input.repo + '/nested',
        input.home,
        '/',
        'relative/path',
        input.safe
      ];
      console.log(JSON.stringify(roots.map(workRoot => {
        try {
          return core.validateWorkRoot({ repoRoot: input.repo, workRoot, homeDirectory: input.home });
        } catch (error) {
          return error.message;
        }
      })));
    `, { repo, safe, home: os.homedir() })

    expect(result).toEqual([
      'work root must be outside the repository checkout',
      'work root must be outside the repository checkout',
      'work root must not be the home directory',
      'work root must not be the filesystem root',
      'work root must be an absolute path',
      fs.realpathSync(safe)
    ])
  })

  it('only resumes a non-empty variant directory with a matching manifest SHA', () => {
    const workRoot = temporaryDirectory()
    const variantDirectory = path.join(workRoot, 'candidate')
    fs.mkdirSync(variantDirectory)
    fs.writeFileSync(path.join(variantDirectory, 'stale.txt'), 'stale')
    const sha = 'b'.repeat(40)

    const first = runCore(`
      const attempts = [
        { resume: false },
        { resume: true },
      ];
      console.log(JSON.stringify(attempts.map(options => {
        try {
          return core.ensureVariantDirectory({
            workRoot: input.workRoot,
            variant: 'candidate',
            sha: input.sha,
            ...options
          });
        } catch (error) {
          return error.message;
        }
      })));
    `, { workRoot, sha })

    expect(first).toEqual([
      'candidate artifact directory is not empty; pass --resume with a matching manifest',
      'candidate artifact directory cannot resume without manifest.json'
    ])

    fs.writeFileSync(path.join(variantDirectory, 'manifest.json'), `${JSON.stringify({ sha: 'c'.repeat(40) })}\n`)
    const mismatch = runCore(`
      try {
        core.ensureVariantDirectory({ workRoot: input.workRoot, variant: 'candidate', sha: input.sha, resume: true });
        console.log(JSON.stringify(null));
      } catch (error) {
        console.log(JSON.stringify(error.message));
      }
    `, { workRoot, sha })
    expect(mismatch).toBe('candidate manifest SHA does not match requested SHA')

    fs.writeFileSync(path.join(variantDirectory, 'manifest.json'), `${JSON.stringify({ sha })}\n`)
    const resumed = runCore(`
      console.log(JSON.stringify(core.ensureVariantDirectory({
        workRoot: input.workRoot,
        variant: 'candidate',
        sha: input.sha,
        resume: true
      })));
    `, { workRoot, sha })
    expect(resumed).toEqual({ variantDirectory, reused: true })
  })

  it('builds from a detached worktree and preserves only the artifact and manifest', () => {
    const repo = temporaryRepository()
    fs.writeFileSync(path.join(repo, 'build.mjs'), `
      import fs from 'node:fs';
      fs.mkdirSync('ui/assets/js', { recursive: true });
      fs.writeFileSync('ui/assets/js/app.js', 'candidate-ui\\n');
    `)
    execFileSync('git', ['-C', repo, 'add', 'build.mjs'])
    execFileSync('git', ['-C', repo, 'commit', '-qm', 'add build fixture'])
    const sha = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    const workRoot = temporaryDirectory()

    const result = runCore(`
      const manifest = core.prepareVariantArtifact({
        repoRoot: input.repo,
        workRoot: input.workRoot,
        variant: 'candidate',
        ref: input.sha,
        sha: input.sha,
        resume: false,
        installCommand: null,
        buildCommand: { file: process.execPath, args: ['build.mjs'], display: 'node build.mjs' },
        toolVersions: { node: 'v24-test', npm: '11-test' },
        generatedAt: '2026-11-29T20:00:00.000Z'
      });
      console.log(JSON.stringify(manifest));
    `, { repo, workRoot, sha })

    expect(result).toMatchObject({
      schemaVersion: 1,
      variant: 'candidate',
      ref: sha,
      sha,
      toolVersions: { node: 'v24-test', npm: '11-test' },
      buildCommand: 'node build.mjs',
      generatedAt: '2026-11-29T20:00:00.000Z',
      inventory: {
        totals: {
          js: { files: 1, rawBytes: 13 }
        }
      }
    })
    expect(fs.readFileSync(path.join(workRoot, 'candidate/ui/assets/js/app.js'), 'utf8')).toBe('candidate-ui\n')
    expect(JSON.parse(fs.readFileSync(path.join(workRoot, 'candidate/manifest.json'), 'utf8'))).toEqual(result)
    expect(fs.existsSync(path.join(repo, 'ui'))).toBe(false)
    expect(fs.readdirSync(path.join(workRoot, '.worktrees'))).toEqual([])
  })

  it('documents every required CLI argument in help output', () => {
    const help = execFileSync(process.execPath, [preparePath, '--help'], { encoding: 'utf8' })

    expect(help).toContain('--candidate <sha>')
    expect(help).toContain('--work-root <absolute-path>')
    expect(help).toContain('--baseline <ref>')
    expect(help).toContain('--resume')
  })
})
