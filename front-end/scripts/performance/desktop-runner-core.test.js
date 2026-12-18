const { execFileSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')

const corePath = path.join(__dirname, 'desktop-runner-core.mjs')

function runCore (source, input = {}) {
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
    import * as core from ${JSON.stringify(`file://${corePath}`)};
    const input = ${JSON.stringify(input)};
    const value = await (async () => { ${source} })();
    process.stdout.write(JSON.stringify(value));
  `], { encoding: 'utf8' })
  return JSON.parse(output)
}

function validRound () {
  return {
    schema: 'reef-pi.performance-round.v1',
    variant: 'baseline',
    round: 1,
    environment: {
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/142.0 Safari/537.36',
      baseUrl: 'http://pi.local:8080',
      pageUrl: 'http://pi.local:8080/'
    },
    coldLoad: { durationMs: 400, ready: true },
    routes: [{ id: 'dashboard', durationMs: 100, ready: true }],
    aggregate: { durationMs: 100, ready: true },
    resources: [],
    failedRequests: [],
    longTasks: [],
    disconnected: false,
    daemon: { startPid: 42, endPid: 42 },
    sampler: { rows: 3, startPid: 42, endPid: 42, startTicks: 1000, endStartTicks: 1000 }
  }
}

describe('desktop performance environment validation', () => {
  it.each([['X11; Linux armv7l', 'Linux'], ['Macintosh; Intel Mac OS X', 'macOS']])('accepts %s on the configured Pi origin', (platform, expected) => {
    const input = validRound().environment
    input.userAgent = input.userAgent.replace('X11; Linux x86_64', platform)
    const result = runCore('return core.validateEnvironment(input)', input)
    expect(result.origin).toBe('http://pi.local:8080')
    expect(result.clientPlatform).toBe(expected)
  })

  it.each([
    ['mobile Chrome', {
      userAgent: 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/142.0 Safari/537.36',
      baseUrl: 'http://pi.local:8080',
      pageUrl: 'http://pi.local:8080/'
    }, 'Linux or macOS'],
    ['proxied localhost page', {
      userAgent: validRound().environment.userAgent,
      baseUrl: 'http://pi.local:8080',
      pageUrl: 'http://127.0.0.1:8080/'
    }, 'origin'],
    ['malformed URL', {
      userAgent: validRound().environment.userAgent,
      baseUrl: 'not-a-url',
      pageUrl: 'http://pi.local:8080/'
    }, 'URL']
  ])('rejects %s', (_label, input, message) => {
    const result = runCore(`
      try { core.validateEnvironment(input); return { threw: false } }
      catch (error) { return { threw: true, message: error.message } }
    `, input)
    expect(result).toEqual(expect.objectContaining({ threw: true }))
    expect(result.message).toContain(message)
  })
})

describe('desktop performance round validation', () => {
  it('accepts complete native evidence', () => {
    expect(runCore('return core.validateRound(input)', validRound())).toEqual({ valid: true, errors: [] })
  })

  it.each([
    ['failed required API request', round => { round.failedRequests.push({ url: '/api/equipment', required: true, error: '500' }) }, 'required request'],
    ['missing route anchor', round => { round.routes[0].ready = false }, 'readiness'],
    ['browser disconnect', round => { round.disconnected = true }, 'disconnected'],
    ['daemon PID change', round => { round.daemon.endPid = 43 }, 'daemon PID'],
    ['sampler identity change', round => { round.sampler.endStartTicks = 1001 }, 'sampler identity'],
    ['empty sampler evidence', round => { round.sampler.rows = 0 }, 'sampler rows']
  ])('rejects %s and preserves diagnostics', (_label, mutate, expectedError) => {
    const round = validRound()
    round.diagnostics = { console: ['kept'], note: 'do not discard' }
    mutate(round)
    const result = runCore('return { validation: core.validateRound(input), round: input }', round)
    expect(result.validation.valid).toBe(false)
    expect(result.validation.errors.join(' ')).toContain(expectedError)
    expect(result.round.diagnostics).toEqual(round.diagnostics)
    expect(result.round.failedRequests).toEqual(round.failedRequests)
  })
})

describe('desktop performance measurement', () => {
  it('collects cold, warm-up, route, aggregate, resource, long-task, polling, and sampler evidence in order', () => {
    const result = runCore(`
      const calls = [];
      const environment = input.environment;
      let navigation = 0;
      const browser = {
        environment: async () => ({ ...environment, pageUrl: navigation ? environment.pageUrl : 'about:blank' }),
        setCacheDisabled: async value => { calls.push(['cache', value]) },
        navigate: async (route, options) => {
          calls.push(['navigate', route.id, options.phase]);
          navigation += 1;
          return {
            durationMs: navigation * 10,
            ready: true,
            resources: [{ name: route.id + '.js', transferSize: navigation }],
            failedRequests: [],
            longTasks: options.phase === 'cold' ? [{ durationMs: 55 }] : []
          };
        },
        measureSequence: async routes => {
          calls.push(['aggregate', ...routes.map(route => route.id)]);
          return { durationMs: 321, ready: true, resources: [], failedRequests: [], longTasks: [] };
        },
        poll: async seconds => { calls.push(['poll', seconds]); return { failedRequests: [], resources: [] } },
        isConnected: () => true
      };
      const remoteSampler = {
        start: async seconds => { calls.push(['sampler-start', seconds]); return { token: 'sample' } },
        finish: async token => {
          calls.push(['sampler-finish', token.token]);
          return { reference: 'sampler/baseline-1.csv', rows: 4, startPid: 42, endPid: 42, startTicks: 1000, endStartTicks: 1000 };
        }
      };
      const round = await core.measureRound({
        browser,
        baseUrl: environment.baseUrl,
        variant: 'baseline',
        round: 1,
        routes: core.PERFORMANCE_ROUTES.slice(0, 2),
        pollingSeconds: 30,
        remoteSampler,
        daemon: { startPid: 42, endPid: 42 }
      });
      return { round, calls };
    `, { environment: validRound().environment })

    expect(result.round.schema).toBe('reef-pi.performance-round.v1')
    expect(result.round.routes.map(route => route.id)).toEqual(['dashboard', 'equipment'])
    expect(result.round.aggregate.durationMs).toBe(321)
    expect(result.round.coldLoad.durationMs).toBe(10)
    expect(result.round.resources.length).toBeGreaterThan(0)
    expect(result.round.longTasks).toEqual([{ durationMs: 55 }])
    expect(result.round.polling).toMatchObject({ route: 'dashboard', seconds: 30 })
    expect(result.round.sampler.reference).toBe('sampler/baseline-1.csv')
    expect(result.round.valid).toBe(true)

    expect(result.calls.slice(0, 3)).toEqual([
      ['cache', true],
      ['navigate', 'dashboard', 'cold'],
      ['cache', false]
    ])
    expect(result.calls.filter(call => call[2] === 'warmup')).toHaveLength(2)
    expect(result.calls.filter(call => call[2] === 'route')).toHaveLength(2)
    expect(result.calls.filter(call => call[0] === 'aggregate')).toHaveLength(1)
    expect(result.calls.filter(call => call[0] === 'poll')).toEqual([['poll', 30]])
    expect(result.calls.slice(-4)).toEqual([
      ['navigate', 'dashboard', 'polling'],
      ['sampler-start', 30],
      ['poll', 30],
      ['sampler-finish', 'sample']
    ])
  })

  it('never starts sampling when the dashboard return fails', () => {
    const message = runCore(`
      const browser = {
        environment: async () => input,
        setCacheDisabled: async () => {},
        navigate: async (_, { phase }) => ({ ready: phase !== 'polling' }),
        measureSequence: async () => ({ ready: true })
      };
      try {
        await core.measureRound({
          browser, baseUrl: input.baseUrl, variant: 'candidate', round: 1, pollingSeconds: 60,
          remoteSampler: { start: () => { throw new Error('unexpected sampler start') } }
        })
      } catch (error) { return error.message }
    `, validRound().environment)
    expect(message).toMatch(/dashboard is not ready/i)
  })

  it('writes atomically and refuses to overwrite a duplicate variant/round output', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'reef-pi-desktop-round-'))
    const output = path.join(directory, 'baseline-1.json')
    try {
      const result = runCore(`
        await core.writeRoundAtomic(input.output, input.round);
        let duplicate;
        try { await core.writeRoundAtomic(input.output, input.round); duplicate = false }
        catch (error) { duplicate = error.message }
        return { duplicate };
      `, { output, round: validRound() })
      expect(result.duplicate).toContain('already exists')
      expect(JSON.parse(fs.readFileSync(output, 'utf8'))).toEqual(validRound())
      expect(fs.readdirSync(directory)).toEqual(['baseline-1.json'])
    } finally {
      fs.rmSync(directory, { recursive: true, force: true })
    }
  })
})

