import React from 'react'
import { RawCamera } from './main'
import Capture, { RawCapture, cameraImageURL } from './capture'
import Config from './config'
import Gallery from './gallery'
import Motion from './motion'
import EmptyState from '../../design-system/ui_kits/reef-pi-app/shell/EmptyState'
import Button from '../../design-system/ui_kits/reef-pi-app/primitives/Button'
import fetchMock from 'fetch-mock'
import 'isomorphic-fetch'
import * as Alert from '../utils/alert'

const cameraState = {
  camera: {
    config: { tick_interval: 60, enable: false },
    images: [{ name: 'foo.jpg' }, { name: 'bar.jpg' }],
    latest: { image: 'latest.jpg' },
    imagesStatus: 'ready',
    imagesError: null
  }
}

const countByType = (node, predicate) => {
  if (!node || typeof node !== 'object') {
    return 0
  }
  let count = predicate(node) ? 1 : 0
  React.Children.toArray(node.props?.children).forEach(child => {
    count += countByType(child, predicate)
  })
  return count
}

const findByType = (node, type) => {
  if (!node || typeof node !== 'object') {
    return undefined
  }
  if (node.type === type) {
    return node
  }
  for (const child of React.Children.toArray(node.props?.children)) {
    const found = findByType(child, type)
    if (found) {
      return found
    }
  }
}

const findAllByType = (node, type) => {
  if (!node || typeof node !== 'object') {
    return []
  }
  const matches = node.type === type ? [node] : []
  React.Children.toArray(node.props?.children).forEach(child => {
    matches.push(...findAllByType(child, type))
  })
  return matches
}

const findAll = (node, predicate, matches = []) => {
  if (!node || typeof node !== 'object') return matches
  if (predicate(node)) matches.push(node)
  React.Children.toArray(node.props?.children).forEach(child => findAll(child, predicate, matches))
  return matches
}

const cameraProps = (overrides = {}) => ({
  config: cameraState.camera.config,
  images: cameraState.camera.images,
  latest: cameraState.camera.latest,
  imagesStatus: cameraState.camera.imagesStatus,
  imagesError: cameraState.camera.imagesError,
  fetchConfig: jest.fn(),
  listImages: jest.fn(),
  getLatestImage: jest.fn(),
  updateConfig: jest.fn(),
  ...overrides
})

