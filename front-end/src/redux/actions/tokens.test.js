import { createToken, deleteToken, fetchTokens, tokensLoaded } from './tokens'
import { thunk } from 'redux-thunk'
import fetchMock from 'fetch-mock'
import configureMockStore from 'redux-mock-store'
import 'isomorphic-fetch'

const mockStore = configureMockStore([thunk])

describe('token actions', () => {
  beforeEach(() => {
    fetchMock.mockGlobal()
  })

  afterEach(() => {
    fetchMock.hardReset()
  })

  it('fetchTokens', () => {
    fetchMock.getOnce('/api/tokens', [{ id: '1', name: 'ha' }])
    const store = mockStore()
    return store.dispatch(fetchTokens()).then(() => {
      expect(store.getActions()).toEqual([tokensLoaded([{ id: '1', name: 'ha' }])])
    })
  })

  it('createToken hands the token to the caller and keeps it out of the store', () => {
    const created = { id: '2', name: 'cron', token: 'reefpi_secret' }
    fetchMock.postOnce('/api/tokens', created)
    fetchMock.getOnce('/api/tokens', [{ id: '2', name: 'cron' }])
    const onCreated = jest.fn()
    const store = mockStore()
    return store.dispatch(createToken('cron', onCreated)).then(() => {
      expect(onCreated).toHaveBeenCalledWith(created)
      expect(JSON.parse(fetchMock.callHistory.lastCall('/api/tokens', { method: 'POST' }).options.body)).toEqual({ name: 'cron' })
      expect(store.getActions()).toEqual([tokensLoaded([{ id: '2', name: 'cron' }])])
      expect(JSON.stringify(store.getActions())).not.toContain('reefpi_secret')
    })
  })

  it('deleteToken refreshes the list', () => {
    fetchMock.deleteOnce('/api/tokens/2', {})
    fetchMock.getOnce('/api/tokens', [])
    const store = mockStore()
    return store.dispatch(deleteToken('2')).then(() => {
      expect(store.getActions()).toEqual([tokensLoaded([])])
    })
  })
})
