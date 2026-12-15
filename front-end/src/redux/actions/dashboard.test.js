import { dashboardLoaded, fetchDashboard, dashboardUpdated, updateDashboard } from './dashboard'
import { thunk } from 'redux-thunk'
import fetchMock from 'fetch-mock'
import configureMockStore from 'redux-mock-store'
import 'isomorphic-fetch'

const middlewares = [thunk]
const mockStore = configureMockStore(middlewares)

describe('dashboard actions', () => {
  beforeEach(() => {
    fetchMock.mockGlobal()
  })

  afterEach(() => {
    fetchMock.hardReset()
  })

  it('dashboardLoaded', () => {
    expect(dashboardLoaded({}).type).toEqual('DASHBOARD_LOADED')
  })

  it('dashboardUpdated', () => {
    expect(dashboardUpdated({}).type).toEqual('DASHBOARD_UPDATED')
  })

  it('fetchDashboard', () => {
    fetchMock.getOnce('/api/dashboard', {})
    const store = mockStore()
    return store.dispatch(fetchDashboard({})).then(() => {
      expect(store.getActions()).toEqual([dashboardLoaded({})])
    })
  })

  it('refreshes the overview with the saved layout after a successful update', () => {
    const layout = { grid_details: [[{ type: 'health', id: 'historical' }]] }
    fetchMock.postOnce('/api/dashboard', {})
    const store = mockStore()
    return store.dispatch(updateDashboard(layout)).then(() => {
      expect(store.getActions()).toEqual([dashboardLoaded(layout), dashboardUpdated()])
    })
  })
})