describe('Camera module', () => {
  beforeEach(() => {
    fetchMock.mockGlobal()
  })

  afterEach(() => {
    fetchMock.hardReset()
    jest.restoreAllMocks()
    jest.clearAllMocks()
  })

  it('<Main /> passes image route URLs to <Gallery />', () => {
    const fetchConfig = jest.fn()
    const listImages = jest.fn()
    const updateConfig = jest.fn()
    const getLatestImage = jest.fn()
    const camera = new RawCamera(cameraProps({ fetchConfig, listImages, getLatestImage, updateConfig }))

    camera.componentDidMount()
    expect(fetchConfig).toHaveBeenCalled()
    expect(listImages).toHaveBeenCalled()
    expect(getLatestImage).not.toHaveBeenCalled()

    const rendered = camera.render()
    expect(rendered.type).toBe('div')
    const galleryImages = findByType(rendered, Gallery).props.images
    expect(galleryImages).toEqual([
      { src: '/images/foo.jpg', thumbnail: '/images/thumbnail-foo.jpg' },
      { src: '/images/bar.jpg', thumbnail: '/images/thumbnail-bar.jpg' }
    ])
  })

  it('<Main /> mounts with empty state', () => {
    const camera = new RawCamera(cameraProps({ config: {}, images: [], imagesStatus: 'idle', latest: undefined }))

    expect(() => camera.render()).not.toThrow()
  })

  it('<Main /> renders EmptyState when a ready gallery is empty', () => {
    const camera = new RawCamera(cameraProps({ config: {}, images: [], imagesStatus: 'ready', latest: undefined }))
    const tree = camera.render()
    expect(findByType(tree, EmptyState)).toBeDefined()
  })

  it.each(['idle', 'loading'])('<Main /> renders a polite loading state for %s without images', imagesStatus => {
    const camera = new RawCamera(cameraProps({ images: [], imagesStatus, latest: undefined }))
    const status = findAll(camera.render(), node => node.props?.role === 'status')[0]

    expect(status.props['aria-live']).toBe('polite')
    expect(status.props['data-testid']).toBe('camera-images-loading')
    expect(findByType(camera.render(), Gallery)).toBeUndefined()
  })

  it('renders an image error with Retry when no cached images exist', () => {
    const listImages = jest.fn()
    const camera = new RawCamera(cameraProps({ images: [], imagesStatus: 'error', imagesError: true, latest: undefined, listImages }))
    const tree = camera.render()
    const error = findAll(tree, node => node.props?.role === 'alert')[0]
    const retry = findAllByType(tree, Button).find(node => node.props['data-testid'] === 'camera-images-retry')

    retry.props.onClick()
    expect(error.props['data-testid']).toBe('camera-images-error')
    expect(retry.props.variant).toBe('secondary')
    expect(listImages).toHaveBeenCalledTimes(1)
    expect(findByType(tree, Gallery)).toBeUndefined()
  })

  it('retains the cached gallery when refreshing images fails', () => {
    const tree = new RawCamera(cameraProps({ imagesStatus: 'error', imagesError: true })).render()

    expect(findByType(tree, Gallery)).toBeDefined()
    expect(findAll(tree, node => node.props?.role === 'alert')).toHaveLength(1)
  })

  it('<Main /> renders the configuration toggle with the design-system Button', () => {
    const camera = new RawCamera(cameraProps({ config: {}, images: [], imagesStatus: 'ready', latest: undefined }))
    const button = findAllByType(camera.render(), Button).find(node => node.props['data-testid'] === 'smoke-camera-config-toggle')

    expect(button).toBeDefined()
    expect(button.props.variant).toBe('secondary')
  })

  it('<Main /> toggles config form rendering', () => {
    const updateConfig = jest.fn()
    const camera = new RawCamera(cameraProps({ images: [], updateConfig }))
    camera.setState = next => {
      camera.state = { ...camera.state, ...next }
    }

    let rendered = camera.render()
    expect(countByType(rendered, node => node.type === Config)).toBe(0)

    camera.handleToggleConfig()
    rendered = camera.render()
    const config = findByType(rendered, Config)

    expect(camera.state.showConfig).toBe(true)
    expect(config.props.config).toBe(cameraState.camera.config)
    expect(config.props.update).toBe(updateConfig)
  })

  it('<Main /> renders motion preview only when the camera and motion are enabled', () => {
    const camera = new RawCamera(cameraProps({ config: {}, images: [], latest: undefined }))

    expect(camera.motion()).toBeUndefined()

    const motion = { enable: true, width: 320, height: 240, url: '/motion' }
    expect(new RawCamera(cameraProps({ config: { enable: false, motion } })).motion()).toBeUndefined()
    expect(new RawCamera(cameraProps({ config: { enable: true, motion: { ...motion, enable: false } } })).motion()).toBeUndefined()

    const motionCamera = new RawCamera(cameraProps({ config: { enable: true, motion } }))

    const preview = motionCamera.motion()
    expect(preview.type).toBe(Motion)
    expect(preview.props).toEqual({
      width: 320,
      height: 240,
      url: '/motion'
    })
  })

  it.each([
    ['idle', false, 'take_photo'],
    ['ready', false, 'take_photo'],
    ['loading', true, 'Capturing…'],
    ['error', false, 'Retry capture']
  ])('<Capture /> renders %s lifecycle state', (status, disabled, label) => {
    const capture = new RawCapture({ status, error: status === 'error', onCapture: jest.fn() })
    const tree = capture.render()
    const button = findByType(tree, Button)

    expect(button.props.disabled).toBe(disabled)
    expect(button.props.children).toBe(label)
    expect(findAll(tree, node => node.props?.role === 'alert')).toHaveLength(status === 'error' ? 1 : 0)
  })

  it('<Capture /> announces the pending state politely', () => {
    const tree = new RawCapture({ status: 'loading', error: null, onCapture: jest.fn() }).render()
    const status = findAll(tree, node => node.props?.role === 'status')[0]

    expect(status.props['aria-live']).toBe('polite')
    expect(status.props.children).toBe('Capturing…')
  })

  it('<Capture /> calls capture for ready and retry states while ignoring clicks when pending', () => {
    const onCapture = jest.fn()
    const ready = new RawCapture({ status: 'ready', error: null, onCapture })
    findByType(ready.render(), Button).props.onClick()
    const failed = new RawCapture({ status: 'error', error: true, onCapture })
    findByType(failed.render(), Button).props.onClick()
    const pending = new RawCapture({ status: 'loading', error: null, onCapture })
    const pendingButton = findByType(pending.render(), Button)
    pendingButton.props.onClick()
    pendingButton.props.onClick()

    expect(onCapture).toHaveBeenCalledTimes(2)
  })

  it('<Main /> renders an accessible latest image preview and Camera action bar', () => {
    const tree = new RawCamera(cameraProps({ config: { tick_interval: 60, enable: true } })).render()
    const image = findAll(tree, node => node.type === 'img' && node.props.className === 'reefpi-camera__latest-image')[0]
    const actions = findAll(tree, node => node.props?.className === 'reefpi-camera__actions')[0]

    expect(image.props.src).toBe('/images/latest.jpg')
    expect(image.props.alt).toBe('Latest camera image')
    expect(findAllByType(actions, Capture)).toHaveLength(1)
    expect(findAllByType(actions, Button).some(node => node.props['data-testid'] === 'smoke-camera-config-toggle')).toBe(true)
  })

  it('uses Camera route classes instead of inline layout styles', () => {
    const mainTree = new RawCamera(cameraProps()).render()
    const captureTree = new RawCapture({ status: 'idle', error: null, onCapture: jest.fn() }).render()
    const configTree = new Config({ config: { tick_interval: 1, enable: true }, update: jest.fn() }).render()

    expect(findAll(mainTree, node => node.props?.style !== undefined)).toHaveLength(0)
    expect(findAll(captureTree, node => node.props?.style !== undefined)).toHaveLength(0)
    expect(findAll(configTree, node => node.props?.style !== undefined)).toHaveLength(0)
    expect(mainTree.props.className).toContain('reefpi-camera')
    expect(captureTree.props.className).toBe('reefpi-camera__capture')
    expect(configTree.props.className).toBe('reefpi-camera__configuration')
  })

  it('cameraImageURL prefixes image route', () => {
    expect(cameraImageURL('reef.jpg')).toBe('/images/reef.jpg')
  })

  it('<Config />', () => {
    jest.spyOn(Alert, 'showError')
    const update = jest.fn()
    const config = new Config({ config: { tick_interval: 1 }, update })
    config.setState = jest.fn(next => {
      config.state = { ...config.state, ...next }
    })

    config.updateBool('enable')({ target: { checked: true } })
    config.updateText('bar')({ target: { value: 'baz' } })
    config.handleSave()
    expect(update).toHaveBeenCalled()

    config.state.config.tick_interval = 'foo'
    config.handleSave()
    expect(Alert.showError).toHaveBeenCalled()
  })

  it('<Config /> updates local config without mutating previous state', () => {
    const config = new Config({ config: { tick_interval: 1, enable: false }, update: jest.fn() })
    config.setState = jest.fn(next => {
      config.state = { ...config.state, ...next }
    })
    const previousConfig = config.state.config

    config.updateBool('enable')({ target: { checked: true } })

    expect(previousConfig).toEqual({ tick_interval: 1, enable: false })
    expect(config.state.config).toEqual({ tick_interval: 1, enable: true })
    expect(config.state.config).not.toBe(previousConfig)
  })

  it('<Config /> render returns loading div when enable is undefined', () => {
    const config = new Config({ config: { tick_interval: 1 }, update: jest.fn() })
    const rendered = config.render()
    expect(rendered.type).toBe('div')
    expect(rendered.props.children).toBeTruthy()
  })

  it('<Config /> render shows primary save button when updated is true', () => {
    const config = new Config({ config: { tick_interval: 1, enable: true }, update: jest.fn() })
    config.setState = jest.fn(next => {
      config.state = { ...config.state, ...next }
    })
    config.state.updated = true
    const rendered = config.render()
    const saveButton = findAllByType(rendered, Button).find(n => n.props['data-testid'] === 'camera-save-btn')
    expect(saveButton.props.variant).toBe('primary')
  })

  it('<Config /> saves parsed config without mutating state config', () => {
    const update = jest.fn()
    const config = new Config({ config: { tick_interval: '5', enable: true }, update })
    config.setState = jest.fn(next => {
      config.state = { ...config.state, ...next }
    })
    const previousConfig = config.state.config

    config.handleSave()

    expect(previousConfig).toEqual({ tick_interval: '5', enable: true })
    expect(update).toHaveBeenCalledWith({ tick_interval: 5, enable: true })
  })

  it('<Gallery /> renders nothing for empty images', () => {
    const gallery = new Gallery({ images: [] })
    const rendered = gallery.render()

    expect(rendered.type).toBe('div')
    expect(rendered.props.children).toBeUndefined()
    expect(() => new Gallery({}).render()).not.toThrow()
  })

  it('<Gallery /> opens the clicked image', () => {
    const images = [
      { thumbnail: '/images/thumbnail-foo.jpg', src: '/images/foo.jpg' },
      { thumbnail: '/images/thumbnail-bar.jpg', src: '/images/bar.jpg' }
    ]
    const gallery = new Gallery({ images })
    gallery.setState = jest.fn(next => {
      gallery.state = { ...gallery.state, ...next }
    })
    const ev = { preventDefault: jest.fn() }

    const thumbnails = findAllByType(gallery.render(), 'a')
    thumbnails[1].props.onClick(ev)

    expect(ev.preventDefault).toHaveBeenCalled()
    expect(gallery.state).toEqual({ current: 1, isOpen: true })
    expect(findAllByType(gallery.render(), 'img')[0].props.src).toBe('/images/bar.jpg')
  })

  it('<Gallery /> disables previous and next at image boundaries', () => {
    const images = [
      { thumbnail: '/images/thumbnail-foo.jpg', src: '/images/foo.jpg' },
      { thumbnail: '/images/thumbnail-bar.jpg', src: '/images/bar.jpg' }
    ]
    const gallery = new Gallery({ images })
    gallery.setState = jest.fn(next => {
      gallery.state = { ...gallery.state, ...next }
    })

    gallery.open(0, { preventDefault: jest.fn() })
    let buttons = findAllByType(gallery.render(), Button)
    const [close, previous, next] = buttons
    expect(close.props['data-testid']).toBe('camera-gallery-close')
    expect(previous.props['data-testid']).toBe('camera-gallery-previous')
    expect(next.props['data-testid']).toBe('camera-gallery-next')
    expect(buttons[1].props.disabled).toBe(true)
    expect(buttons[2].props.disabled).toBe(false)

    gallery.handleGotoNext()
    buttons = findAllByType(gallery.render(), Button)

    expect(buttons[1].props.disabled).toBe(false)
    expect(buttons[2].props.disabled).toBe(true)
  })

  it('<Gallery /> advances image clicks until the final image', () => {
    const images = [
      { thumbnail: '/images/thumbnail-foo.jpg', src: '/images/foo.jpg' },
      { thumbnail: '/images/thumbnail-bar.jpg', src: '/images/bar.jpg' }
    ]
    const gallery = new Gallery({ images })
    gallery.setState = jest.fn(next => {
      gallery.state = { ...gallery.state, ...next }
    })

    gallery.open(0, { preventDefault: jest.fn() })
    findAllByType(gallery.render(), 'img')[0].props.onClick()
    expect(gallery.state.current).toBe(1)

    findAllByType(gallery.render(), 'img')[0].props.onClick()
    expect(gallery.state.current).toBe(1)
  })

  it('<Gallery /> closes and jumps to a selected image', () => {
    const images = [{ thumbnail: '', src: '' }]
    const gallery = new Gallery({ images })
    gallery.setState = jest.fn(next => {
      gallery.state = { ...gallery.state, ...next }
    })

    gallery.open(0, { preventDefault: jest.fn() })
    gallery.handleClose()
    expect(gallery.state).toEqual({ current: 0, isOpen: false })

    gallery.handleGotoImage(0)
    expect(gallery.state.current).toBe(0)
  })

  it('<Motion />', () => {
    const motion = new Motion({ url: '/foo', width: 300, height: 600 })
    const rendered = motion.render()
    expect(rendered.type).toBe('div')
    expect(countByType(rendered, node => node.type === 'img')).toBe(1)
    const image = findAll(rendered, node => node.type === 'img')[0]
    expect(image.props.alt).toBe('Live camera stream')
    expect(image.props.className).toBe('reefpi-camera__motion-image')
  })

  it('<Main /> asks for the latest image only once the camera is enabled', () => {
    const getLatestImage = jest.fn()
    const props = cameraProps({ config: {}, getLatestImage })
    const camera = new RawCamera(props)
    camera.componentDidMount()
    expect(getLatestImage).not.toHaveBeenCalled()

    camera.props = { ...props, config: { enable: false } }
    camera.componentDidUpdate(props)
    expect(getLatestImage).not.toHaveBeenCalled()

    const offProps = camera.props
    camera.props = { ...props, config: { enable: true } }
    camera.componentDidUpdate(offProps)
    expect(getLatestImage).toHaveBeenCalledTimes(1)

    const onProps = camera.props
    camera.props = { ...onProps, images: [] }
    camera.componentDidUpdate(onProps)
    expect(getLatestImage).toHaveBeenCalledTimes(1)

    const mountedOn = jest.fn()
    new RawCamera(cameraProps({ config: { enable: true }, getLatestImage: mountedOn })).componentDidMount()
    expect(mountedOn).toHaveBeenCalledTimes(1)
  })

  it('<Main /> shows a camera-disabled state instead of capture, latest and motion', () => {
    const camera = new RawCamera(cameraProps({
      config: { enable: false, motion: { enable: true, url: 'http://localhost:8081', width: 800, height: 600 } },
      images: [],
      imagesStatus: 'ready'
    }))
    const tree = camera.render()
    const empty = findAllByType(tree, EmptyState)

    expect(empty).toHaveLength(1)
    expect(empty[0].props.testId).toBe('camera-disabled')
    expect(empty[0].props.action).toBeUndefined()
    expect(findAllByType(tree, Capture)).toHaveLength(0)
    expect(findAllByType(tree, Motion)).toHaveLength(0)
    expect(findAll(tree, node => node.props?.['data-testid'] === 'camera-latest-preview')).toHaveLength(0)

  })

  it('<Main /> keeps saved images visible while the camera is disabled', () => {
    const tree = new RawCamera(cameraProps({ config: { enable: false } })).render()

    expect(findAllByType(tree, Gallery)).toHaveLength(1)
    expect(findAllByType(tree, EmptyState)).toHaveLength(0)
  })
})
