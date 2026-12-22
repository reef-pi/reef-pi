import { configureStore } from '../store'
import { updateSettings } from './settings'
import { infoLoaded, fetchInfo } from './info'
import { thunk } from 'redux-thunk'
import fetchMock from 'fetch-mock'
import configureMockStore from 'redux-mock-store'
import 'isomorphic-fetch'

const middlewares = [thunk]
const mockStore = configureMockStore(middlewares)

describe('info actions', () => {
  beforeEach(() => {
    fetchMock.mockGlobal()
  })

  afterEach(() => {
    fetchMock.hardReset()
  })

  it('infoLoaded', () => {
    expect(infoLoaded({}).type).toEqual('INFO_LOADED')
  })

  it('keeps a saved name through an older info response and accepts the next poll', async () => {
    const store = configureStore()
    let release
    const delayed = new Promise(resolve => { release = resolve })
    fetchMock.getOnce('/api/info', () => delayed)
    fetchMock.postOnce('/api/settings', {})
    const pending = store.dispatch(fetchInfo())
    await store.dispatch(updateSettings({ name: 'Freshwater' }))
    expect(store.getState().info.name).toBe('Freshwater')

    release({ name: 'Old', version: '7' })
    await pending
    expect(store.getState().info).toEqual({ name: 'Freshwater', version: '7' })

    fetchMock.getOnce('/api/info', { name: 'Remote', version: '8' })
    await store.dispatch(fetchInfo())
    expect(store.getState().info).toEqual({ name: 'Remote', version: '8' })
  })

  it('fetchInfo', () => {
    fetchMock.getOnce('/api/info', {})
    const store = mockStore()
    return store.dispatch(fetchInfo()).then(() => {
      expect(store.getActions()).toEqual([infoLoaded({})])
    })
  })
})
