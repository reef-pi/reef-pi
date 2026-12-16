import React from 'react'
import { timestampToEpoch, chartTickFormatter } from 'utils/timestamp'
import { ResponsiveContainer, Line, Tooltip, YAxis, XAxis, LineChart } from 'recharts'
import { fetchHealth } from './redux/actions/health'
import { connect } from 'react-redux'
import i18next from 'i18next'

const dayMs = 24 * 60 * 60 * 1000

function chartSamples (samples, trend) {
  // Older controllers stored an empty sample on every restart and zero for unavailable temperatures.
  const rows = (samples || [])
    .filter(row => row?.time && (row.memory || row.cpu || row.cpu_temp))
    .map(row => ({ ...row, ts: timestampToEpoch(row.time), cpu_temp: row.cpu_temp || null }))
    .filter(row => Number.isFinite(row.ts))
    .sort((a, b) => a.ts - b.ts)
  if (trend !== 'current' || !rows.length) return rows
  const cutoff = rows[rows.length - 1].ts - dayMs
  return rows.filter(row => row.ts > cutoff)
}

export class RawHealthChart extends React.Component {
  constructor (props) {
    super(props)
    this.state = {
      trend: this.props.trend !== undefined ? this.props.trend : 'current',
      timer: window.setInterval(props.fetchHealth, 60 * 1000)
    }
  }

  componentDidMount () {
    this.props.fetchHealth()
  }

  componentWillUnmount () {
    if (this.state && this.state.timer) {
      window.clearInterval(this.state.timer)
    }
  }

  render () {
    if (this.props.health_stats === undefined || this.props.health_stats.length <= 0) {
      return (<div />)
    }
    const healthStats = chartSamples(this.props.health_stats[this.state.trend], this.state.trend)
    const singlePoint = healthStats.length === 1
    return (
      <div className='reefpi-view'>
        <span className='h6'>{i18next.t('health_chart:cpu_memory')} ({i18next.t('health_chart:' + this.props.trend)})</span>
        <ResponsiveContainer height={this.props.height} width='100%'>
          <LineChart data={healthStats}>
            <YAxis yAxisId='left' orientation='left' stroke='var(--reefpi-color-success)' />
            <YAxis yAxisId='right' orientation='right' stroke='var(--reefpi-color-warn)' />
            <YAxis yAxisId='temp' orientation='right' stroke='var(--reefpi-color-error)' />
            {/* Space samples evenly so downtime cannot squeeze recent readings into one pixel. */}
            <XAxis dataKey='ts' type='category' tickFormatter={chartTickFormatter(healthStats)} minTickGap={16} />
            <Tooltip labelFormatter={ts => new Date(Number(ts)).toLocaleString()} />
            <Line dot={singlePoint} type='linear' dataKey='cpu' stroke='var(--reefpi-color-success)' isAnimationActive={false} yAxisId='left' />
            <Line dot={singlePoint} type='linear' dataKey='memory' stroke='var(--reefpi-color-warn)' isAnimationActive={false} yAxisId='right' />
            <Line dot={healthStats.filter(row => row.cpu_temp !== null).length === 1} type='linear' dataKey='cpu_temp' stroke='var(--reefpi-color-error)' isAnimationActive={false} yAxisId='temp' />
          </LineChart>
        </ResponsiveContainer>
      </div>
    )
  }
}

const mapStateToProps = (state) => {
  return { health_stats: state.health_stats }
}

const mapDispatchToProps = (dispatch) => {
  return { fetchHealth: () => dispatch(fetchHealth()) }
}
const HealthChart = connect(mapStateToProps, mapDispatchToProps)(RawHealthChart)
export default HealthChart
