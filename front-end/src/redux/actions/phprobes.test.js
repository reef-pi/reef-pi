import { probeReadComplete, phProbesLoaded, probeReadingsLoaded, fetchPhProbes, fetchProbeReadings, probeUpdated, probeCalibrated, updateProbe, calibrateProbe, deleteProbe, createProbe } from './phprobes'
import { thunk } from 'redux-thunk'
import fetchMock from 'fetch-mock'
import configureMockStore from 'redux-mock-store'
import 'isomorphic-fetch'

const middlewares = [thunk]
const mockStore = configureMockStore(middlewares)

describe('probe actions', () => {
  beforeEach(() => {
    fetchMock.mockGlobal()
  })

  afterEach(() => {
    fetchMock.hardReset()
  })

  it('phProbesLoaded', () => {
    expect(phProbesLoaded({}).type).toEqual('PH_PROBES_LOADED')
  })

  it('probeReadingsLoaded', () => {
    expect(probeReadingsLoaded('1')({}).type).toEqual('PH_PROBE_READINGS_LOADED')
  })

  it('probeUpdated', () => {
    expect(probeUpdated({}).type).toEqual('PH_PROBE_UPDATED')
  })

  it('probeCalibrated', () => {
    expect(probeCalibrated({}).type).toEqual('PH_PROBE_CALIBRATED')
  })

  it('fetchPhProbes', () => {
    fetchMock.getOnce('/api/phprobes', {})
    const store = mockStore()
    return store.dispatch(fetchPhProbes()).then(() => {
      expect(store.getActions()).toEqual([phProbesLoaded({})])
    })
  })

  it('fetchProbeReadings', () => {
    fetchMock.getOnce('/api/phprobes/1/readings', {})
    const store = mockStore()
    return store.dispatch(fetchProbeReadings('1')).then(() => {
      expect(store.getActions()).toEqual([probeReadingsLoaded('1')({})])
    })
  })

  it('distinguishes a missing history from an unavailable controller', async () => {
    for (const [status, error] of [[404, 'missing'], [503, 'unavailable']]) {
      const store = mockStore()
      fetchMock.getOnce('/api/phprobes/1/readings', status)
      await store.dispatch(fetchProbeReadings('1'))
      expect(store.getActions()).toContainEqual({ type: 'PH_HISTORY_FAILED', payload: { id: '1', error } })
    }
  })

  it('createProbe', () => {
    fetchMock.putOnce('/api/phprobes', {})
    fetchMock.getOnce('/api/phprobes', {})
    const store = mockStore()
    return store.dispatch(createProbe({})).then(() => {
      expect(store.getActions()).toEqual([phProbesLoaded({})])
    })
  })

  it('updateProbe', () => {
    fetchMock.postOnce('/api/phprobes/1', {})
    fetchMock.getOnce('/api/phprobes', {})
    const store = mockStore()
    return store.dispatch(updateProbe('1')).then(() => {
      expect(store.getActions()).toEqual([phProbesLoaded({})])
    })
  })

  it('calibrateProbe', () => {
    fetchMock.postOnce('/api/phprobes/1/calibratepoint', {})
    const store = mockStore()
    return store.dispatch(calibrateProbe('1')).then(() => {
      expect(store.getActions()).toEqual([probeCalibrated({})])
    })
  })

  it('deleteProbe', () => {
    fetchMock.deleteOnce('/api/phprobes/1', {})
    fetchMock.getOnce('/api/phprobes', {})
    const store = mockStore()
    return store.dispatch(deleteProbe('1')).then(() => {
      expect(store.getActions()).toEqual([phProbesLoaded({})])
    })
  })

  it('probeReadComplete stores the bare reading number', () => {
    expect(probeReadComplete('1')({ value: 7.9 })).toEqual({ type: 'PH_PROBE_READING_COMPLETE', payload: { reading: 7.9, id: '1' } })
    expect(probeReadComplete('1')(7.9).payload.reading).toBe(7.9)
  })
})
