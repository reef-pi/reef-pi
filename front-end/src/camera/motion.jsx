import React from 'react'
import PropTypes from 'prop-types'
import i18next from 'i18next'

export default class Motion extends React.PureComponent {
  render () {
    return (
      <div className='reefpi-view'>
        <img
          className='reefpi-camera__motion-image'
          width={this.props.width} height={this.props.height}
          src={this.props.url}
          alt={i18next.t('camera:motion_alt', { defaultValue: 'Live camera stream' })}
        />
      </div>
    )
  }
}

Motion.propTypes = {
  url: PropTypes.string.isRequired,
  width: PropTypes.number.isRequired,
  height: PropTypes.number.isRequired
}
