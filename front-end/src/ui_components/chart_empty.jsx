import React from 'react'
import i18next from 'i18next'

// A chart with nothing to draw: its title and one muted line, instead of
// empty axes (#3593). `children` replaces the default "No data yet".
export default function ChartEmpty ({ title, children }) {
  return (
    <div className='reefpi-view' data-testid='chart-empty'>
      <span className='h6'>{title}</span>
      <p className='reefpi-dashboard-cell__empty' role='status'>
        {children || i18next.t('dashboard:no_data', { defaultValue: 'No data yet' })}
      </p>
    </div>
  )
}
