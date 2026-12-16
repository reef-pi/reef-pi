import React from 'react'
import { takeImage } from '../redux/actions/camera'
import { connect } from 'react-redux'
import i18next from 'i18next'
import Button from '../../design-system/ui_kits/reef-pi-app/primitives/Button'

export const cameraImageRoute = '/images/'

export const cameraImageURL = image => cameraImageRoute + image

export class RawCapture extends React.Component {
  constructor (props) {
    super(props)
    this.handleCapture = this.handleCapture.bind(this)
  }

  handleCapture () {
    if (this.props.status === 'loading') return
    this.props.onCapture()
  }

  render () {
    const pending = this.props.status === 'loading'
    const failed = this.props.status === 'error' || this.props.error
    const label = pending
      ? i18next.t('camera:capture_pending', { defaultValue: 'Capturing…' })
      : failed
        ? i18next.t('camera:retry_capture', { defaultValue: 'Retry capture' })
        : i18next.t('camera:take_photo')

    return (
      <div className='reefpi-camera__capture'>
        <Button
          id='captureImage'
          data-testid='smoke-camera-capture'
          onClick={this.handleCapture}
          variant='primary'
          disabled={pending}
        >
          {label}
        </Button>
        {pending && (
          <span className='reefpi-camera__capture-live' role='status' aria-live='polite'>
            {label}
          </span>
        )}
        {failed && (
          <span className='reefpi-camera__capture-error' role='alert'>
            {i18next.t('camera:capture_error', { defaultValue: 'Image capture failed.' })}
          </span>
        )}
      </div>
    )
  }
}

const mapStateToProps = state => {
  return {
    status: state.camera.captureStatus,
    error: state.camera.captureError
  }
}

const mapDispatchToProps = dispatch => {
  return {
    onCapture: () => dispatch(takeImage())
  }
}

const Capture = connect(
  mapStateToProps,
  mapDispatchToProps
)(RawCapture)
export default Capture
