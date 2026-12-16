import React from 'react'
import PropTypes from 'prop-types'
import MetricTile from './MetricTile'

export default function PhTile ({ globalRange, alert, onAlertClick, band, unit = '', period = 60 }) {
  return (
    <MetricTile
      metric='ph.display'
      label='pH'
      unit={unit}
      band={band}
      period={period}
      globalRange={globalRange}
      formatValue={v => v.toFixed(2)}
      trendPrecision={2}
      alert={alert}
      onAlertClick={onAlertClick}
    >
      {({ value }) => value !== null && band && (
        <span style={{
          fontSize: '0.65rem',
          fontFamily: 'var(--reefpi-font-mono)',
          color: value >= band[0] && value <= band[1]
            ? 'var(--reefpi-color-brand)'
            : 'var(--reefpi-color-warn)'
        }}
        >
          {value >= band[0] && value <= band[1] ? 'within safe range' : 'outside safe range'}
        </span>
      )}
    </MetricTile>
  )
}

PhTile.propTypes = {
  globalRange: PropTypes.string,
  band: PropTypes.arrayOf(PropTypes.number),
  unit: PropTypes.string,
  period: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  alert: PropTypes.shape({ severity: PropTypes.string, message: PropTypes.string, at: PropTypes.number }),
  onAlertClick: PropTypes.func
}
