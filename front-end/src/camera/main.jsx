import React from 'react'
import Gallery from './gallery'
import Config from './config'
import Capture, { cameraImageURL } from './capture'
import { fetchConfig, updateConfig, listImages, getLatestImage } from 'redux/actions/camera'
import { connect } from 'react-redux'
import Motion from './motion'
import EmptyState from '../../design-system/ui_kits/reef-pi-app/shell/EmptyState'
import Button from '../../design-system/ui_kits/reef-pi-app/primitives/Button'
import i18next from 'i18next'

export class RawCamera extends React.Component {
  constructor (props) {
    super(props)
    this.state = {
      showConfig: false
    }
    this.handleToggleConfig = this.handleToggleConfig.bind(this)
    this.handleRetryImages = this.handleRetryImages.bind(this)
    this.motion = this.motion.bind(this)
  }

  motion () {
    const motion = this.props.config?.motion
    if (motion === undefined) return
    return (
      <Motion
        width={motion.width}
        height={motion.height}
        url={motion.url}
      />
    )
  }

  handleToggleConfig () {
    this.setState({ showConfig: !this.state.showConfig })
  }

  handleRetryImages () {
    this.props.listImages()
  }

  componentDidMount () {
    this.props.fetchConfig()
    this.props.listImages()
    this.props.getLatestImage()
  }

  render () {
    const images = (Array.isArray(this.props.images) ? this.props.images : []).map(d => {
      return {
        src: cameraImageURL(d.name),
        thumbnail: cameraImageURL('thumbnail-' + d.name)
      }
    })
    const hasImages = images.length > 0
    const loadingImages = (this.props.imagesStatus === 'idle' || this.props.imagesStatus === 'loading')
    const imageError = this.props.imagesStatus === 'error' || this.props.imagesError
    const latestName = this.props.latest?.image

    return (
      <div className='reefpi-view reefpi-camera' data-testid='smoke-camera-root'>
        <div className='reefpi-camera__actions'>
          <Button
            id='showConfig'
            data-testid='smoke-camera-config-toggle'
            onClick={this.handleToggleConfig}
            variant='secondary'
          >
            {i18next.t('configure')}
          </Button>
          <Capture />
        </div>

        {this.state.showConfig && (
          <Config config={this.props.config} update={this.props.updateConfig} />
        )}

        <div className='reefpi-camera__gallery-panel' data-testid={hasImages ? 'smoke-camera-list' : undefined}>
          {hasImages && <Gallery images={images} />}
          {loadingImages && (
            <p className='reefpi-camera__status' role='status' aria-live='polite' data-testid='camera-images-loading'>
              {i18next.t('camera:images_loading', { defaultValue: 'Loading images…' })}
            </p>
          )}
          {imageError && (
            <div className='reefpi-camera__error' role='alert' data-testid='camera-images-error'>
              <span>{i18next.t('camera:images_error', { defaultValue: 'Images could not be loaded.' })}</span>
              <Button type='button' variant='secondary' data-testid='camera-images-retry' onClick={this.handleRetryImages}>
                {i18next.t('camera:retry_images', { defaultValue: 'Retry' })}
              </Button>
            </div>
          )}
          {!hasImages && this.props.imagesStatus === 'ready' && (
            <EmptyState
              testId='smoke-camera-empty'
              title={i18next.t('camera:empty_title', { defaultValue: 'No images yet' })}
              body={i18next.t('camera:empty_body', { defaultValue: 'Capture an image to get started.' })}
            />
          )}
        </div>

        {latestName && (
          <div className='reefpi-camera__latest' data-testid='camera-latest-preview'>
            <img
              className='reefpi-camera__latest-image'
              src={cameraImageURL(latestName)}
              alt={i18next.t('camera:latest_image_alt', { defaultValue: 'Latest camera image' })}
            />
          </div>
        )}
        {this.motion()}
      </div>
    )
  }
}

const mapStateToProps = state => {
  return {
    config: state.camera.config,
    images: state.camera.images,
    latest: state.camera.latest,
    imagesStatus: state.camera.imagesStatus,
    imagesError: state.camera.imagesError
  }
}

const mapDispatchToProps = dispatch => {
  return {
    fetchConfig: () => dispatch(fetchConfig()),
    updateConfig: c => dispatch(updateConfig(c)),
    listImages: () => dispatch(listImages()),
    getLatestImage: () => dispatch(getLatestImage())
  }
}

const Camera = connect(
  mapStateToProps,
  mapDispatchToProps
)(RawCamera)
export default Camera
