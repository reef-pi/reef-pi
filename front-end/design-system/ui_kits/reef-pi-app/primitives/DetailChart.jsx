import React, { useState } from 'react'
import PropTypes from 'prop-types'
import RangeSelector from './RangeSelector'
import Sparkline from './Sparkline'
import { filterSeries, formatTimeExtent, rangeWindow } from './timeSeries'

export default function DetailChart ({
  points = [],
  unit = '',
  label,
  scope,
  band,
  emptyMessage = 'No readings in this time range.',
  now: nowProp
}) {
  const [range, setRange] = useState('1d')
  const now = nowProp ?? Date.now()
  const domain = rangeWindow(range, now)
  const visiblePoints = filterSeries(points, domain)

  return (
    <section aria-label={`${label} history`} className='reefpi-detail-chart'>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 'var(--reefpi-space-xs) var(--reefpi-space-sm)'
        }}
      >
        <RangeSelector value={range} onChange={setRange} compact scope={scope} />
        <output
          aria-live='polite'
          style={{
            color: 'var(--reefpi-color-text-muted)',
            fontFamily: 'var(--reefpi-font-app)',
            fontSize: 'var(--reefpi-font-size-caption)',
            fontVariantNumeric: 'tabular-nums',
            overflowWrap: 'anywhere'
          }}
        >
          {formatTimeExtent(domain, range)}
        </output>
      </div>
      {visiblePoints.length > 0
        ? (
          <div style={{ marginTop: 'var(--reefpi-space-xs)' }}>
            <Sparkline
              points={visiblePoints}
              stroke='var(--reefpi-color-brand)'
              band={band}
              height={180}
              hover
              axes
              xDomain={domain}
              range={range}
              unit={unit}
              ariaLabel={`${label} history, last ${range}`}
            />
          </div>
          )
        : <p className='reefpi-controller-empty' role='status'>{emptyMessage}</p>}
    </section>
  )
}

DetailChart.propTypes = {
  points: PropTypes.arrayOf(PropTypes.shape({
    t: PropTypes.number,
    v: PropTypes.number
  })),
  unit: PropTypes.string,
  label: PropTypes.string.isRequired,
  scope: PropTypes.string.isRequired,
  band: PropTypes.arrayOf(PropTypes.number),
  emptyMessage: PropTypes.string,
  now: PropTypes.number
}
