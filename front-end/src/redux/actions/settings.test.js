import { rootReducer } from '../reducer'
import { settingsLoaded, fetchSettings, settingsUpdated, updateSettings } from './settings'
import { thunk } from 'redux-thunk'
import fetchMock from 'fetch-mock'
import configureMockStore from 'redux-mock-store'
import 'isomorphic-fetch'

const middlewares = [thunk]
const mockStore = configureMockStore(middlewares)

describe('settings actions', () => {
  beforeEach(() => {
    fetchMock.mockGlobal()
  })

  afterEach(() => {
    fetchMock.hardReset()
  })

  it('settingsLoaded', () => {
    expect(settingsLoaded({}).type).toEqual('SETTINGS_LOADED')
  })

  it('settingsUpdated', () => {
    expect(settingsUpdated({}).type).toEqual('SETTINGS_UPDATED')
  })

  it('fetchSettings', () => {
    fetchMock.getOnce('/api/settings', {})
    const store = mockStore()
    return store.dispatch(fetchSettings()).then(() => {
      expect(store.getActions()).toEqual([settingsLoaded({})])
    })
  })

  it('publishes a saved name without losing system information', async () => {
    fetchMock.postOnce('/api/settings', {})
    const store = mockStore()
    await store.dispatch(updateSettings({ name: 'Planted' }))
    const state = store.getActions().reduce(rootReducer, { info: { name: 'Old', version: '7' } })
    expect(state.info).toEqual({ name: 'Planted', version: '7' })
  })

  it('rejects a failed save without publishing the edited name', async () => {
    fetchMock.postOnce('/api/settings', 500)
    const store = mockStore()
    await expect(store.dispatch(updateSettings({ name: 'Unsaved' }))).rejects.toThrow()
    expect(store.getActions()).toEqual([])
  })

  it('updateSettings', () => {
    fetchMock.postOnce('/api/settings', {})
    const store = mockStore()
    return store.dispatch(updateSettings({})).then(() => {
      expect(store.getActions()).toEqual([settingsUpdated({})])
    })
  })
})
