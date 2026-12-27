import { readStat, statView, visibleStatSources } from './stat_data'

const response = body => ({ ok: true, json: async () => body })

it('reads the configured ATO inlet and retains a legitimate zero', async () => {
  const request = jest.fn()
    .mockResolvedValueOnce(response({ name: 'Top off', inlet: 'a b' }))
    .mockResolvedValueOnce(response(0))
  const snapshot = await readStat('ato:1', undefined, request)
  expect(snapshot).toMatchObject({ state: 'ready', name: 'Top off', value: 0 })
  expect(request.mock.calls[1][0]).toMatchObject({ url: '/api/inlets/a%20b/read', method: 'POST' })
})

it('distinguishes unconfigured sources, failed reads, and valid Celsius zero', async () => {
  const request = jest.fn()
    .mockResolvedValueOnce({ status: 404, ok: false })
    .mockResolvedValueOnce(response({ name: 'Tank', fahrenheit: false }))
    .mockResolvedValueOnce(response({ value: 0 }))
    .mockResolvedValueOnce(response({ name: 'Tank pH' }))
    .mockResolvedValueOnce(response({ value: null }))
  expect(await readStat('temperature:9', undefined, request)).toMatchObject({ state: 'unconfigured' })
  expect(await readStat('temperature:1', undefined, request)).toMatchObject({ state: 'ready', value: 0, unit: '°C' })
  expect(await readStat('ph:1', undefined, request)).toMatchObject({ state: 'failed' })
})

it('uses acquired macro state without inferring timer execution', async () => {
  const request = jest.fn()
    .mockResolvedValueOnce(response({ name: 'Feed', runtime: { state: 'running', step: 2, total: 3, step_type: 'wait' } }))
    .mockResolvedValueOnce(response({ name: 'Feed' }))
    .mockResolvedValueOnce(response({ name: 'Lights', enable: true }))
    .mockResolvedValueOnce(response({ name: 'Lights', enable: false }))
    .mockResolvedValueOnce(response({ name: 'Feed', runtime: { state: 'failed' } }))
  expect(await readStat('macro:1', undefined, request)).toMatchObject({ value: 'running', step: 2, total: 3, stepType: 'wait' })
  expect(await readStat('macro:1', undefined, request)).toMatchObject({ value: 'unknown' })
  expect(await readStat('timer:1', undefined, request)).toMatchObject({ value: 'enabled' })
  expect(await readStat('timer:1', undefined, request)).toMatchObject({ value: 'disabled' })
  expect(await readStat('macro:1', undefined, request)).toMatchObject({ value: 'failed' })
})

it('keeps historical numbers marked stale and drops stale runtime state', () => {
  const last = { state: 'ready', value: 0, checkedAt: 1000 }
  expect(statView('temperature:1', last, 47000)).toMatchObject({ state: 'stale', value: 0 })
  expect(statView('macro:1', { ...last, value: 'running', step: 2 }, 17000)).toEqual({ state: 'stale', checkedAt: 1000 })
  expect(statView('macro:1', { state: 'failed', last }, 2000)).toMatchObject({ state: 'failed', checkedAt: 1000 })
})

it('shares polling keys for visible duplicates and excludes other charts', () => {
  const config = { row: 1, column: 3, grid_details: [[
    { type: 'stat', id: 'ph:1' }, { type: 'stat', id: 'ph:1' }, { type: 'ph_current', id: '1' }, { type: 'stat', id: 'timer:1' }
  ], [{ type: 'stat', id: 'ato:2' }]] }
  expect(visibleStatSources(config)).toEqual(['ph:1'])
})
