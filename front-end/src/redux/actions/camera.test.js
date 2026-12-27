import {
  configLoaded,
  latestImageLoaded,
  imagesLoaded,
  imagesLoading,
  imagesFailed,
  captureLoading,
  captureSucceeded,
  captureFailed,
  fetchConfig,
  updateConfig,
  takeImage,
  getLatestImage,
  listImages
} from './camera'
import { thunk } from 'redux-thunk'
import fetchMock from 'fetch-mock'
import configureMockStore from 'redux-mock-store'
import 'isomorphic-fetch'

const middlewares = [thunk]
const mockStore = configureMockStore(middlewares)

describe('camera actions', () => {
  beforeEach(() => {
    fetchMock.mockGlobal()
  })

  afterEach(() => {
    fetchMock.hardReset()
  })

  it('configLoaded', () => {
    expect(configLoaded({}).type).toEqual('CAMERA_CONFIG_LOADED')
  })

  it('latestImageLoaded', () => {
    expect(latestImageLoaded({}).type).toEqual('LATEST_IMAGE_LOADED')
  })

  it('imagesLoaded', () => {
    expect(imagesLoaded({}).type).toEqual('IMAGES_LOADED')
  })

  it('creates camera lifecycle actions', () => {
    expect(imagesLoading()).toEqual({ type: 'CAMERA_IMAGES_LOADING' })
    expect(imagesFailed(true)).toEqual({ type: 'CAMERA_IMAGES_FAILED', payload: true })
    expect(captureLoading()).toEqual({ type: 'CAMERA_CAPTURE_LOADING' })
    expect(captureSucceeded()).toEqual({ type: 'CAMERA_CAPTURE_SUCCEEDED' })
    expect(captureFailed(true)).toEqual({ type: 'CAMERA_CAPTURE_FAILED', payload: true })
  })

  it('fetchConfig', () => {
    fetchMock.getOnce('/api/camera/config', {})
    const store = mockStore()
    return store.dispatch(fetchConfig()).then(() => {
      expect(store.getActions()).toEqual([configLoaded({})])
    })
  })

  it('updateConfig', () => {
    fetchMock.postOnce('/api/camera/config', {})
    fetchMock.getOnce('/api/camera/config', {})
    const store = mockStore()
    return store.dispatch(updateConfig({})).then(() => {
      expect(store.getActions()).toEqual([configLoaded({})])
    })
  })

  it('takes an image, refreshes gallery and latest, then succeeds', () => {
    fetchMock.postOnce('/api/camera/shoot', {})
    fetchMock.getOnce('/api/camera/list', ['image.jpg'])
    fetchMock.getOnce('/api/camera/latest', { message: 'latest.jpg' })
    const store = mockStore()
    return store.dispatch(takeImage()).then(result => {
      expect(result).toEqual(captureSucceeded())
      expect(store.getActions()).toEqual([
        captureLoading(),
        { type: 'CAMERA_IMAGE_CAPTURED' },
        imagesLoading(),
        imagesLoaded([{ name: 'image.jpg' }]),
        latestImageLoaded({ image: 'latest.jpg' }),
        captureSucceeded()
      ])
      expect(fetchMock.callHistory.calls('/api/camera/shoot')).toHaveLength(1)
    })
  })

  it('loads images with lifecycle actions', () => {
    fetchMock.getOnce('/api/camera/list', ['one.jpg'])
    const store = mockStore()
    return store.dispatch(listImages()).then(result => {
      expect(result).toEqual(imagesLoaded([{ name: 'one.jpg' }]))
      expect(store.getActions()).toEqual([imagesLoading(), imagesLoaded([{ name: 'one.jpg' }])])
      expect(fetchMock.callHistory.calls('/api/camera/list')).toHaveLength(1)
    })
  })

  it.each([
    ['HTTP', { status: 500, body: 'broken' }, false],
    ['network', { throws: new Error('offline') }, true]
  ])('marks image loading failed after a %s failure', (label, response, networkFailure) => {
    fetchMock.getOnce('/api/camera/list', response)
    const store = mockStore()
    return store.dispatch(listImages()).then(result => {
      expect(result).toEqual(imagesFailed(true))
      const actions = store.getActions()
      expect(actions[0]).toEqual(imagesLoading())
      expect(actions[actions.length - 1]).toEqual(imagesFailed(true))
      expect(actions.some(action => action.type === 'API_FAILURE')).toBe(networkFailure)
    })
  })

  it.each([
    ['gallery', { status: 500, body: 'broken' }, { message: 'latest.jpg' }],
    ['latest image', ['image.jpg'], { status: 500, body: 'broken' }]
  ])('fails capture when refreshing the %s fails', (label, imagesResponse, latestResponse) => {
    fetchMock.postOnce('/api/camera/shoot', {})
    fetchMock.getOnce('/api/camera/list', imagesResponse)
    fetchMock.getOnce('/api/camera/latest', latestResponse)
    const store = mockStore()
    return store.dispatch(takeImage()).then(result => {
      expect(result).toEqual(captureFailed(true))
      expect(store.getActions()[0]).toEqual(captureLoading())
      expect(store.getActions()[store.getActions().length - 1]).toEqual(captureFailed(true))
      expect(store.getActions()).not.toContainEqual(captureSucceeded())
    })
  })

  it('fails capture without refreshing when shooting fails', () => {
    fetchMock.postOnce('/api/camera/shoot', { status: 500, body: 'broken' })
    const store = mockStore()
    return store.dispatch(takeImage()).then(result => {
      expect(result).toEqual(captureFailed(true))
      expect(store.getActions()).toEqual([captureLoading(), captureFailed(true)])
      expect(fetchMock.callHistory.calls()).toHaveLength(1)
    })
  })

  it('does not mutate earlier image payloads across repeated loads', async () => {
    fetchMock.getOnce('/api/camera/list', ['first.jpg'])
    fetchMock.getOnce('/api/camera/list', ['second.jpg'])
    const store = mockStore()
    await store.dispatch(listImages())
    const firstPayload = store.getActions()[1].payload
    await store.dispatch(listImages())

    expect(firstPayload).toEqual([{ name: 'first.jpg' }])
    expect(store.getActions()[3].payload).toEqual([{ name: 'second.jpg' }])
  })

  it('getLatestImage', () => {
    fetchMock.getOnce('/api/camera/latest', {})
    const store = mockStore()
    return store.dispatch(getLatestImage()).then(() => {
      expect(store.getActions()).toEqual([latestImageLoaded({})])
    })
  })

  it('getLatestImage reads the image name the controller sends as message', () => {
    fetchMock.getOnce('/api/camera/latest', { message: 'shot-42.png' })
    const store = mockStore()
    return store.dispatch(getLatestImage()).then(() => {
      expect(store.getActions()).toEqual([latestImageLoaded({ image: 'shot-42.png' })])
    })
  })
})
